/**
 * OKX의 NES를 1시간마다 살펴, 큰 숏이 정리되기 시작했다는 신호가 새로 생기면 알릴 문구를 만든다.
 * 저장해 둔 상태 없이 "마지막으로 마감된 1시간 vs 그 전 1시간"을 비교하므로 같은 알림이 반복되지 않는다
 * (1시간에 한 번만 부른다는 가정. 실행이 빠지면 그 시간의 변화는 놓친다).
 */
const INST = "NES-USDT-SWAP";
const SPOT = "NES-USDT";
const HOUR = 3_600_000;
/** 4시간봉 마감이 이 가격을 위로 넘으면 진입 단계 알림, 아래로 깨면 경고 */
const BREAKOUTS = [
  { price: 0.0665, label: "1차 진입가 돌파 (0.0665)" },
  { price: 0.078, label: "2차 추가가 돌파 (0.078)" },
  { price: 0.09, label: "3차 추가가 돌파 (0.090)" },
];
const BREAKDOWN = { price: 0.052, label: "바닥 0.052 이탈 (관망)" };
/** 신호가 이 개수 이상으로 새로 늘면 알린다 */
const SIGNAL_STEPS = [2, 3];

type Row = string[];

async function okx(path: string): Promise<Row[]> {
  const res = await fetch(`https://www.okx.com${path}`, { signal: AbortSignal.timeout(15_000), cache: "no-store" });
  const body = (await res.json()) as { code: string; msg: string; data: Row[] };
  if (body.code !== "0") throw new Error(`OKX ${path}: ${body.msg}`);
  return body.data;
}

/** OKX 시계열(최신이 앞)을 시각 → 행 으로 */
const byTime = (rows: Row[]) => new Map(rows.map((r) => [Number(r[0]), r]));

type Signal = { name: string; on: boolean; value: string };

/** 마지막 마감 1시간의 신호, 그 전 1시간의 신호, 새로 생긴 일 */
export async function evaluateNes() {
  const [perp, spot, perp4h, oi, fund, top, taker] = await Promise.all([
    okx(`/api/v5/market/candles?instId=${INST}&bar=1H&limit=60`),
    okx(`/api/v5/market/candles?instId=${SPOT}&bar=1H&limit=60`),
    okx(`/api/v5/market/candles?instId=${INST}&bar=4H&limit=5`),
    okx(`/api/v5/rubik/stat/contracts/open-interest-history?instId=${INST}&period=1H&limit=60`),
    okx(`/api/v5/public/funding-rate-history?instId=${INST}&limit=60`).then((rows) =>
      (rows as unknown as { fundingTime: string; realizedRate: string }[]).map((r) => [r.fundingTime, r.realizedRate]),
    ),
    okx(`/api/v5/rubik/stat/contracts/long-short-position-ratio-contract-top-trader?instId=${INST}&period=1H&limit=10`),
    okx(`/api/v5/rubik/stat/taker-volume?ccy=NES&instType=SPOT&period=1H`),
  ]);

  // 마지막으로 마감된 1시간봉의 시작 시각
  const last = perp.find((r) => r[8] === "1");
  if (!last) throw new Error("마감된 1시간봉이 없습니다");
  const H = Number(last[0]);
  const perpAt = byTime(perp), spotAt = byTime(spot), oiAt = byTime(oi), topAt = byTime(top), takerAt = byTime(taker);

  const signalsAt = (h: number): Signal[] | null => {
    const p = perpAt.get(h), p24 = perpAt.get(h - 24 * HOUR), s = spotAt.get(h);
    const o = oiAt.get(h), o24 = oiAt.get(h - 24 * HOUR), t = topAt.get(h);
    if (!p || !p24 || !s || !o || !o24 || !t) return null;
    const ret24 = Number(p[4]) / Number(p24[4]) - 1;
    const oi24 = Number(o[3]) / Number(o24[3]) - 1;
    // 이 시간이 끝날 때까지 정산된 펀딩 3번 평균
    const f = fund.filter((r) => Number(r[0]) <= h + HOUR).slice(0, 3).map((r) => Number(r[1]));
    const fundAvg = f.reduce((a, b) => a + b, 0) / f.length;
    const basis = Number(p[4]) / Number(s[4]) - 1;
    const ls = Number(t[1]);
    // 현물 시장가 매수 비율, 최근 48시간 합계
    let buy = 0, all = 0;
    for (let k = 0; k < 48; k++) {
      const r = takerAt.get(h - k * HOUR);
      if (r) { buy += Number(r[2]); all += Number(r[1]) + Number(r[2]); }
    }
    const buyRatio = all ? buy / all : 0;
    const pct = (x: number, d = 1) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%`;
    return [
      { name: "가격↑인데 OI↓ (숏 정리)", on: ret24 > 0.1 && oi24 < -0.1, value: `24시간 가격 ${pct(ret24, 0)}, OI ${pct(oi24, 0)}` },
      { name: "펀딩비 정상화", on: fundAvg > -0.0005, value: `최근 3회 평균 ${pct(fundAvg, 3)}/시간` },
      { name: "선물이 현물보다 비쌈", on: basis >= 0, value: `차이 ${pct(basis, 1)}` },
      { name: "상위 트레이더 롱 우위", on: ls >= 1, value: `포지션 롱/숏 ${ls.toFixed(2)}` },
      { name: "현물 매수 55% 이상", on: buyRatio >= 0.55, value: `48시간 ${(buyRatio * 100).toFixed(0)}%` },
    ];
  };

  const cur = signalsAt(H);
  const prev = signalsAt(H - HOUR);
  if (!cur || !prev) throw new Error("OKX 시계열이 비어 있습니다");
  const count = (s: Signal[]) => s.filter((x) => x.on).length;
  const events: string[] = [];
  for (const step of SIGNAL_STEPS) {
    if (count(cur) >= step && count(prev) < step) events.push(`🟢 신호 ${step}개 이상 켜짐`);
  }

  // 방금 마감된 4시간봉이면 돌파/이탈 확인
  const closed4h = perp4h.filter((r) => r[8] === "1");
  if (closed4h.length >= 2 && Number(closed4h[0][0]) + 4 * HOUR === H + HOUR) {
    const c = Number(closed4h[0][4]), pc = Number(closed4h[1][4]);
    for (const b of BREAKOUTS) if (c > b.price && pc <= b.price) events.push(`🚀 4시간봉 ${b.label}`);
    if (c < BREAKDOWN.price && pc >= BREAKDOWN.price) events.push(`⚠️ 4시간봉 ${BREAKDOWN.label}`);
  }
  return { hourStart: H, price: Number(last[4]), cur, prev, events };
}

/** 새로 생긴 일이 있으면 텔레그램 문구, 없으면 null */
export async function checkNes(now = Date.now()): Promise<string | null> {
  const { hourStart, price, cur, events } = await evaluateNes();
  if (events.length === 0 || now - hourStart > 3 * HOUR) return null;
  const count = cur.filter((x) => x.on).length;
  return [
    `📡 <b>NES 관찰</b> (OKX) 가격 ${price}`,
    "",
    ...events,
    "",
    `<b>신호 ${count}/5</b>`,
    ...cur.map((s) => `${s.on ? "✅" : "▫️"} ${s.name}: ${s.value}`),
    "",
    "👉 https://www.okx.com/trade-swap/nes-usdt-swap",
  ].join("\n");
}
