import { normalizeBase, type GlobalExchange, type Listings } from "./listings";

export type ExchangeMetric = {
  /** 미결제약정 (USD) */
  oi: number;
  /** 24h 선물 거래대금 (USD) */
  perpVol: number;
  /** 24h 현물 거래대금 (USD 스테이블 마켓 합계) */
  spotVol: number;
  /** 현재 펀딩비 (해당 주기 기준, 0.0001 = 0.01%) */
  funding: number | null;
  /** 펀딩 주기 (시간) */
  fundingHours: number | null;
  /** 선물 가격. 1000PEPE처럼 배수 계약이면 그 계약 단위 가격 */
  price: number | null;
};

export type CoinMetric = Partial<Record<GlobalExchange, ExchangeMetric>>;

export type Metrics = {
  byBase: Record<string, CoinMetric>;
  errors: Partial<Record<GlobalExchange, string>>;
  fetchedAt: string;
};

const USD_QUOTES = ["USDT", "USDC", "FDUSD"];

async function getJson(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** "PEPEUSDT" → "PEPE". USD 스테이블 마켓이 아니면 null */
function stripQuote(symbol: string, quotes: string[]): string | null {
  for (const q of quotes) {
    if (symbol.endsWith(q) && symbol.length > q.length) {
      return symbol.slice(0, -q.length);
    }
  }
  return null;
}

type Acc = Map<string, ExchangeMetric>;
const slot = (acc: Acc, rawBase: string) => {
  const base = normalizeBase(rawBase);
  let m = acc.get(base);
  if (!m) {
    m = { oi: 0, perpVol: 0, spotVol: 0, funding: null, fundingHours: null, price: null };
    acc.set(base, m);
  }
  return m;
};

/** 같은 코인에 USDT·USDC 선물이 둘 다 있으면 먼저 본(USDT) 쪽 펀딩을 쓴다 */
const setFunding = (m: ExchangeMetric, rate: number, hours: number | null) => {
  if (m.funding !== null || !Number.isFinite(rate)) return;
  m.funding = rate;
  m.fundingHours = hours;
};

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}

/** skip: 주식·원자재 선물의 기초자산 (정규화된 이름). 선물 지표에서 뺀다 */
type Skip = Set<string>;
const skipped = (skip: Skip, rawBase: string) => skip.has(normalizeBase(rawBase));

async function binance(skip: Skip): Promise<Acc> {
  const acc: Acc = new Map();
  const [spot, fut, prem, info] = await Promise.all([
    getJson("https://api.binance.com/api/v3/ticker/24hr"),
    getJson("https://fapi.binance.com/fapi/v1/ticker/24hr"),
    getJson("https://fapi.binance.com/fapi/v1/premiumIndex"),
    getJson("https://fapi.binance.com/fapi/v1/fundingInfo"),
  ]);

  for (const t of spot as { symbol: string; quoteVolume: string }[]) {
    const base = stripQuote(t.symbol, USD_QUOTES);
    if (base) slot(acc, base).spotVol += Number(t.quoteVolume);
  }

  // fundingInfo에 없는 심볼은 기본 8시간
  const hours = new Map<string, number>(
    (info as { symbol: string; fundingIntervalHours: number }[]).map((i) => [
      i.symbol,
      i.fundingIntervalHours,
    ]),
  );
  const mark = new Map<string, number>();
  const perps: { symbol: string; base: string }[] = [];
  const active = new Set<string>();
  for (const t of fut as { symbol: string; quoteVolume: string }[]) {
    const base = stripQuote(t.symbol, ["USDT", "USDC"]); // 만기물(BTCUSDT_260327)은 제외됨
    if (!base || skipped(skip, base)) continue;
    slot(acc, base).perpVol += Number(t.quoteVolume);
    active.add(t.symbol);
    perps.push({ symbol: t.symbol, base });
  }
  for (const p of prem as { symbol: string; markPrice: string; lastFundingRate: string }[]) {
    if (!active.has(p.symbol)) continue;
    const base = stripQuote(p.symbol, ["USDT", "USDC"])!;
    mark.set(p.symbol, Number(p.markPrice));
    slot(acc, base).price ??= Number(p.markPrice);
    setFunding(slot(acc, base), Number(p.lastFundingRate), hours.get(p.symbol) ?? 8);
  }

  // OI는 심볼별 조회만 가능. 상폐 심볼 등 개별 실패는 건너뛴다
  await pool(perps, 20, async ({ symbol, base }) => {
    try {
      const oi = await getJson(
        `https://fapi.binance.com/fapi/v1/openInterest?symbol=${symbol}`,
      );
      slot(acc, base).oi += Number(oi.openInterest) * (mark.get(symbol) ?? 0);
    } catch {}
  });
  return acc;
}

async function bybit(skip: Skip): Promise<Acc> {
  const acc: Acc = new Map();
  const [spot, linear] = await Promise.all([
    getJson("https://api.bybit.com/v5/market/tickers?category=spot"),
    getJson("https://api.bybit.com/v5/market/tickers?category=linear"),
  ]);
  if (spot.retCode !== 0) throw new Error(spot.retMsg);
  if (linear.retCode !== 0) throw new Error(linear.retMsg);

  for (const t of spot.result.list as { symbol: string; turnover24h: string }[]) {
    const base = stripQuote(t.symbol, ["USDT", "USDC"]);
    if (base) slot(acc, base).spotVol += Number(t.turnover24h);
  }
  for (const t of linear.result.list as {
    symbol: string;
    turnover24h: string;
    openInterestValue: string;
    fundingRate: string;
    fundingIntervalHour?: string;
    lastPrice: string;
  }[]) {
    if (t.symbol.includes("-")) continue; // 만기물
    const base = stripQuote(t.symbol, ["USDT", "PERP"]);
    if (!base || skipped(skip, base)) continue;
    const m = slot(acc, base);
    m.perpVol += Number(t.turnover24h);
    m.oi += Number(t.openInterestValue);
    m.price ??= Number(t.lastPrice);
    if (t.fundingRate !== "") {
      setFunding(m, Number(t.fundingRate), Number(t.fundingIntervalHour) || null);
    }
  }
  return acc;
}

async function okx(skip: Skip): Promise<Acc> {
  const acc: Acc = new Map();
  const [spot, swap, oi, funding] = await Promise.all([
    getJson("https://www.okx.com/api/v5/market/tickers?instType=SPOT"),
    getJson("https://www.okx.com/api/v5/market/tickers?instType=SWAP"),
    getJson("https://www.okx.com/api/v5/public/open-interest?instType=SWAP"),
    getJson("https://www.okx.com/api/v5/public/funding-rate?instId=ANY"),
  ]);
  for (const r of [spot, swap, oi, funding]) {
    if (r.code !== "0") throw new Error(r.msg);
  }
  // "BTC-USDT" / "BTC-USDT-SWAP" → base, USD 스테이블 마켓만
  const baseOf = (instId: string) => {
    const [base, quote] = instId.split("-");
    return ["USDT", "USDC"].includes(quote) ? base : null;
  };

  for (const t of spot.data as { instId: string; volCcy24h: string }[]) {
    const base = baseOf(t.instId);
    if (base) slot(acc, base).spotVol += Number(t.volCcy24h); // 현물 volCcy24h = 호가 통화 금액
  }
  const perpBaseOf = (instId: string) => {
    const base = baseOf(instId);
    return base && !skipped(skip, base) ? base : null;
  };
  for (const t of swap.data as { instId: string; volCcy24h: string; last: string }[]) {
    const base = perpBaseOf(t.instId);
    // 선물 volCcy24h = 기초자산 수량
    if (!base) continue;
    const m = slot(acc, base);
    m.perpVol += Number(t.volCcy24h) * Number(t.last);
    m.price ??= Number(t.last);
  }
  for (const o of oi.data as { instId: string; oiUsd: string }[]) {
    const base = perpBaseOf(o.instId);
    if (base) slot(acc, base).oi += Number(o.oiUsd);
  }
  for (const f of funding.data as {
    instId: string;
    fundingRate: string;
    fundingTime: string;
    prevFundingTime: string;
  }[]) {
    const base = perpBaseOf(f.instId);
    if (!base || f.fundingRate === "") continue;
    const h = (Number(f.fundingTime) - Number(f.prevFundingTime)) / 3_600_000;
    setFunding(slot(acc, base), Number(f.fundingRate), h > 0 ? h : null);
  }
  return acc;
}

export async function fetchMetrics(tradfi: Listings["tradfi"]): Promise<Metrics> {
  const errors: Metrics["errors"] = {};
  const sources: [GlobalExchange, (skip: Skip) => Promise<Acc>][] = [
    ["binance", binance],
    ["bybit", bybit],
    ["okx", okx],
  ];
  const byBase: Metrics["byBase"] = {};
  await Promise.all(
    sources.map(async ([name, fn]) => {
      try {
        const acc = await fn(new Set(tradfi[name]));
        for (const [base, m] of acc) (byBase[base] ??= {})[name] = m;
      } catch (e) {
        errors[name] = e instanceof Error ? e.message : String(e);
      }
    }),
  );
  return { byBase, errors, fetchedAt: new Date().toISOString() };
}
