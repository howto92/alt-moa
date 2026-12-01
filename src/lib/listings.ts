export type GlobalExchange = "binance" | "bybit" | "okx";
export type KrExchange = "upbit" | "bithumb";
export type Exchange = GlobalExchange | KrExchange;

export type Coin = {
  base: string;
  binance: { spot: boolean; perp: boolean };
  bybit: { spot: boolean; perp: boolean };
  okx: { spot: boolean; perp: boolean };
  /** 상장된 마켓의 호가 통화 목록 (예: ["KRW", "BTC"]). 비어 있으면 미상장 */
  upbit: string[];
  bithumb: string[];
  /** 바이비트 USDT 무기한 선물의 종목 이름 (예: 1000PEPEUSDT). 없으면 null */
  bybitSymbol: string | null;
};

/** 바이비트 선물 거래 화면 주소 */
export const bybitUrl = (symbol: string) => `https://www.bybit.com/en/trade/usdt/${symbol}`;

export type Listings = {
  coins: Coin[];
  /** 거래소별 주식·원자재·외환 선물의 기초자산. 코인이 아니라서 표에서 제외한다 */
  tradfi: Record<GlobalExchange, string[]>;
  errors: Partial<Record<Exchange, string>>;
  fetchedAt: string;
};

/** 1000PEPE, 1000000MOG, 1MBABYDOGE, SHIB1000 → PEPE, MOG, BABYDOGE, SHIB */
export function normalizeBase(base: string): string {
  const b = base.toUpperCase();
  const prefixed = b.match(/^1(?:000+|M)([A-Z].*)$/);
  if (prefixed) return prefixed[1];
  const suffixed = b.match(/^([A-Z].*?)1000+$/);
  if (suffixed) return suffixed[1];
  return b;
}

async function getJson(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

type Market = {
  spot: string[];
  perp: string[];
  tradfi: string[];
  /** 코인 이름 → USDT 선물 종목 이름 (바이비트만 채운다) */
  symbols?: Record<string, string>;
};

async function binance(): Promise<Market> {
  const [spot, fut] = await Promise.all([
    getJson("https://api.binance.com/api/v3/exchangeInfo"),
    getJson("https://fapi.binance.com/fapi/v1/exchangeInfo"),
  ]);
  return {
    spot: spot.symbols
      .filter((s: { status: string }) => s.status === "TRADING")
      .map((s: { baseAsset: string }) => s.baseAsset),
    perp: fut.symbols
      .filter(
        (s: { status: string; contractType: string }) =>
          s.status === "TRADING" && s.contractType === "PERPETUAL",
      )
      .map((s: { baseAsset: string }) => s.baseAsset),
    tradfi: fut.symbols
      .filter((s: { contractType: string }) => s.contractType === "TRADIFI_PERPETUAL")
      .map((s: { baseAsset: string }) => s.baseAsset),
  };
}

async function bybitCategory(category: "spot" | "linear") {
  const list: {
    status: string;
    symbol: string;
    baseCoin: string;
    quoteCoin: string;
    contractType?: string;
    symbolType?: string;
  }[] = [];
  let cursor = "";
  do {
    const json = await getJson(
      `https://api.bybit.com/v5/market/instruments-info?category=${category}&limit=1000&cursor=${encodeURIComponent(cursor)}`,
    );
    if (json.retCode !== 0) throw new Error(json.retMsg);
    list.push(...json.result.list);
    cursor = json.result.nextPageCursor ?? "";
  } while (cursor);
  return list.filter((s) => s.status === "Trading");
}

async function bybit(): Promise<Market> {
  const [spot, linear] = await Promise.all([
    bybitCategory("spot"),
    bybitCategory("linear"),
  ]);
  const perps = linear.filter((s) => s.contractType === "LinearPerpetual");
  const isTradfi = (s: { symbolType?: string }) =>
    ["stock", "ETF", "commodity", "forex"].includes(s.symbolType ?? "");
  return {
    spot: spot.map((s) => s.baseCoin),
    perp: perps.filter((s) => !isTradfi(s)).map((s) => s.baseCoin),
    tradfi: perps.filter(isTradfi).map((s) => s.baseCoin),
    symbols: Object.fromEntries(
      perps
        .filter((s) => !isTradfi(s) && s.quoteCoin === "USDT")
        .map((s) => [normalizeBase(s.baseCoin), s.symbol]),
    ),
  };
}

async function okx(): Promise<Market> {
  const [spot, swap] = await Promise.all([
    getJson("https://www.okx.com/api/v5/public/instruments?instType=SPOT"),
    getJson("https://www.okx.com/api/v5/public/instruments?instType=SWAP"),
  ]);
  if (spot.code !== "0") throw new Error(spot.msg);
  if (swap.code !== "0") throw new Error(swap.msg);
  return {
    spot: spot.data
      .filter((s: { state: string }) => s.state === "live")
      .map((s: { baseCcy: string }) => s.baseCcy),
    // instCategory "1" = 코인, 그 외(3 주식, 4 원자재 등)는 제외
    perp: swap.data
      .filter(
        (s: { state: string; ctType: string; instCategory: string }) =>
          s.state === "live" && s.ctType === "linear" && s.instCategory === "1",
      )
      .map((s: { instFamily: string }) => s.instFamily.split("-")[0]),
    tradfi: swap.data
      .filter((s: { instCategory: string }) => s.instCategory !== "1")
      .map((s: { instFamily: string }) => s.instFamily.split("-")[0]),
  };
}

/** 업비트·빗썸 공통 포맷: [{ market: "KRW-BTC" }] → base → 호가 통화 목록 */
async function krMarkets(url: string): Promise<Map<string, string[]>> {
  const json: { market: string }[] = await getJson(url);
  const map = new Map<string, string[]>();
  for (const { market } of json) {
    const [quote, base] = market.split("-");
    const quotes = map.get(base.toUpperCase()) ?? [];
    quotes.push(quote);
    map.set(base.toUpperCase(), quotes);
  }
  return map;
}

export async function fetchListings(): Promise<Listings> {
  const errors: Listings["errors"] = {};
  const safe = async <T>(name: Exchange, p: Promise<T>, fallback: T) => {
    try {
      return await p;
    } catch (e) {
      errors[name] = e instanceof Error ? e.message : String(e);
      return fallback;
    }
  };
  const empty: Market = { spot: [], perp: [], tradfi: [] };

  const [bn, bb, ok, up, bt] = await Promise.all([
    safe("binance", binance(), empty),
    safe("bybit", bybit(), empty),
    safe("okx", okx(), empty),
    safe("upbit", krMarkets("https://api.upbit.com/v1/market/all"), new Map()),
    safe("bithumb", krMarkets("https://api.bithumb.com/v1/market/all"), new Map()),
  ]);

  const coins = new Map<string, Coin>();
  const coin = (raw: string) => {
    const base = normalizeBase(raw);
    let c = coins.get(base);
    if (!c) {
      c = {
        base,
        binance: { spot: false, perp: false },
        bybit: { spot: false, perp: false },
        okx: { spot: false, perp: false },
        upbit: up.get(base) ?? [],
        bithumb: bt.get(base) ?? [],
        bybitSymbol: bb.symbols?.[base] ?? null,
      };
      coins.set(base, c);
    }
    return c;
  };

  const globals: [GlobalExchange, Market][] = [
    ["binance", bn],
    ["bybit", bb],
    ["okx", ok],
  ];
  for (const [name, m] of globals) {
    for (const b of m.spot) coin(b)[name].spot = true;
    for (const b of m.perp) coin(b)[name].perp = true;
  }

  return {
    coins: [...coins.values()].sort((a, b) => a.base.localeCompare(b.base)),
    tradfi: {
      binance: bn.tradfi.map(normalizeBase),
      bybit: bb.tradfi.map(normalizeBase),
      okx: ok.tradfi.map(normalizeBase),
    },
    errors,
    fetchedAt: new Date().toISOString(),
  };
}
