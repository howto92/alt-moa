/**
 * 펌핑 지표 정의와 유사도 점수 계산.
 * 분석 스크립트(scripts/pumps/analyze.ts)와 사이트(실시간 채점)가 같이 쓴다.
 */
export type Bar = { t: number; h: number; l: number; c: number; qv: number };

export const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
// ── 지표 정의: 값 → 구간 이름. null이면 그 표본은 해당 지표에서 제외 ──
export type Features = {
  age: number;
  ret7: number | null;
  range14: number | null;
  volSpike: number | null;
  dollarVol: number | null;
  fromHigh: number;
  funding3d: number | null;
  fundingHours: number | null;
  oiChg7: number | null;
  oiToMcap: number | null;
  mcap: number | null;
  spot: "none" | "other" | "binance";
  kr: boolean;
  spotVenue: "none" | "binance" | "spread" | "single";
  spotToPerp: number | null;
  /** 현물 거래대금 1위 거래소와 그 비중 (표시용) */
  spotTop: { exchange: string; share: number } | null;
  pumpHist: "none" | "high" | "fresh" | "mid" | "old";
  /** 바이낸스 알파에 있는지 (현재 기준) */
  alpha: boolean;
  /** 직전 30일 펀딩 정산 중 음수였던 비율 */
  fundNeg30: number | null;
};

const DAY = 86_400_000;

/** 현물 거래대금을 보는 거래소 */
export const SPOT_EXCHANGES = ["binance", "bybit", "okx", "bitget", "gate", "mexc", "kucoin"] as const;
export const SPOT_NAME: Record<string, string> = {
  binance: "바이낸스",
  bybit: "바이비트",
  okx: "OKX",
  bitget: "비트겟",
  gate: "게이트",
  mexc: "MEXC",
  kucoin: "쿠코인",
};

/**
 * 거래소별 하루 현물 거래대금(USDT) → 집중도 지표.
 * perpVol = 같은 날 바이낸스 선물 거래대금.
 */
export function spotFeatures(
  vols: Record<string, number>,
  perpVol: number,
): Pick<Features, "spotVenue" | "spotToPerp" | "spotTop"> {
  const sorted = Object.entries(vols).sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((a, [, v]) => a + v, 0);
  // 하루 $10k 미만이면 사실상 현물이 없는 것으로 본다
  if (total < 10_000) return { spotVenue: "none", spotToPerp: null, spotTop: null };
  const [exchange, v] = sorted[0];
  const share = v / total;
  return {
    spotVenue: share < 0.5 ? "spread" : exchange === "binance" ? "binance" : "single",
    spotToPerp: perpVol > 0 ? total / perpVol : null,
    spotTop: { exchange, share },
  };
}

/** 과거 펌핑의 고점 (일봉 시작 시각, 종가) */
export type PastPump = { peakT: number; peakC: number };

/** 과거 펌핑 이력과 그 뒤의 하락 상태. now = 기준 일봉의 시작 시각 */
export function pumpHistOf(past: PastPump[], now: number, close: number): Features["pumpHist"] {
  // 고점 후 7일이 지나 끝난 것으로 확정된 펌핑만 본다
  const last = past.filter((e) => e.peakT + 7 * DAY < now).at(-1);
  if (!last) return "none";
  if (close > last.peakC * 0.5) return "high";
  const days = (now - last.peakT) / DAY;
  return days < 30 ? "fresh" : days < 90 ? "mid" : "old";
}

/** 펀딩 정산 한 건 */
export type FundingPoint = { t: number; rate: number };

/**
 * closeTime 직전 30일 펀딩 정산 중 음수였던 비율. fund 는 시간순.
 * 이력이 30일을 다 덮지 못하면(상장 30일 미만 등) null.
 */
export function fundNeg30Of(fund: FundingPoint[], closeTime: number): number | null {
  const from = closeTime - 30 * DAY;
  if (fund.length === 0 || fund[0].t > from + DAY) return null;
  const xs = fund.filter((x) => x.t > from && x.t <= closeTime);
  return xs.length ? xs.filter((x) => x.rate < 0).length / xs.length : null;
}

const bucket = (edges: number[], names: string[]) => (v: number | null) =>
  v === null ? null : names[edges.findIndex((e) => v < e) === -1 ? edges.length : edges.findIndex((e) => v < e)];

export const FEATURES: {
  key: keyof Features;
  label: string;
  help: string;
  of: (f: Features) => string | null;
}[] = [
  {
    key: "spot",
    label: "해외 현물 상장",
    help: "바이낸스·바이비트·OKX 현물 상장 여부 (현재 기준)",
    of: (f) => ({ none: "현물 없음 (선물만)", other: "바이비트·OKX 현물만", binance: "바이낸스 현물 있음" })[f.spot],
  },
  {
    key: "alpha",
    label: "바이낸스 알파",
    help: "바이낸스 알파(온체인 마켓) 토큰인지 (현재 기준)",
    of: (f) => (f.alpha ? "알파 토큰" : "알파 아님"),
  },
  {
    key: "kr",
    label: "국내 원화 상장",
    help: "업비트·빗썸 원화 마켓 상장 여부 (현재 기준)",
    of: (f) => (f.kr ? "상장" : "미상장"),
  },
  {
    key: "spotVenue",
    label: "현물 거래가 몰린 곳",
    help: "해외 7개 거래소의 당일 현물 거래대금 중 1위 거래소의 비중이 50% 이상인지",
    of: (f) =>
      ({
        single: "바이낸스 외 한 곳에 집중",
        spread: "여러 곳에 분산",
        binance: "바이낸스에 집중",
        none: "현물 거래 없음",
      })[f.spotVenue],
  },
  {
    key: "spotToPerp",
    label: "현물 ÷ 선물 거래대금",
    help: "해외 7개 거래소 현물 거래대금 합 ÷ 바이낸스 선물 거래대금 (당일)",
    of: (f) =>
      bucket([0.05, 0.2, 1], ["5% 미만", "5~20%", "20~100%", "선물보다 많음"])(f.spotToPerp),
  },
  {
    key: "pumpHist",
    label: "과거 펌핑 후 상태",
    help: "직전 펌핑의 고점 종가 대비 -50% 이상 빠졌는지, 고점 후 며칠 지났는지",
    of: (f) =>
      ({
        fresh: "덤핑 후 30일 미만",
        mid: "덤핑 후 30~90일",
        high: "펌핑 후 아직 -50% 안 빠짐",
        old: "덤핑 후 90일 넘음",
        none: "펌핑 이력 없음",
      })[f.pumpHist],
  },
  {
    key: "age",
    label: "선물 상장 후 경과",
    help: "바이낸스 선물 첫 거래일부터 지난 날 수",
    of: (f) => bucket([30, 90, 365], ["30일 미만", "30~90일", "90일~1년", "1년 이상"])(f.age),
  },
  {
    key: "mcap",
    label: "시가총액",
    help: "유통량 × 가격. 최근 30일 표본만",
    of: (f) => bucket([20e6, 100e6, 500e6], ["$20M 미만", "$20M~100M", "$100M~500M", "$500M 이상"])(f.mcap),
  },
  {
    key: "oiToMcap",
    label: "OI ÷ 시총",
    help: "바이낸스 미결제약정 ÷ 시가총액. 최근 30일 표본만",
    of: (f) => bucket([0.05, 0.15, 0.4], ["5% 미만", "5~15%", "15~40%", "40% 이상"])(f.oiToMcap),
  },
  {
    key: "oiChg7",
    label: "OI 7일 변화",
    help: "바이낸스 미결제약정(USD)의 7일 전 대비 변화. 최근 30일 표본만",
    of: (f) => bucket([-0.2, 0.2, 1], ["20% 넘게 감소", "±20% 이내", "20~100% 증가", "2배 넘게 증가"])(f.oiChg7),
  },
  {
    key: "fundNeg30",
    label: "30일 펀딩 음수 비율",
    help: "직전 30일 펀딩 정산 중 음수(숏이 롱에게 냄)였던 비율",
    of: (f) =>
      bucket([0.001, 0.1, 0.3], ["음수 없음", "10% 미만", "10~30%", "30% 이상 (숏 우세)"])(f.fundNeg30),
  },
  {
    key: "funding3d",
    label: "펀딩비 (직전 3일 평균)",
    help: "8시간 기준으로 환산한 펀딩비의 3일 평균",
    of: (f) =>
      bucket([-0.001, -0.0001, 0.0002], ["-0.1% 이하 (숏 과열)", "-0.1~-0.01%", "보통 (-0.01~0.02%)", "0.02% 초과 (롱 과열)"])(
        f.funding3d,
      ),
  },
  {
    key: "fundingHours",
    label: "펀딩 주기",
    help: "직전 펀딩 정산 간격",
    of: (f) => (f.fundingHours === null ? null : f.fundingHours <= 1 ? "1시간" : f.fundingHours <= 4 ? "4시간" : "8시간"),
  },
  {
    key: "ret7",
    label: "직전 7일 수익률",
    help: "7일 전 종가 대비",
    of: (f) => bucket([-0.2, 0, 0.2, 0.5], ["-20% 이하", "-20~0%", "0~20%", "20~50%", "50% 이상"])(f.ret7),
  },
  {
    key: "range14",
    label: "직전 14일 가격 범위",
    help: "(14일 고가 − 저가) ÷ 저가. 작을수록 횡보",
    of: (f) => bucket([0.2, 0.4, 0.8], ["20% 미만 (횡보)", "20~40%", "40~80%", "80% 이상"])(f.range14),
  },
  {
    key: "volSpike",
    label: "당일 거래대금 급증",
    help: "당일 거래대금 ÷ 직전 14일 중앙값",
    of: (f) => bucket([0.5, 1.5, 3], ["절반 미만", "평소 수준", "1.5~3배", "3배 이상"])(f.volSpike),
  },
  {
    key: "dollarVol",
    label: "평소 거래대금",
    help: "직전 14일 일 거래대금 중앙값 (바이낸스 선물)",
    of: (f) => bucket([5e6, 20e6, 100e6], ["$5M 미만", "$5M~20M", "$20M~100M", "$100M 이상"])(f.dollarVol),
  },
  {
    key: "fromHigh",
    label: "역대 고점 대비 위치",
    help: "종가 ÷ 선물 상장 이후 최고가",
    of: (f) => bucket([0.1, 0.3, 0.6], ["-90% 넘게 하락", "-70~-90%", "-40~-70%", "고점 근처 (-40% 이내)"])(f.fromHigh),
  },
];

/** 점수에 쓰는 지표. 전 기간 표본이 있고 분석에서 구분력이 확인된 것만 */
export const SCORE_KEYS: (keyof Features)[] = [
  "alpha",
  "fundNeg30",
  "spotVenue",
  "spotToPerp",
  "pumpHist",
  "kr",
  "age",
  "range14",
  "volSpike",
  "ret7",
  "fromHigh",
];

/**
 * 일봉만으로 계산되는 지표. t = 기준 봉의 위치, high = 그 시점까지의 역대 고가.
 * 14일치 이력이 모자라면 해당 값은 null.
 */
export function priceFeatures(bars: Bar[], t: number, high: number) {
  const close = bars[t].c;
  const last14 = t >= 13 ? bars.slice(t - 13, t + 1) : null;
  const baseVol = t >= 14 ? median(bars.slice(t - 14, t).map((b) => b.qv)) : null;
  const lo = last14 ? Math.min(...last14.map((b) => b.l)) : 0;
  return {
    ret7: t >= 7 ? close / bars[t - 7].c - 1 : null,
    range14: last14 ? (Math.max(...last14.map((b) => b.h)) - lo) / lo : null,
    volSpike: baseVol ? bars[t].qv / baseVol : null,
    dollarVol: baseVol,
    fromHigh: close / high,
  };
}

/** analyze.ts 가 만드는 src/data/model.json 의 점수 부분 */
export type ScoreModel = {
  /** 지표 key → 구간 이름 → log(배수) */
  weights: Record<string, Record<string, number>>;
  /** 등급 하한 점수 (높은 등급부터). 어디에도 못 미치면 마지막 등급 */
  tierMins: number[];
};

const SCORE_FEATURES = FEATURES.filter((x) => SCORE_KEYS.includes(x.key));

/** 지표별로 어느 구간에 들었고 평균 대비 몇 배인지 */
export function partsOf(model: ScoreModel, f: Features) {
  return SCORE_FEATURES.flatMap((feat) => {
    const bucketName = feat.of(f);
    if (bucketName === null) return [];
    const w = model.weights[feat.key]?.[bucketName] ?? 0;
    return [{ label: feat.label, bucket: bucketName, lift: Math.exp(w) }];
  });
}

export function scoreOf(model: ScoreModel, f: Features) {
  return partsOf(model, f).reduce((a, p) => a + Math.log(p.lift), 0);
}

/** 0 = 가장 닮음. tierMins.length = 해당 없음 */
export function tierOf(model: ScoreModel, score: number) {
  const i = model.tierMins.findIndex((min) => score >= min);
  return i === -1 ? model.tierMins.length : i;
}
