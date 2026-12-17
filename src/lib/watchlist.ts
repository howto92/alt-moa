import model from "../data/model.json";
import { fetchAlphaTokens } from "./alpha-futures";
import { normalizeBase, type Listings } from "./listings";
import type { Metrics } from "./metrics";
import {
  fundNeg30Of,
  partsOf,
  priceFeatures,
  pumpHistOf,
  spotFeatures,
  tierOf,
  type Bar,
  type Features,
  type FundingPoint,
  type PastPump,
  type ScoreModel,
} from "./pump-features";
import { GLOBALS } from "./rows";
import { fetchSpotVolumes } from "./spot-volumes";

const FAPI = "https://fapi.binance.com";
const DAY = 86_400_000;
/** 14일 지표 계산에 필요한 최소 봉 수: 직전 14일 + 그 전날 + 오늘, 거기에 알림용으로 이틀 전까지 */
const BARS = 18;
/**
 * 30일 펀딩 이력은 펀딩 없이 매긴 점수 상위 이만큼만 받는다.
 * 바이낸스 펀딩 이력 요청은 5분에 500건 한도라 전 종목을 5분마다 받을 수 없다
 */
const FUNDING_TOP = 150;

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
  /** 어제 마감 봉 기준 등급 (알림용) */
  closeTier: number;
  /** 그 전날 마감 봉 기준 등급 (알림용) */
  prevCloseTier: number;
};

export type Watchlist = {
  coins: WatchCoin[];
  /** 전체 조회가 실패했을 때의 사유 */
  error: string | null;
  /** 일봉을 못 받아 빠진 코인 수 */
  skipped: number;
  /** 현물 거래대금을 못 가져온 거래소 */
  spotErrors: string[];
  /** 바이낸스 알파 목록을 못 가져왔으면 true (전부 알파 아님으로 채점됨) */
  alphaError: boolean;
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
    const [info, tickers, spotVolumes, alphaTokens] = await Promise.all([
      getJson(`${FAPI}/fapi/v1/exchangeInfo`),
      getJson(`${FAPI}/fapi/v1/ticker/24hr`),
      fetchSpotVolumes(),
      fetchAlphaTokens().catch(() => null),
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
    const now = Date.now();

    /** 한 코인의 채점 재료. 펀딩 지표는 2단계에서 채운다 */
    type Scored = {
      u: (typeof universe)[number];
      base: string;
      bars: Bar[];
      /** 오늘(진행 중), 어제 마감, 그 전날 마감 봉의 위치와 마감 시각 */
      at: { i: number; closeTime: number }[];
      /** 펀딩 지표를 뺀 지표. at 과 같은 순서 */
      feats: Features[];
      venue: ReturnType<typeof spotFeatures>;
      mcap: number | null;
    };
    const scored: Scored[] = [];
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
          // 지난 이틀의 마감 봉도 같은 방식으로 채점한다. 현물 거래대금은 지금 값밖에 없어서 그대로 쓴다
          const at = [t, t - 1, t - 2]
            .filter((x) => x >= 0)
            .map((x) => ({ i: x, closeTime: x === t ? now : bars[x].t + DAY }));
          const feats = at.map(({ i: x, closeTime }): Features => {
            const high = Math.max(ath[u.symbol] ?? 0, ...bars.slice(0, x + 1).map((b) => b.h));
            return {
              ...priceFeatures(bars, x, high),
              age: Math.floor((closeTime - u.onboardDate) / DAY),
              spot: coin?.binance.spot
                ? "binance"
                : coin?.bybit.spot || coin?.okx.spot
                  ? "other"
                  : "none",
              kr: !!coin && (coin.upbit.includes("KRW") || coin.bithumb.includes("KRW")),
              alpha: !!alphaTokens?.has(base),
              mcap,
              oiToMcap: mcap && oi ? oi / mcap : null,
              ...venue,
              pumpHist: pumpHistOf(pastPumps[u.symbol] ?? [], bars[x].t, bars[x].c),
              fundNeg30: null,
              // 아래는 점수에 쓰지 않는 지표
              funding3d: null,
              fundingHours: null,
              oiChg7: null,
            };
          });
          scored.push({ u, base, bars, at, feats, venue, mcap });
        }
      }),
    );

    // 2단계: 펀딩 없이 매긴 점수(사흘 중 최고) 상위만 30일 펀딩 이력을 받아 채운다
    const partial = (f: Features) => partsOf(scoreModel, f).reduce((a, p) => a + Math.log(p.lift), 0);
    const top = [...scored]
      .sort((a, b) => Math.max(...b.feats.map(partial)) - Math.max(...a.feats.map(partial)))
      .slice(0, FUNDING_TOP);
    let j = 0;
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        while (j < top.length) {
          const c = top[j++];
          let fund: FundingPoint[];
          try {
            const rows = (await getJson(
              `${FAPI}/fapi/v1/fundingRate?symbol=${c.u.symbol}&startTime=${now - 33 * DAY}&limit=1000`,
            )) as { fundingTime: number; fundingRate: string }[];
            fund = rows.map((r) => ({ t: r.fundingTime, rate: Number(r.fundingRate) }));
          } catch {
            continue; // 못 받으면 펀딩 지표 없이 채점한다
          }
          c.at.forEach(({ closeTime }, k) => (c.feats[k].fundNeg30 = fundNeg30Of(fund, closeTime)));
        }
      }),
    );

    const coins: WatchCoin[] = scored.map((c) => {
      const tiers = c.feats.map((f) => tierOf(scoreModel, partial(f)));
      const parts = partsOf(scoreModel, c.feats[0]);
      const score = parts.reduce((a, p) => a + Math.log(p.lift), 0);
      const lastTier = scoreModel.tierMins.length;
      return {
        symbol: c.u.symbol,
        base: c.base,
        score,
        tier: tiers[0],
        parts,
        ret7: c.feats[0].ret7,
        mcap: c.mcap,
        oiToMcap: c.feats[0].oiToMcap,
        spotTop: c.venue.spotTop,
        spotToPerp: c.venue.spotToPerp,
        closeTier: tiers[1] ?? lastTier,
        prevCloseTier: tiers[2] ?? lastTier,
      };
    });
    coins.sort((a, b) => b.score - a.score);
    return {
      coins,
      error: null,
      skipped,
      spotErrors: spotVolumes.errors,
      alphaError: alphaTokens === null,
      fetchedAt,
    };
  } catch (e) {
    return {
      coins: [],
      error: e instanceof Error ? e.message : String(e),
      skipped: 0,
      spotErrors: [],
      alphaError: false,
      fetchedAt,
    };
  }
}
