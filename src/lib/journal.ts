/** 선물 매매 기록. 구글 드라이브의 trades.json 파일 하나에 전부 들어 있다 */
import { cacheLife } from "next/cache";
import { readJson, writeJson } from "./drive";
import type { Seed, Trade } from "./trade";

const FILE = "trades.json";
const DAY = 86_400_000;

export async function loadTrades() {
  const file = await readJson<Trade[]>(FILE);
  return { trades: file?.data ?? [], fileId: file?.id ?? null };
}

export function saveTrades(trades: Trade[], fileId: string | null) {
  return writeJson(FILE, trades, fileId);
}

const SEED_FILE = "seed.json";

export async function loadSeed() {
  const file = await readJson<Seed>(SEED_FILE);
  return { seed: file?.data ?? null, fileId: file?.id ?? null };
}

export function saveSeed(seed: Seed, fileId: string | null) {
  return writeJson(SEED_FILE, seed, fileId);
}

/** 매매 전에 읽을 메모 */
const NOTE_FILE = "note.json";

export async function loadNote() {
  const file = await readJson<{ text: string }>(NOTE_FILE);
  return { note: file?.data.text ?? "", fileId: file?.id ?? null };
}

export function saveNoteText(text: string, fileId: string | null) {
  return writeJson(NOTE_FILE, { text }, fileId);
}

export const afterExitComplete = (exitAt: string) => Date.now() > Date.parse(exitAt) + 7 * DAY;

/**
 * 청산한 뒤 7일 동안 가격이 내 방향으로 얼마나 더 갔는지 (바이낸스 선물 1시간봉).
 * 0.12 = 청산가보다 12% 더 유리한 가격까지 갔다. 조회 실패나 미상장이면 null.
 */
export async function afterExit(
  base: string,
  side: Trade["side"],
  exitAt: string,
  exitPrice: number,
  /** 청산 후 7일이 다 지났는지. 부르는 쪽에서 afterExitComplete 로 계산해 넘긴다 */
  complete: boolean,
) {
  "use cache";
  const from = Date.parse(exitAt);
  // 7일이 다 지났으면 값이 더 바뀌지 않는다
  if (complete) cacheLife("max");
  else cacheLife("hours");
  try {
    const res = await fetch(
      `https://fapi.binance.com/fapi/v1/klines?symbol=${base}USDT&interval=1h&startTime=${from}&limit=168`,
      { signal: AbortSignal.timeout(15_000) },
    );
    if (!res.ok) return null;
    const bars = (await res.json()) as string[][];
    if (bars.length === 0) return null;
    const extra =
      side === "long"
        ? Math.max(...bars.map((b) => Number(b[2]))) / exitPrice - 1
        : 1 - Math.min(...bars.map((b) => Number(b[3]))) / exitPrice;
    return { extra: Math.max(0, extra), complete };
  } catch {
    return null;
  }
}
