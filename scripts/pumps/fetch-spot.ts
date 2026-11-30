/**
 * 거래소별 현물 일봉(종가·거래대금) 다운로드 → data/cache/spot/{거래소}/{코인}.json
 *   npx tsx scripts/pumps/fetch-spot.ts
 * "현물 거래가 한 거래소에 몰려 있는가"를 과거 시점별로 보기 위한 자료.
 * 대상은 data/cache/universe.json 의 코인 중 각 거래소에 USDT 현물이 있는 것.
 * 저장 형식: [[일 시작(ms, UTC), 종가, 거래대금(USDT)], ...] 시간순.
 * 이미 받은 파일은 건너뛴다. --refresh 를 붙이면 전부 새로 받는다 (15분쯤 걸림).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { normalizeBase } from "../../src/lib/listings";

const DIR = "data/cache";
const DAY = 86_400_000;
const FROM = Date.parse("2024-02-01");

type Row = [number, number, number];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status === 418) && attempt < 3) {
      await sleep(30_000);
      continue;
    }
    throw new Error(`HTTP ${res.status} ${url}`);
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Exchange = {
  /** USDT 현물이 있는 코인 이름 목록 */
  bases: () => Promise<string[]>;
  /** FROM 이후 일봉 전체 */
  klines: (base: string) => Promise<Row[]>;
  gapMs: number;
};

const EXCHANGES: Record<string, Exchange> = {
  binance: {
    gapMs: 250,
    bases: async () =>
      (await getJson("https://api.binance.com/api/v3/exchangeInfo")).symbols
        .filter((s: any) => s.quoteAsset === "USDT")
        .map((s: any) => s.baseAsset),
    klines: async (b) =>
      (await getJson(`https://api.binance.com/api/v3/klines?symbol=${b}USDT&interval=1d&limit=1000`)).map(
        (k: any) => [Number(k[0]), Number(k[4]), Number(k[7])],
      ),
  },
  bybit: {
    gapMs: 150,
    bases: async () =>
      (
        await getJson("https://api.bybit.com/v5/market/instruments-info?category=spot&limit=1000")
      ).result.list
        .filter((s: any) => s.quoteCoin === "USDT")
        .map((s: any) => s.baseCoin),
    klines: async (b) =>
      (
        (await getJson(`https://api.bybit.com/v5/market/kline?category=spot&symbol=${b}USDT&interval=D&limit=1000`))
          .result.list ?? []
      ).map((k: any) => [Number(k[0]), Number(k[4]), Number(k[6])]),
  },
  okx: {
    gapMs: 150,
    bases: async () =>
      (await getJson("https://www.okx.com/api/v5/public/instruments?instType=SPOT")).data
        .filter((s: any) => s.quoteCcy === "USDT")
        .map((s: any) => s.baseCcy),
    // 한 번에 100개, 최신부터. after=ts 로 그 이전을 이어 받는다
    klines: async (b) => {
      const rows: Row[] = [];
      let after = "";
      for (;;) {
        const page: any[] = (
          await getJson(
            `https://www.okx.com/api/v5/market/history-candles?instId=${b}-USDT&bar=1Dutc&limit=100${after}`,
          )
        ).data;
        for (const k of page) rows.push([Number(k[0]), Number(k[4]), Number(k[7])]);
        if (page.length < 100 || Number(page[page.length - 1][0]) < FROM) return rows;
        after = `&after=${page[page.length - 1][0]}`;
        await sleep(150);
      }
    },
  },
  bitget: {
    gapMs: 150,
    bases: async () =>
      (await getJson("https://api.bitget.com/api/v2/spot/public/symbols")).data
        .filter((s: any) => s.quoteCoin === "USDT")
        .map((s: any) => s.baseCoin),
    // 한 번에 200개, endTime 이전 구간을 시간순으로 준다
    klines: async (b) => {
      const rows: Row[] = [];
      let end = Date.now();
      for (;;) {
        const page: any[] = (
          await getJson(
            `https://api.bitget.com/api/v2/spot/market/history-candles?symbol=${b}USDT&granularity=1Dutc&endTime=${end}&limit=200`,
          )
        ).data;
        for (const k of page) rows.push([Number(k[0]), Number(k[4]), Number(k[7])]);
        if (page.length < 200 || Number(page[0][0]) < FROM) return rows;
        end = Number(page[0][0]) - 1;
        await sleep(150);
      }
    },
  },
  gate: {
    gapMs: 200,
    bases: async () =>
      (await getJson("https://api.gateio.ws/api/v4/spot/currency_pairs"))
        .filter((s: any) => s.quote === "USDT")
        .map((s: any) => s.base),
    klines: async (b) =>
      (
        await getJson(`https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${b}_USDT&interval=1d&limit=1000`)
      ).map((k: any) => [Number(k[0]) * 1000, Number(k[2]), Number(k[1])]),
  },
  mexc: {
    gapMs: 200,
    bases: async () =>
      (await getJson("https://api.mexc.com/api/v3/exchangeInfo")).symbols
        .filter((s: any) => s.quoteAsset === "USDT")
        .map((s: any) => s.baseAsset),
    // 한 번에 500개. endTime 만 주면 무시되므로 startTime 과 같이 준다
    klines: async (b) => {
      const rows: Row[] = [];
      let range = "";
      for (;;) {
        const page: any[] = await getJson(
          `https://api.mexc.com/api/v3/klines?symbol=${b}USDT&interval=1d&limit=500${range}`,
        );
        for (const k of page) rows.push([Number(k[0]), Number(k[4]), Number(k[7])]);
        if (page.length < 500 || Number(page[0][0]) < FROM) return rows;
        const end = Number(page[0][0]) - 1;
        range = `&startTime=${end - 500 * DAY}&endTime=${end}`;
        await sleep(200);
      }
    },
  },
  kucoin: {
    gapMs: 350,
    bases: async () =>
      (await getJson("https://api.kucoin.com/api/v2/symbols")).data
        .filter((s: any) => s.quoteCurrency === "USDT")
        .map((s: any) => s.baseCurrency),
    klines: async (b) =>
      (
        (
          await getJson(
            `https://api.kucoin.com/api/v1/market/candles?type=1day&symbol=${b}-USDT&startAt=${FROM / 1000}&endAt=${Math.floor(Date.now() / 1000)}`,
          )
        ).data ?? []
      ).map((k: any) => [Number(k[0]) * 1000, Number(k[2]), Number(k[6])]),
  },
};
/* eslint-enable @typescript-eslint/no-explicit-any */

async function main() {
  const universe = JSON.parse(readFileSync(`${DIR}/universe.json`, "utf8")) as { base: string }[];
  const wanted = new Set(universe.map((u) => normalizeBase(u.base)));

  await Promise.all(
    Object.entries(EXCHANGES).map(async ([name, ex]) => {
      mkdirSync(`${DIR}/spot/${name}`, { recursive: true });
      let bases: string[];
      try {
        bases = [...new Set(await ex.bases())].filter((b) => wanted.has(b));
      } catch (e) {
        console.warn(`${name}: 종목 목록 실패 — ${e instanceof Error ? e.message : e}`);
        return;
      }
      const refresh = process.argv.includes("--refresh");
      const todo = bases.filter((b) => refresh || !existsSync(`${DIR}/spot/${name}/${b}.json`));
      console.log(`${name}: 대상 ${bases.length}개 중 ${todo.length}개 다운로드`);
      let failed = 0;
      for (const b of todo) {
        try {
          const rows = (await ex.klines(b))
            .map(([t, c, qv]): Row => [Math.floor(t / DAY) * DAY, c, qv])
            .filter((r) => r[0] >= FROM)
            .sort((a, z) => a[0] - z[0]);
          writeFileSync(`${DIR}/spot/${name}/${b}.json`, JSON.stringify(rows));
        } catch (e) {
          failed++;
          console.warn(`${name} ${b} 실패: ${e instanceof Error ? e.message : e}`);
        }
        await sleep(ex.gapMs);
      }
      console.log(`${name}: 완료${failed ? ` (${failed}개 실패)` : ""}`);
    }),
  );
}

main();
