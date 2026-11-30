/**
 * 코인 아이콘 주소 목록 → src/data/icons.json  (코인 이름 → 이미지 주소)
 *   npx tsx scripts/icons.ts
 * 1순위 바이낸스 자산 목록, 없으면 코인게코 시총 상위 목록에서 같은 심볼을 찾는다.
 * 코인게코는 심볼이 겹치는 코인이 많아서, 우리가 아는 가격과 20% 이내로 맞는 것만 쓴다
 * (가격을 모르는 코인은 시총이 가장 큰 것).
 * 새 코인이 상장되면 가끔 다시 돌린다. 2분쯤 걸린다.
 */
import { writeFileSync } from "node:fs";
import { fetchListings } from "../src/lib/listings";
import { fetchMetrics } from "../src/lib/metrics";

const PAGES = 16; // 코인게코 시총 상위 250 × 16 = 4,000개
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (res.ok) return res.json();
    if (res.status === 429 && attempt < 4) {
      console.warn("요청 제한. 60초 대기");
      await sleep(60_000);
      continue;
    }
    throw new Error(`HTTP ${res.status} ${url}`);
  }
}

async function main() {
  const listings = await fetchListings();
  const metrics = await fetchMetrics(listings.tradfi);
  const priceOf = (base: string) => {
    const m = metrics.byBase[base];
    return m?.binance?.price ?? m?.bybit?.price ?? m?.okx?.price ?? null;
  };

  const icons: Record<string, string> = {};

  const binance = (
    await getJson("https://www.binance.com/bapi/asset/v2/public/asset/asset/get-all-asset")
  ).data as { assetCode: string; logoUrl: string }[];
  const binanceLogo = new Map(binance.map((a) => [a.assetCode, a.logoUrl]));

  type Gecko = { symbol: string; image: string; current_price: number | null };
  const gecko = new Map<string, Gecko[]>();
  for (let page = 1; page <= PAGES; page++) {
    const rows: Gecko[] = await getJson(
      `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=${page}`,
    );
    for (const r of rows) {
      const key = r.symbol.toUpperCase();
      gecko.set(key, [...(gecko.get(key) ?? []), r]);
    }
    await sleep(6_000);
  }

  let fromBinance = 0;
  let fromGecko = 0;
  for (const { base } of listings.coins) {
    const logo = binanceLogo.get(base);
    if (logo) {
      icons[base] = logo;
      fromBinance++;
      continue;
    }
    const candidates = gecko.get(base) ?? [];
    const price = priceOf(base);
    const match =
      price === null
        ? candidates[0]
        : candidates.find(
            (c) => c.current_price && c.current_price / price > 0.8 && c.current_price / price < 1.25,
          );
    if (match?.image) {
      icons[base] = match.image;
      fromGecko++;
    }
  }

  writeFileSync("src/data/icons.json", JSON.stringify(icons));
  console.log(
    `전체 ${listings.coins.length}개 중 바이낸스 ${fromBinance}, 코인게코 ${fromGecko}, 없음 ${listings.coins.length - fromBinance - fromGecko}`,
  );
}

main();
