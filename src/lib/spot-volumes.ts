/**
 * 비트겟·게이트·MEXC·쿠코인의 USDT 현물 24시간 거래대금.
 * (바이낸스·바이비트·OKX 현물은 metrics.ts 가 이미 가져온다)
 * 거래소당 요청 1번.
 */
type Ticker = { vol: number; price: number };
export type SpotVolumes = {
  /** 코인 이름 → 거래소 → 거래대금(USDT)·현재가 */
  byBase: Record<string, Record<string, Ticker>>;
  /** 조회에 실패한 거래소 */
  errors: string[];
};

async function getJson(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const SOURCES: Record<string, () => Promise<[symbol: string, Ticker][]>> = {
  bitget: async () =>
    (await getJson("https://api.bitget.com/api/v2/spot/market/tickers")).data.map((t: any) => [
      t.symbol,
      { vol: Number(t.usdtVolume), price: Number(t.lastPr) },
    ]),
  gate: async () =>
    (await getJson("https://api.gateio.ws/api/v4/spot/tickers")).map((t: any) => [
      t.currency_pair.replace("_", ""),
      { vol: Number(t.quote_volume), price: Number(t.last) },
    ]),
  mexc: async () =>
    (await getJson("https://api.mexc.com/api/v3/ticker/24hr")).map((t: any) => [
      t.symbol,
      { vol: Number(t.quoteVolume), price: Number(t.lastPrice) },
    ]),
  kucoin: async () =>
    (await getJson("https://api.kucoin.com/api/v1/market/allTickers")).data.ticker.map((t: any) => [
      t.symbol.replace("-", ""),
      { vol: Number(t.volValue), price: Number(t.last) },
    ]),
};
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function fetchSpotVolumes(): Promise<SpotVolumes> {
  const out: SpotVolumes = { byBase: {}, errors: [] };
  await Promise.all(
    Object.entries(SOURCES).map(async ([exchange, load]) => {
      try {
        for (const [symbol, ticker] of await load()) {
          if (!symbol.endsWith("USDT") || !(ticker.vol > 0)) continue;
          (out.byBase[symbol.slice(0, -4)] ??= {})[exchange] = ticker;
        }
      } catch {
        out.errors.push(exchange);
      }
    }),
  );
  return out;
}
