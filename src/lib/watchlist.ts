import model from "../data/model.json";
import { normalizeBase, type Listings } from "./listings";
import type { Metrics } from "./metrics";
import {
  partsOf,
  priceFeatures,
  pumpHistOf,
  spotFeatures,
  tierOf,
  type Bar,
  type Features,
  type PastPump,
  type ScoreModel,
} from "./pump-features";
import { GLOBALS } from "./rows";
import { fetchSpotVolumes } from "./spot-volumes";

const FAPI = "https://fapi.binance.com";
const DAY = 86_400_000;
/** 14일 지표 계산에 필요한 최소 봉 수: 직전 14일 + 그 전날 + 오늘 */
const BARS = 16;

export type WatchCoin = {
  symbol: string;
  base: string;
  score: number;
  /** 0 = 가장 닮음 */
  tier: number;
  parts: { label: string; bucket: string; lift: number }[];
  ret7: number | null;
  mcap: number | null;
  oiToMcap: number | null;
  spotTop: Features["spotTop"];
  spotToPerp: number | null;
};

export type Watchlist = {
  coins: WatchCoin[];
  /** 전체 조회가 실패했을 때의 사유 */
  error: string | null;
  /** 일봉을 못 받아 빠진 코인 수 */
  skipped: number;
  /** 현물 거래대금을 못 가져온 거래소 */
  spotErrors: string[];
  fetchedAt: string;
};

async function getJson(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/**
 * 바이낸스 코인 선물 전 종목을 지금 시점 기준으로 채점한다.
 * 일봉 마감 기준으로 만든 모델을 장중에 쓰기 위해, 진행 중인 오늘 봉의
 * 거래대금만 "최근 24시간 거래대금"으로 바꿔 넣는다 (그대로 두면 하루 초반엔 항상 작게 나온다).
 */
export async function fetchWatchlist(listings: Listings, metrics: Metrics): Promise<Watchlist> {
  const fetchedAt = new Date().toISOString();
  try {
    const [info, tickers, spotVolumes] = await Promise.all([
      getJson(`${FAPI}/fapi/v1/exchangeInfo`),
      getJson(`${FAPI}/fapi/v1/ticker/24hr`),
      fetchSpotVolumes(),
    ]);
    const pastPumps = model.pastPumps as Record<string, PastPump[]>;
    const universe = (
      info.symbols as {
        symbol: string;
        baseAsset: string;
        quoteAsset: string;
        status: string;
        contractType: string;
        underlyingType: string;
        onboardDate: number;
      }[]
    ).filter(
      (s) =>
        s.status === "TRADING" &&
        s.contractType === "PERPETUAL" &&
        s.underlyingType === "COIN" &&
        s.quoteAsset === "USDT",
    );
    const vol24h = new Map<string, number>(
      (tickers as { symbol: string; quoteVolume: string }[]).map((t) => [
        t.symbol,
        Number(t.quoteVolume),
      ]),
    );
    const coinOf = new Map(listings.coins.map((c) => [c.base, c]));
    const ath = model.ath as Record<string, number>;
    const supply = model.supply as Record<string, number>;
    const scoreModel: ScoreModel = model;

    const coins: WatchCoin[] = [];
    let skipped = 0;
    let i = 0;
    await Promise.all(
      Array.from({ length: 20 }, async () => {
        while (i < universe.length) {
          const u = universe[i++];
          let raw: (string | number)[][];
          try {
            raw = await getJson(`${FAPI}/fapi/v1/klines?symbol=${u.symbol}&interval=1d&limit=${BARS}`);
          } catch {
            skipped++;
            continue;
          }
          if (raw.length === 0) continue;
          const bars: Bar[] = raw.map((k) => ({
            t: Number(k[0]),
            h: Number(k[2]),
            l: Number(k[3]),
            c: Number(k[4]),
            qv: Number(k[7]),
          }));
          const t = bars.length - 1;
          bars[t].qv = vol24h.get(u.symbol) ?? bars[t].qv;
          const price = bars[t].c;
          const high = Math.max(ath[u.symbol] ?? 0, ...bars.map((b) => b.h));

          const base = normalizeBase(u.baseAsset);
          const coin = coinOf.get(base);
          const mcap = supply[u.symbol] ? supply[u.symbol] * price : null;
          const oi = metrics.byBase[base]?.binance?.oi ?? 0;
          // 거래소별 현물 24시간 거래대금. 선물과 가격이 안 맞으면 이름만 같은 다른 코인이라 뺀다
          const spotVols: Record<string, number> = {};
          for (const { key } of GLOBALS) spotVols[key] = metrics.byBase[base]?.[key]?.spotVol ?? 0;
          for (const [ex, s] of Object.entries(spotVolumes.byBase[base] ?? {})) {
            const r = s.price / price;
            if ([1, 1e-3, 1e-6].some((k) => r / k > 0.8 && r / k < 1.25)) spotVols[ex] = s.vol;
          }
          const venue = spotFeatures(spotVols, bars[t].qv);
          const f: Features = {
            ...priceFeatures(bars, t, high),
            age: Math.floor((Date.now() - u.onboardDate) / DAY),
            spot: coin?.binance.spot
              ? "binance"
              : coin?.bybit.spot || coin?.okx.spot
                ? "other"
                : "none",
            kr: !!coin && (coin.upbit.includes("KRW") || coin.bithumb.includes("KRW")),
            mcap,
            oiToMcap: mcap && oi ? oi / mcap : null,
            ...venue,
            pumpHist: pumpHistOf(pastPumps[u.symbol] ?? [], bars[t].t, price),
            // 아래는 점수에 쓰지 않는 지표
            funding3d: null,
            fundingHours: null,
            oiChg7: null,
          };
          const parts = partsOf(scoreModel, f);
          const score = parts.reduce((a, p) => a + Math.log(p.lift), 0);
          coins.push({
            symbol: u.symbol,
            base,
            score,
            tier: tierOf(scoreModel, score),
            parts,
            ret7: f.ret7,
            mcap,
            oiToMcap: f.oiToMcap,
            spotTop: venue.spotTop,
            spotToPerp: venue.spotToPerp,
          });
        }
      }),
    );
    coins.sort((a, b) => b.score - a.score);
    return { coins, error: null, skipped, spotErrors: spotVolumes.errors, fetchedAt };
  } catch (e) {
    return {
      coins: [],
      error: e instanceof Error ? e.message : String(e),
      skipped: 0,
      spotErrors: [],
      fetchedAt,
    };
  }
}
