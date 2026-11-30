/**
 * 지표 스냅샷 수집기. data/snapshots.db (SQLite)에 쌓는다.
 *   npm run collect         한 번 수집
 *   npm run collect:watch   매시 정각마다 계속 수집
 */
import { mkdirSync } from "node:fs";
import Database from "better-sqlite3";
import { fetchListings, type Coin } from "../src/lib/listings";
import { fetchMetrics } from "../src/lib/metrics";

mkdirSync("data", { recursive: true });
const db = new Database("data/snapshots.db");
db.pragma("journal_mode = WAL");
db.exec(`
  -- 코인 × 거래소 × 시각별 지표. ts = 수집 시각(유닉스 초)
  CREATE TABLE IF NOT EXISTS metric_snapshots (
    ts INTEGER NOT NULL,
    base TEXT NOT NULL,
    exchange TEXT NOT NULL,
    oi REAL NOT NULL,
    perp_vol REAL NOT NULL,
    spot_vol REAL NOT NULL,
    funding REAL,
    funding_hours REAL,
    price REAL,
    PRIMARY KEY (base, exchange, ts)
  ) WITHOUT ROWID;

  -- 상장 상태가 바뀐 시점만 기록 (신규 상장·상폐·국내 상장 이벤트 추적용)
  -- flags 예: "binance:perp,bybit:spot,bybit:perp,upbit:KRW"
  CREATE TABLE IF NOT EXISTS listing_changes (
    ts INTEGER NOT NULL,
    base TEXT NOT NULL,
    flags TEXT NOT NULL,
    PRIMARY KEY (base, ts)
  ) WITHOUT ROWID;
`);

function flagsOf(c: Coin): string {
  const flags: string[] = [];
  for (const ex of ["binance", "bybit", "okx"] as const) {
    if (c[ex].spot) flags.push(`${ex}:spot`);
    if (c[ex].perp) flags.push(`${ex}:perp`);
  }
  for (const ex of ["upbit", "bithumb"] as const) {
    for (const quote of [...c[ex]].sort()) flags.push(`${ex}:${quote}`);
  }
  return flags.join(",");
}

const insertMetric = db.prepare(
  `INSERT OR REPLACE INTO metric_snapshots
   VALUES (@ts, @base, @exchange, @oi, @perpVol, @spotVol, @funding, @fundingHours, @price)`,
);
const latestFlags = db.prepare(
  `SELECT base, flags FROM listing_changes l
   WHERE ts = (SELECT MAX(ts) FROM listing_changes WHERE base = l.base)`,
);
const insertFlags = db.prepare(`INSERT OR REPLACE INTO listing_changes VALUES (?, ?, ?)`);

async function collect() {
  const ts = Math.floor(Date.now() / 1000);
  const listings = await fetchListings();
  const metrics = await fetchMetrics(listings.tradfi);

  let metricRows = 0;
  let changes = 0;
  db.transaction(() => {
    for (const [base, byExchange] of Object.entries(metrics.byBase)) {
      for (const [exchange, m] of Object.entries(byExchange)) {
        insertMetric.run({ ts, base, exchange, ...m });
        metricRows++;
      }
    }

    // 조회에 실패한 거래소가 있으면 "상폐"로 잘못 기록되므로 상장 변화는 건너뛴다
    if (Object.keys(listings.errors).length === 0) {
      const prev = new Map(
        (latestFlags.all() as { base: string; flags: string }[]).map((r) => [r.base, r.flags]),
      );
      const seen = new Set<string>();
      for (const c of listings.coins) {
        seen.add(c.base);
        const flags = flagsOf(c);
        if (prev.get(c.base) !== flags) {
          insertFlags.run(ts, c.base, flags);
          changes++;
        }
      }
      // 모든 거래소에서 사라진 코인은 빈 flags로 기록
      for (const [base, flags] of prev) {
        if (!seen.has(base) && flags !== "") {
          insertFlags.run(ts, base, "");
          changes++;
        }
      }
    }
  })();

  const errors = { ...listings.errors, ...metrics.errors };
  const failed = Object.entries(errors).map(([n, m]) => `${n}: ${m}`);
  console.log(
    `[${new Date().toLocaleString("ko-KR")}] 지표 ${metricRows}행, 상장 변화 ${changes}건` +
      (failed.length ? ` | 실패 — ${failed.join(", ")}` : ""),
  );
}

async function main() {
  if (!process.argv.includes("--watch")) return collect();
  for (;;) {
    await collect().catch((e) => console.error("수집 실패:", e));
    const msToNextHour = 3_600_000 - (Date.now() % 3_600_000);
    await new Promise((r) => setTimeout(r, msToNextHour));
  }
}

main();
