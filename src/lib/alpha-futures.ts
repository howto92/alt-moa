/**
 * 바이낸스 알파에 오래 있던 토큰이 바이낸스 선물에 새로 올라오는지 본다.
 * 알파 토큰 대부분은 알파와 같은 날 선물이 붙는다. 30일 넘게 선물 없이 있다가 붙는 경우는
 * 드물어서(알파 토큰의 약 9%) 따로 알린다.
 */
import { normalizeBase } from "./listings";

const ALPHA_LIST =
  "https://www.binance.com/bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list";
const DAY = 86_400_000;
/** 알파에 이만큼 넘게 있다가 선물이 붙어야 알린다 */
const MIN_ALPHA_DAYS = 30;
/** 이 시각 이후에 거래가 시작됐거나 시작될 선물만 본다. 알림이 1시간마다 돌아서 조금 넉넉히 잡는다 */
const LOOKBACK = 65 * 60_000;

export type AlphaListing = {
  base: string;
  name: string;
  symbol: string;
  /** 선물 거래 시작 시각 (아직 안 열렸으면 앞으로의 시각) */
  onboardAt: number;
  alphaDays: number;
};

async function getJson(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** 바이낸스 알파 토큰 (주식·RWA 토큰 제외). 키는 정규화한 심볼 */
export async function fetchAlphaTokens() {
  const alpha = (await getJson(ALPHA_LIST)) as {
    data: { symbol: string; name: string; listingTime: number; stockState: boolean; rwaInfo: unknown }[];
  };
  return new Map(
    alpha.data.filter((t) => !t.stockState && !t.rwaInfo).map((t) => [normalizeBase(t.symbol), t]),
  );
}

export async function newAlphaListings(now = Date.now()): Promise<AlphaListing[]> {
  const [tokens, fut] = await Promise.all([
    fetchAlphaTokens(),
    getJson("https://fapi.binance.com/fapi/v1/exchangeInfo") as Promise<{
      symbols: { symbol: string; baseAsset: string; quoteAsset: string; contractType: string; onboardDate: number }[];
    }>,
  ]);
  return fut.symbols.flatMap((s) => {
    if (s.contractType !== "PERPETUAL" || s.quoteAsset !== "USDT" || s.onboardDate < now - LOOKBACK) return [];
    const token = tokens.get(normalizeBase(s.baseAsset));
    if (!token) return [];
    const alphaDays = Math.floor((s.onboardDate - Number(token.listingTime)) / DAY);
    if (alphaDays < MIN_ALPHA_DAYS) return [];
    return [{ base: normalizeBase(s.baseAsset), name: token.name, symbol: s.symbol, onboardAt: s.onboardDate, alphaDays }];
  });
}
