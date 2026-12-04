"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import model from "@/data/model.json";
import { getWatchlist } from "@/lib/cached";
import { remove } from "@/lib/drive";
import { loadNote, loadSeed, loadTrades, saveNoteText, saveSeed, saveTrades } from "@/lib/journal";
import type { Trade } from "@/lib/trade";
import { isAuthed, signIn } from "@/lib/journal-auth";

export async function login(_: string | null, form: FormData): Promise<string | null> {
  if (await signIn(String(form.get("password") ?? ""))) {
    refresh();
    return null;
  }
  // 마구잡이로 넣어보는 것을 늦춘다
  await new Promise((r) => setTimeout(r, 1000));
  return process.env.JOURNAL_PASSWORD
    ? "비밀번호가 맞지 않습니다."
    : "JOURNAL_PASSWORD 환경 변수가 설정되지 않았습니다.";
}

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const LABEL: Record<string, string> = {
  entryPrice: "진입가",
  leverage: "레버리지",
  margin: "증거금",
  stop: "손절가",
  exitPrice: "청산가",
  amount: "금액",
  dailyLimit: "하루 손실 한도",
};
/** 숫자 칸. 63,000 처럼 쉼표나 빈칸을 넣어도 받는다 */
const plain = (form: FormData, key: string) => text(form, key).replace(/[,\s]/g, "");
const num = (form: FormData, key: string) => {
  const v = plain(form, key);
  if (v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`${LABEL[key] ?? key} 칸에는 0보다 큰 숫자만 넣어 주세요 (지금 값: ${text(form, key)})`);
  }
  return n;
};
/** 입력칸의 시각은 한국 시간으로 본다 */
const kst = (form: FormData, key: string) => {
  const v = text(form, key);
  return v === "" ? null : new Date(`${v}:00+09:00`).toISOString();
};

/** 새 매매를 적거나(id 없음) 기존 매매를 고친다. 실패하면 사유를 돌려준다 */
export async function saveTrade(form: FormData): Promise<string | null> {
  try {
    await save(form);
    refresh();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

async function save(form: FormData) {
  if (!(await isAuthed())) throw new Error("잠금을 먼저 풀어 주세요.");
  const id = text(form, "id");
  const base = text(form, "base").toUpperCase().replace(/USDT$/, "");
  const entryAt = kst(form, "entryAt");
  const entryPrice = num(form, "entryPrice");
  const leverage = num(form, "leverage");
  const margin = num(form, "margin");
  if (!base || !entryAt || !entryPrice || !leverage || !margin) {
    throw new Error("코인, 진입일시, 진입가, 레버리지, 증거금은 꼭 넣어야 합니다.");
  }
  const exitAt = kst(form, "exitAt");
  const exitPrice = num(form, "exitPrice");
  if (!exitAt || !exitPrice) throw new Error("청산일시와 청산가를 넣어 주세요.");

  // 실현손익은 손실이면 음수라서 num 을 쓰지 않는다
  const realizedText = plain(form, "realized");
  const realized = realizedText === "" ? null : Number(realizedText);
  if (realized !== null && !Number.isFinite(realized)) {
    throw new Error(`실현손익 값이 올바르지 않습니다: ${realizedText}`);
  }

  const { trades, fileId } = await loadTrades();
  const old = trades.find((t) => t.id === id);

  // 방금 들어간 알트면 그때의 워치리스트 등급을 같이 적어 둔다
  let tier = old?.tier ?? null;
  if (!old && Math.abs(Date.now() - Date.parse(entryAt)) < 6 * 3_600_000) {
    const coin = (await getWatchlist()).coins.find((c) => c.base === base);
    if (coin) tier = model.tiers[coin.tier].name;
  }

  const trade: Trade = {
    id: old?.id ?? randomUUID(),
    base,
    side: text(form, "side") === "short" ? "short" : "long",
    entryAt,
    entryPrice,
    leverage,
    margin,
    stop: num(form, "stop"),
    reason: text(form, "reason"),
    entryImages: form.getAll("entryImages").map(String),
    exitAt,
    exitPrice,
    exitReason: exitAt ? text(form, "exitReason") || null : null,
    // 근거 글과 사진은 reason, entryImages 한 곳에만 적는다 (예전 기록에만 값이 남아 있다)
    exitNote: "",
    exitImages: [],
    tier,
    realized,
    tags: [...new Set(text(form, "tags").split(",").map((s) => s.trim()).filter(Boolean))],
    keptStop: form.get("keptStop") === "on",
    keptPlan: form.get("keptPlan") === "on",
  };
  await saveTrades(
    old ? trades.map((t) => (t.id === trade.id ? trade : t)) : [...trades, trade],
    fileId,
  );
}

/** 시작 시드를 정한다. 다시 정하면 그 날짜부터 새로 계산한다 */
export async function setSeed(_: string | null, form: FormData): Promise<string | null> {
  try {
    if (!(await isAuthed())) throw new Error("잠금을 먼저 풀어 주세요.");
    const amount = num(form, "amount");
    const date = text(form, "date");
    if (!amount || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("시드와 시작일을 넣어 주세요.");
    const limit = num(form, "dailyLimit");
    const { seed, fileId } = await loadSeed();
    await saveSeed({ amount, date, flows: seed?.flows ?? [], dailyLimit: limit ? limit / 100 : null }, fileId);
    refresh();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** 매매 전에 읽을 메모를 저장한다. 실패하면 사유를 돌려준다 */
export async function saveNote(text: string): Promise<string | null> {
  try {
    if (!(await isAuthed())) throw new Error("잠금을 먼저 풀어 주세요.");
    const { fileId } = await loadNote();
    await saveNoteText(text.trim(), fileId);
    refresh();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** 입금이나 출금을 적는다 */
export async function addFlow(_: string | null, form: FormData): Promise<string | null> {
  try {
    if (!(await isAuthed())) throw new Error("잠금을 먼저 풀어 주세요.");
    const amount = num(form, "amount");
    const date = text(form, "date");
    if (!amount || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("날짜와 금액을 넣어 주세요.");
    const { seed, fileId } = await loadSeed();
    if (!seed) throw new Error("시작 시드를 먼저 정해 주세요.");
    const flow = { date, amount: text(form, "kind") === "out" ? -amount : amount };
    await saveSeed({ ...seed, flows: [...(seed.flows ?? []), flow] }, fileId);
    refresh();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** 입출금 한 줄을 지운다. 순서가 바뀌었을 때 엉뚱한 줄을 지우지 않게 날짜와 금액도 맞춰 본다 */
export async function deleteFlow(index: number, date: string, amount: number) {
  if (!(await isAuthed())) throw new Error("잠금을 먼저 풀어 주세요.");
  const { seed, fileId } = await loadSeed();
  const flow = seed?.flows?.[index];
  if (!seed || !flow || flow.date !== date || flow.amount !== amount) return;
  await saveSeed({ ...seed, flows: seed.flows!.filter((_, i) => i !== index) }, fileId);
  refresh();
}

export async function deleteTrade(id: string) {
  if (!(await isAuthed())) throw new Error("잠금을 먼저 풀어 주세요.");
  const { trades, fileId } = await loadTrades();
  const trade = trades.find((t) => t.id === id);
  if (!trade) return;
  await saveTrades(
    trades.filter((t) => t.id !== id),
    fileId,
  );
  // 사진은 지우다 실패해도 기록 삭제는 끝난 것으로 본다
  await Promise.allSettled([...trade.entryImages, ...trade.exitImages].map(remove));
  refresh();
}
