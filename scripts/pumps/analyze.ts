/**
 * 펌핑 이벤트 검출 + 직전 지표의 적중률 분석 → src/data/pumps.json
 * 현재 코인들의 유사도 점수 → src/data/watchlist.json
 *   npx tsx scripts/pumps/analyze.ts
 * 먼저 scripts/pumps/fetch.ts 로 data/cache 를 채워야 한다.
 *
 * 정의
 *   펌핑일(t)  : t일 종가 대비 이후 7일 내 종가가 2배 이상
 *                (고가가 아닌 종가 기준 — 순간 꼬리로 부풀려지는 걸 막는다)
 *   이벤트     : 연속된 펌핑일 묶음의 첫 날. 고점 이후 7일은 같은 이벤트로 본다
 *   모든 지표는 t일 종가 시점까지의 데이터만 쓴다 (미래 정보 없음)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fetchListings, normalizeBase } from "../../src/lib/listings";

const DIR = "data/cache";
const DAY = 86_400_000;
const WINDOW = 7;
const COOLDOWN = 7;
const TARGET = 2;
/** 점수에 쓰는 지표. 전 기간 표본이 있고 3단계에서 구분력이 확인된 것만 */
const SCORE_KEYS = ["spot", "kr", "age", "range14", "volSpike", "ret7", "fromHigh"];
/** 이 날짜 이전으로 배수를 정하고, 이후로 검증한다 */
const SPLIT = Date.parse("2026-06-01");

type Universe = { symbol: string; base: string; onboardDate: number }[];
type Bar = { t: number; h: number; l: number; c: number; qv: number };

const read = <T>(path: string): T | null =>
  existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : null;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

// ── 지표 정의: 값 → 구간 이름. null이면 그 표본은 해당 지표에서 제외 ──
type Features = {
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
};

const bucket = (edges: number[], names: string[]) => (v: number | null) =>
  v === null ? null : names[edges.findIndex((e) => v < e) === -1 ? edges.length : edges.findIndex((e) => v < e)];

const FEATURES: {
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
    key: "kr",
    label: "국내 원화 상장",
    help: "업비트·빗썸 원화 마켓 상장 여부 (현재 기준)",
    of: (f) => (f.kr ? "상장" : "미상장"),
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
    of: (f) => bucket([0.2, 0.5, 0.8], ["-80% 넘게 하락", "-50~-80%", "-20~-50%", "고점 근처 (-20% 이내)"])(f.fromHigh),
  },
];

async function main() {
  const universe = read<Universe>(`${DIR}/universe.json`);
  if (!universe) throw new Error("data/cache 가 없습니다. 먼저 scripts/pumps/fetch.ts 를 실행하세요.");

  const listings = await fetchListings();
  if (Object.keys(listings.errors).length) {
    throw new Error(`상장 목록 조회 실패: ${JSON.stringify(listings.errors)}`);
  }
  const coinOf = new Map(listings.coins.map((c) => [c.base, c]));

  type Sample = { f: Features; pump: boolean; eventStart: boolean; t: number };
  /** 심볼별 가장 최근 마감일의 지표 (워치리스트 채점용) */
  const current: { symbol: string; base: string; f: Features }[] = [];
  const samples: Sample[] = [];
  const events: object[] = [];
  let firstDay = Infinity;
  let lastDay = 0;
  let fundingSymbols = 0;
  const currentDay = new Map<string, number>();

  for (const u of universe) {
    const raw = read<(string | number)[][]>(`${DIR}/klines/${u.symbol}.json`);
    if (!raw || raw.length < 3) continue;
    // 마지막 봉은 아직 진행 중인 오늘이라 버린다
    const bars: Bar[] = raw.slice(0, -1).map((k) => ({
      t: Number(k[0]),
      h: Number(k[2]),
      l: Number(k[3]),
      c: Number(k[4]),
      qv: Number(k[7]),
    }));
    const n = bars.length;
    firstDay = Math.min(firstDay, bars[0].t);
    lastDay = Math.max(lastDay, bars[n - 1].t);
    // 일봉이 1000개 꽉 찼으면 그 이전 이력이 잘린 것 → 상장일은 onboardDate로 계산
    const ageAt = (t: number) => Math.floor((bars[t].t - Math.min(u.onboardDate, bars[0].t)) / DAY);

    const coin = coinOf.get(normalizeBase(u.base));
    const spot: Features["spot"] = coin?.binance.spot
      ? "binance"
      : coin?.bybit.spot || coin?.okx.spot
        ? "other"
        : "none";
    const kr = !!coin && (coin.upbit.includes("KRW") || coin.bithumb.includes("KRW"));

    // OI 이력: timestamp(00:00 UTC) 시점 값 = 전날 종가 시점
    const oiRaw =
      read<{ sumOpenInterestValue: string; CMCCirculatingSupply: string; timestamp: number }[]>(
        `${DIR}/oi/${u.symbol}.json`,
      ) ?? [];
    const oiAt = new Map(oiRaw.map((o) => [o.timestamp, o]));

    // 펀딩 이력: 시간순
    const fundRaw =
      read<{ fundingTime: number; fundingRate: string }[]>(`${DIR}/funding/${u.symbol}.json`) ?? [];
    if (fundRaw.length) fundingSymbols++;
    const fund = fundRaw.map((x, i) => {
      const hours = i > 0 ? Math.round((x.fundingTime - fundRaw[i - 1].fundingTime) / 3_600_000) : null;
      return { t: x.fundingTime, rate: Number(x.fundingRate), hours };
    });

    let runHigh = 0;
    const highUpTo: number[] = [];
    for (const b of bars) highUpTo.push((runHigh = Math.max(runHigh, b.h)));

    const featuresAt = (t: number): Features => {
      const close = bars[t].c;
      const closeTime = bars[t].t + DAY;
      const last14 = t >= 13 ? bars.slice(t - 13, t + 1) : null;
      const prev14 = t >= 14 ? bars.slice(t - 14, t).map((b) => b.qv) : null;
      const baseVol = prev14 ? median(prev14) : null;

      const oiNow = oiAt.get(closeTime);
      const oiPrev = oiAt.get(closeTime - 7 * DAY);
      const oiVal = oiNow ? Number(oiNow.sumOpenInterestValue) : null;
      const supply = oiNow ? Number(oiNow.CMCCirculatingSupply) : 0;
      const mcap = supply > 0 ? supply * close : null;

      // 펀딩: 종가 시점 이전 3일. 이력의 맨 앞 구간(주기 계산 불가)은 제외
      const recent = fund.filter((x) => x.t <= closeTime && x.t > closeTime - 3 * DAY && x.hours);
      const covered = fund.length > 0 && fund[0].t <= closeTime - 3 * DAY;
      const funding3d =
        covered && recent.length
          ? recent.reduce((s, x) => s + (x.rate * 8) / x.hours!, 0) / recent.length
          : null;

      return {
        age: ageAt(t),
        ret7: t >= 7 ? close / bars[t - 7].c - 1 : null,
        range14: last14
          ? (Math.max(...last14.map((b) => b.h)) - Math.min(...last14.map((b) => b.l))) /
            Math.min(...last14.map((b) => b.l))
          : null,
        volSpike: baseVol ? bars[t].qv / baseVol : null,
        dollarVol: baseVol,
        fromHigh: close / highUpTo[t],
        funding3d,
        fundingHours: covered && recent.length ? recent[recent.length - 1].hours : null,
        oiChg7:
          oiVal !== null && oiPrev && Number(oiPrev.sumOpenInterestValue) > 0
            ? oiVal / Number(oiPrev.sumOpenInterestValue) - 1
            : null,
        oiToMcap: oiVal !== null && mcap ? oiVal / mcap : null,
        mcap,
        spot,
        kr,
      };
    };

    /** t 이후 WINDOW일 종가의 최댓값 ÷ t 종가 */
    const forwardGain = (t: number) => {
      let hi = 0;
      for (let i = t + 1; i <= Math.min(t + WINDOW, n - 1); i++) hi = Math.max(hi, bars[i].c);
      return hi / bars[t].c;
    };

    let cooldownUntil = -1;
    for (let t = 0; t < n - 1; t++) {
      const pump = forwardGain(t) >= TARGET;
      const eventStart = pump && t > cooldownUntil;
      const f = featuresAt(t);

      if (eventStart) {
        // 고점(종가): 이후 7일 안에 더 높은 종가가 나오면 계속 따라간다
        let p = t + 1;
        for (let i = t + 1; i <= Math.min(t + WINDOW, n - 1); i++) if (bars[i].c > bars[p].c) p = i;
        for (let i = p + 1; i <= Math.min(p + COOLDOWN, n - 1); i++) if (bars[i].c > bars[p].c) p = i;
        cooldownUntil = p + COOLDOWN;
        const after = (d: number) => (p + d < n ? bars[p + d].c / bars[p].c - 1 : null);
        const from = Math.max(0, t - 30);
        const to = Math.min(n - 1, p + 14);
        events.push({
          symbol: u.symbol,
          base: normalizeBase(u.base),
          start: new Date(bars[t].t).toISOString().slice(0, 10),
          peak: new Date(bars[p].t).toISOString().slice(0, 10),
          days: p - t,
          gain: bars[p].c / bars[t].c,
          after7: after(7),
          after30: after(30),
          features: f,
          /** 시작 30일 전 ~ 고점 14일 후 종가. startIdx/peakIdx 는 이 배열 안의 위치 */
          spark: bars.slice(from, to + 1).map((b) => b.c),
          startIdx: t - from,
          peakIdx: p - from,
        });
      }
      // 적중률 통계는 WINDOW일 뒤까지 결과가 확정된 날만 쓴다
      if (t + WINDOW <= n - 1) samples.push({ f, pump, eventStart, t: bars[t].t });
    }
    // 최신 봉이 전체 최신일과 같은 심볼만 (거래 중단된 심볼 제외는 아래에서 처리)
    current.push({ symbol: u.symbol, base: normalizeBase(u.base), f: featuresAt(n - 1) });
    currentDay.set(u.symbol, bars[n - 1].t);
  }

  const total = samples.length;
  const pumpDays = samples.filter((s) => s.pump).length;
  const baseRate = pumpDays / total;

  const lifts = FEATURES.map(({ key, label, help, of }) => {
    const groups = new Map<string, { n: number; pumpDays: number; events: number }>();
    for (const s of samples) {
      const name = of(s.f);
      if (name === null) continue;
      const g = groups.get(name) ?? { n: 0, pumpDays: 0, events: 0 };
      g.n++;
      if (s.pump) g.pumpDays++;
      if (s.eventStart) g.events++;
      groups.set(name, g);
    }
    const n = [...groups.values()].reduce((a, g) => a + g.n, 0);
    const p = [...groups.values()].reduce((a, g) => a + g.pumpDays, 0);
    // 이 지표 값이 있는 표본만의 기준 확률 (최근 30일 한정 지표는 전체 기준과 다르다)
    const rate0 = p / n;
    return {
      key,
      label,
      help,
      samples: n,
      baseRate: rate0,
      buckets: [...groups.entries()]
        .map(([name, g]) => ({
          name,
          ...g,
          rate: g.pumpDays / g.n,
          lift: rate0 > 0 ? g.pumpDays / g.n / rate0 : null,
        }))
        .sort((a, b) => b.rate - a.rate),
    };
  });

  const out = {
    generatedAt: new Date().toISOString(),
    definition: { windowDays: WINDOW, target: TARGET },
    universe: universe.length,
    from: new Date(firstDay).toISOString().slice(0, 10),
    to: new Date(lastDay).toISOString().slice(0, 10),
    samples: total,
    pumpDays,
    baseRate,
    fundingSymbols,
    events: (events as { start: string }[]).sort((a, b) => b.start.localeCompare(a.start)),
    lifts,
  };
  mkdirSync("src/data", { recursive: true });
  writeFileSync("src/data/pumps.json", JSON.stringify(out));

  // ── 워치리스트: 유사도 점수 ──
  // 점수 = 지표별 log(배수)의 합. 앞 기간(train)으로 배수를 정하고,
  // 그 뒤 기간(test)에서 등급별 실제 펌핑 확률을 재서 과적합 여부를 확인한다.
  const scoreFeatures = FEATURES.filter((x) => SCORE_KEYS.includes(x.key));
  const train = samples.filter((s) => s.t < SPLIT);
  const test = samples.filter((s) => s.t >= SPLIT);
  const rateOf = (xs: Sample[]) => xs.filter((s) => s.pump).length / xs.length;
  const trainRate = rateOf(train);

  const weights = new Map<string, Map<string, number>>();
  for (const feat of scoreFeatures) {
    const groups = new Map<string, { n: number; k: number }>();
    for (const s of train) {
      const name = feat.of(s.f);
      if (name === null) continue;
      const g = groups.get(name) ?? { n: 0, k: 0 };
      g.n++;
      if (s.pump) g.k++;
      groups.set(name, g);
    }
    // 표본이 적은 구간이 극단값을 갖지 않게 평균 쪽으로 당긴다 (가상 표본 200일)
    const PRIOR = 200;
    weights.set(
      feat.key,
      new Map(
        [...groups].map(([name, g]) => [
          name,
          Math.log((g.k + PRIOR * trainRate) / (g.n + PRIOR) / trainRate),
        ]),
      ),
    );
  }
  const partsOf = (f: Features) =>
    scoreFeatures.flatMap((feat) => {
      const name = feat.of(f);
      if (name === null) return [];
      const w = weights.get(feat.key)!.get(name) ?? 0;
      return [{ label: feat.label, bucket: name, lift: Math.exp(w) }];
    });
  const scoreOf = (f: Features) => partsOf(f).reduce((a, p) => a + Math.log(p.lift), 0);

  const trainScores = train.map((s) => scoreOf(s.f)).sort((a, b) => a - b);
  const quantile = (q: number) => trainScores[Math.floor(q * (trainScores.length - 1))];
  const TIERS = [
    { name: "매우 유사", share: "상위 1%", min: quantile(0.99) },
    { name: "유사", share: "상위 1~5%", min: quantile(0.95) },
    { name: "약간 유사", share: "상위 5~20%", min: quantile(0.8) },
    { name: "해당 없음", share: "나머지 80%", min: -Infinity },
  ];
  const tierOf = (score: number) => TIERS.findIndex((t) => score >= t.min);
  const tierStats = (xs: Sample[]) => {
    const stats = TIERS.map(() => ({ n: 0, pumpDays: 0 }));
    for (const s of xs) {
      const st = stats[tierOf(scoreOf(s.f))];
      st.n++;
      if (s.pump) st.pumpDays++;
    }
    return stats.map((st) => ({ ...st, rate: st.n ? st.pumpDays / st.n : null }));
  };
  const trainStats = tierStats(train);
  const testStats = tierStats(test);

  const watch = {
    generatedAt: new Date().toISOString(),
    asOf: new Date(lastDay).toISOString().slice(0, 10),
    definition: { windowDays: WINDOW, target: TARGET },
    split: new Date(SPLIT).toISOString().slice(0, 10),
    trainRate,
    testRate: rateOf(test),
    tiers: TIERS.map((t, i) => ({
      name: t.name,
      share: t.share,
      train: trainStats[i],
      test: testStats[i],
    })),
    coins: current
      .filter((c) => currentDay.get(c.symbol) === lastDay)
      .map((c) => {
        const score = scoreOf(c.f);
        return {
          symbol: c.symbol,
          base: c.base,
          score,
          tier: tierOf(score),
          parts: partsOf(c.f),
          mcap: c.f.mcap,
          oiToMcap: c.f.oiToMcap,
          oiChg7: c.f.oiChg7,
          ret7: c.f.ret7,
        };
      })
      .sort((a, b) => b.score - a.score),
  };
  writeFileSync("src/data/watchlist.json", JSON.stringify(watch));
  console.log(`\n워치리스트 (${watch.asOf} 기준, train < ${watch.split} ≤ test)`);
  console.log(`  평균: train ${(trainRate * 100).toFixed(2)}%, test ${(watch.testRate * 100).toFixed(2)}%`);
  for (const t of watch.tiers) {
    console.log(
      `  ${t.name.padEnd(8)} train ${((t.train.rate ?? 0) * 100).toFixed(2)}% (n=${t.train.n})  test ${((t.test.rate ?? 0) * 100).toFixed(2)}% (n=${t.test.n}, 펌핑일 ${t.test.pumpDays})  현재 ${watch.coins.filter((c) => watch.tiers[c.tier] === t).length}개`,
    );
  }
  console.log("  상위 15: " + watch.coins.slice(0, 15).map((c) => `${c.base}(${c.score.toFixed(1)})`).join(" "));

  console.log(
    `${out.from} ~ ${out.to}, ${universe.length}개 심볼, 표본 ${total}일, 펌핑일 ${pumpDays} (${(baseRate * 100).toFixed(2)}%), 이벤트 ${events.length}건, 펀딩 이력 ${fundingSymbols}개`,
  );
  for (const l of lifts) {
    console.log(`\n${l.label} — 표본 ${l.samples}, 기준 ${(l.baseRate * 100).toFixed(2)}%`);
    for (const b of l.buckets) {
      console.log(
        `  ${b.name.padEnd(22)} n=${String(b.n).padStart(6)} 이벤트 ${String(b.events).padStart(3)}  ${(b.rate * 100).toFixed(2)}%  ${b.lift?.toFixed(2)}배`,
      );
    }
  }
}

main();
