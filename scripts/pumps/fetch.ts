/**
 * 펌핑 분석용 원본 데이터 다운로드 → data/cache/
 *   npx tsx scripts/pumps/fetch.ts            일봉 + OI 이력(최근 30일)
 *   npx tsx scripts/pumps/fetch.ts --funding  펀딩비 이력까지 (처음엔 20~30분, 이후엔 이어 받아서 6~7분)
 *   npx tsx scripts/pumps/fetch.ts --refresh  일봉·OI를 새로 받는다 (매일 갱신용)
 * 이미 받은 파일은 건너뛴다.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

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
  if (process.argv.includes("--funding")) await downloadFunding(symbols);
  console.log("완료");
}

/** 펀딩 이력을 받을 시작 시각 (일봉 분석 기간의 시작) */
const FUNDING_FROM = Date.parse("2024-03-01");

/**
 * 펀딩 이력은 한 번에 1000건까지라 시작 시각을 밀며 여러 번 받는다.
 * 이미 받은 파일이 있으면 마지막 정산 이후만 이어 받는다.
 * 5분당 500건 한도 → 0.7초에 1건
 */
async function downloadFunding(symbols: string[]) {
  type Row = { fundingTime: number; fundingRate: string };
  console.log(`funding: ${symbols.length}개 이어 받기`);
  let failed = 0;
  for (const symbol of symbols) {
    const path = `${DIR}/funding/${symbol}.json`;
    const old: Row[] = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : [];
    // 예전 방식(최근 1000건만)으로 받은 파일은 앞이 비어 있으므로 처음부터 다시 받는다
    const complete = old.length > 0 && old[0].fundingTime <= FUNDING_FROM + 9 * 3_600_000;
    const rows = complete ? old : [];
    let from = rows.length ? rows[rows.length - 1].fundingTime + 1 : FUNDING_FROM;
    try {
      for (;;) {
        const page: Row[] = await getJson(
          `${FAPI}/fapi/v1/fundingRate?symbol=${symbol}&startTime=${from}&limit=1000`,
        );
        await sleep(700);
        rows.push(...page);
        if (page.length < 1000) break;
        from = page[page.length - 1].fundingTime + 1;
      }
      writeFileSync(path, JSON.stringify(rows));
    } catch (e) {
      failed++;
      console.warn(`funding ${symbol} 실패: ${e instanceof Error ? e.message : e}`);
    }
  }
  if (failed) console.warn(`funding: ${failed}개 실패`);
}

main();
