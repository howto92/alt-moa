/**
 * 펌핑 분석용 원본 데이터 다운로드 → data/cache/
 *   npx tsx scripts/pumps/fetch.ts            일봉 + OI 이력(최근 30일)
 *   npx tsx scripts/pumps/fetch.ts --funding  펀딩비 이력까지 (요청 제한 때문에 6~7분 걸림)
 *   npx tsx scripts/pumps/fetch.ts --refresh  일봉·OI를 새로 받는다 (매일 갱신용)
 * 이미 받은 파일은 건너뛴다.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

const FAPI = "https://fapi.binance.com";
const DIR = "data/cache";
for (const d of ["klines", "oi", "funding"]) mkdirSync(`${DIR}/${d}`, { recursive: true });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (res.ok) return res.json();
    // 429 = 요청 제한, 418 = 차단. 더 밀어붙이지 않고 충분히 쉰다
    if ((res.status === 429 || res.status === 418) && attempt < 3) {
      const wait = Number(res.headers.get("retry-after") ?? 60);
      console.warn(`요청 제한 (${res.status}). ${wait}초 대기`);
      await sleep(wait * 1000);
      continue;
    }
    throw new Error(`HTTP ${res.status} ${url}`);
  }
}

/** 동시 size개, 각 요청 뒤 gapMs 쉬면서 처리. 이미 캐시된 건 건너뛴다 */
async function download(
  kind: string,
  symbols: string[],
  url: (symbol: string) => string,
  size: number,
  gapMs: number,
  refresh = false,
) {
  const todo = symbols.filter((s) => refresh || !existsSync(`${DIR}/${kind}/${s}.json`));
  console.log(`${kind}: ${todo.length}개 다운로드 (캐시 ${symbols.length - todo.length}개)`);
  let i = 0;
  let failed = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (i < todo.length) {
        const symbol = todo[i++];
        try {
          const json = await getJson(url(symbol));
          writeFileSync(`${DIR}/${kind}/${symbol}.json`, JSON.stringify(json));
        } catch (e) {
          failed++;
          console.warn(`${kind} ${symbol} 실패: ${e instanceof Error ? e.message : e}`);
        }
        await sleep(gapMs);
      }
    }),
  );
  if (failed) console.warn(`${kind}: ${failed}개 실패`);
}

async function main() {
  const refresh = process.argv.includes("--refresh");
  const info = await getJson(`${FAPI}/fapi/v1/exchangeInfo`);
  // 코인 USDT 무기한만. 주식·원자재(TRADIFI_PERPETUAL)와 지수는 제외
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
  )
    .filter(
      (s) =>
        s.status === "TRADING" &&
        s.contractType === "PERPETUAL" &&
        s.underlyingType === "COIN" &&
        s.quoteAsset === "USDT",
    )
    .map((s) => ({ symbol: s.symbol, base: s.baseAsset, onboardDate: s.onboardDate }));
  writeFileSync(`${DIR}/universe.json`, JSON.stringify(universe));
  const symbols = universe.map((u) => u.symbol);
  console.log(`대상: ${symbols.length}개 심볼`);

  // 일봉 1000개 = 요청 가중치 5, 분당 2400 한도 → 초당 6건 이하로
  await download(
    "klines",
    symbols,
    (s) => `${FAPI}/fapi/v1/klines?symbol=${s}&interval=1d&limit=1000`,
    3,
    450,
    refresh,
  );
  // OI 이력은 최근 30일만 제공됨
  await download(
    "oi",
    symbols,
    (s) => `${FAPI}/futures/data/openInterestHist?symbol=${s}&period=1d&limit=30`,
    3,
    300,
    refresh,
  );
  if (process.argv.includes("--funding")) {
    // 펀딩 이력은 5분당 500건 한도 → 0.7초에 1건
    await download(
      "funding",
      symbols,
      (s) => `${FAPI}/fapi/v1/fundingRate?symbol=${s}&limit=1000`,
      1,
      700,
    );
  }
  console.log("완료");
}

main();
