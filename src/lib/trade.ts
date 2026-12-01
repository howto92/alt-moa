/** 매매 기록 한 건의 모양과 손익 계산. 화면(브라우저)에서도 쓰므로 서버 전용 코드를 넣지 않는다 */
export type Trade = {
  id: string;
  /** 코인 이름 (BTC, ETH …) */
  base: string;
  side: "long" | "short";
  entryAt: string;
  entryPrice: number;
  leverage: number;
  /** 증거금 (USDT) */
  margin: number;
  /** 진입할 때 정한 손절가 */
  stop: number | null;
  reason: string;
  /** 구글 드라이브 파일 ID */
  entryImages: string[];
  exitAt: string | null;
  exitPrice: number | null;
  exitReason: string | null;
  exitNote: string;
  exitImages: string[];
  /** 진입 당시 워치리스트 등급 (알트만, 없으면 null) */
  tier: string | null;
  // 아래는 나중에 생긴 칸이라 예전 기록에는 없다
  /** 거래소에 찍힌 실현손익 (USDT, 수수료·펀딩 포함). 적었으면 계산한 손익 대신 쓴다 */
  realized?: number | null;
  /** 셋업 태그 (돌파, 눌림 …) */
  tags?: string[];
  /** 손절가를 지켰나 */
  keptStop?: boolean;
  /** 계획한 자리에서 들어갔나 */
  keptPlan?: boolean;
};

/** 입출금. amount 가 양수면 입금, 음수면 출금 (USDT). date 는 한국 날짜 */
export type Flow = { date: string; amount: number };

/** 시작 시드. date(한국 날짜, YYYY-MM-DD)가 시작되는 시점에 amount USDT 를 갖고 있었다 */
export type Seed = {
  amount: number;
  date: string;
  flows?: Flow[];
  /** 하루 손실 한도 (0.03 = 3%). 넘기면 경고를 띄운다 */
  dailyLimit?: number | null;
};

export const DEFAULT_TAGS = ["돌파", "눌림", "추세", "역추세", "펀딩 역이용"];

const DAY = 86_400_000;
/** 시각(ms) → 한국 날짜 YYYY-MM-DD */
export const dayKey = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

/**
 * 시작 시드에 그날 청산한 매매의 손익을 더해 가며 날마다의 시드를 만든다 (시작일 → 오늘).
 * value 는 그날이 끝났을 때의 시드, ret 는 그날 수익률.
 * 입출금(flow)은 그날 시작할 때 들어온 것으로 보고, 수익률에는 넣지 않는다.
 */
export function seedDays(seed: Seed, trades: Trade[], now: number) {
  const pnlByDay = new Map<string, number>();
  for (const t of trades) {
    const r = result(t);
    if (!r || !t.exitAt) continue;
    const key = dayKey(Date.parse(t.exitAt));
    if (key >= seed.date) pnlByDay.set(key, (pnlByDay.get(key) ?? 0) + r.pnl);
  }
  const flowByDay = new Map<string, number>();
  for (const f of seed.flows ?? []) {
    if (f.date >= seed.date) flowByDay.set(f.date, (flowByDay.get(f.date) ?? 0) + f.amount);
  }
  const days: { date: string; flow: number; pnl: number; value: number; ret: number }[] = [];
  const today = dayKey(now);
  let value = seed.amount;
  for (let ms = Date.parse(`${seed.date}T00:00:00+09:00`); dayKey(ms) <= today; ms += DAY) {
    const date = dayKey(ms);
    const flow = flowByDay.get(date) ?? 0;
    value += flow;
    const pnl = pnlByDay.get(date) ?? 0;
    const ret = value > 0 ? pnl / value : 0;
    value += pnl;
    days.push({ date, flow, pnl, value, ret });
  }
  return days;
}

export const EXIT_REASONS =["목표 도달", "손절", "불안해서", "펀딩 부담", "기타"];

/** 청산한 매매의 손익. 아직 들고 있으면 null */
export function result(t: Trade) {
  if (t.exitPrice === null || t.exitAt === null) return null;
  const dir = t.side === "long" ? 1 : -1;
  /** 가격이 내 방향으로 움직인 비율 */
  const move = (t.exitPrice / t.entryPrice - 1) * dir;
  const risk = t.stop === null ? null : Math.abs(t.entryPrice - t.stop) / t.entryPrice;
  // 거래소 실현손익을 적었으면 그 값을, 아니면 가격으로 계산한 값을 쓴다
  const pnl = t.realized ?? t.margin * move * t.leverage;
  return {
    move,
    /** 증거금 대비 수익률 */
    pnlPct: pnl / t.margin,
    pnl,
    /** 손절 폭의 몇 배를 벌었나 */
    r: risk ? move / risk : null,
    holdMs: Date.parse(t.exitAt) - Date.parse(t.entryAt),
  };
}
