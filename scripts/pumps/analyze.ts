/**
 * 펌핑 이벤트 검출 + 직전 지표의 적중률 분석 → src/data/pumps.json
 * 유사도 점수의 가중치·등급 기준 → src/data/model.json (사이트가 이걸로 실시간 채점)
 *   npx tsx scripts/pumps/analyze.ts
 * 먼저 scripts/pumps/fetch.ts 로 data/cache 를 채워야 한다.
 *
 * 정의
 *   펌핑일(t)  : t일 종가 대비 이후 90일 내 종가가 10배 이상
 *                (고가가 아닌 종가 기준 — 순간 꼬리로 부풀려지는 걸 막는다)
 *   이벤트     : 연속된 펌핑일 묶음의 첫 날. 고점 이후 7일은 같은 이벤트로 본다
 *   모든 지표는 t일 종가 시점까지의 데이터만 쓴다 (미래 정보 없음)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fetchAlphaTokens } from "../../src/lib/alpha-futures";
import { fetchListings, normalizeBase } from "../../src/lib/listings";
import {
  FEATURES,
  SCORE_KEYS,
  fundNeg30Of,
  SPOT_EXCHANGES,
  median,
  priceFeatures,
  pumpHistOf,
  scoreOf,
  spotFeatures,
  tierOf,
  type Bar,
  type Features,
  type PastPump,
  type ScoreModel,
} from "../../src/lib/pump-features";

const DIR = "data/cache";
const DAY = 86_400_000;
const WINDOW = 90;
const COOLDOWN = 7;
const TARGET = 10;
/** 이 날짜 이전으로 배수를 정하고, 이후로 검증한다. 결과 확정에 90일이 걸려서 검증 기간을 넉넉히 둔다 */
const SPLIT = Date.parse("2026-03-01");

type Universe = { symbol: string; base: string; onboardDate: number }[];

const read = <T>(path: string): T | null =>
  existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : null;

async function main() {
  const universe = read<Universe>(`${DIR}/universe.json`);
  if (!universe) throw new Error("data/cache 가 없습니다. 먼저 scripts/pumps/fetch.ts 를 실행하세요.");

  const listings = await fetchListings();
  if (Object.keys(listings.errors).length) {
    throw new Error(`상장 목록 조회 실패: ${JSON.stringify(listings.errors)}`);
  }
  const coinOf = new Map(listings.coins.map((c) => [c.base, c]));
  const alphaTokens = await fetchAlphaTokens();

  type Sample = { f: Features; pump: boolean; eventStart: boolean; t: number };
  /** 심볼별 역대 고가와 유통량. 사이트의 실시간 채점이 참고한다 */
  const ath: Record<string, number> = {};
  const supply: Record<string, number> = {};
  /** 심볼별 최근 펌핑 고점 2건 */
  const pastPumps: Record<string, PastPump[]> = {};
  const samples: Sample[] = [];
  const events: object[] = [];
  let firstDay = Infinity;
  let lastDay = 0;
  let fundingSymbols = 0;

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
    const alpha = alphaTokens.has(normalizeBase(u.base));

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

    // 거래소별 현물 일봉. 선물과 가격이 안 맞으면 이름만 같은 다른 코인이라 버린다
    const perpClose = new Map(bars.map((b) => [b.t, b.c]));
    const spotVol: Record<string, Map<number, number>> = {};
    for (const ex of SPOT_EXCHANGES) {
      const rows = read<[number, number, number][]>(`${DIR}/spot/${ex}/${normalizeBase(u.base)}.json`);
      if (!rows) continue;
      const ratios = rows
        .filter((r) => perpClose.has(r[0]) && r[1] > 0)
        .map((r) => r[1] / perpClose.get(r[0])!);
      if (ratios.length < 3) continue;
      const m = median(ratios);
      // 1000PEPE 처럼 선물 쪽이 1000배·100만배 단위인 경우 포함
      if (![1, 1e-3, 1e-6].some((k) => m / k > 0.8 && m / k < 1.25)) continue;
      spotVol[ex] = new Map(rows.map((r) => [r[0], r[2]]));
    }
    const past: PastPump[] = [];

    let runHigh = 0;
    const highUpTo: number[] = [];
    for (const b of bars) highUpTo.push((runHigh = Math.max(runHigh, b.h)));

    const featuresAt = (t: number): Features => {
      const close = bars[t].c;
      const closeTime = bars[t].t + DAY;


      const oiNow = oiAt.get(closeTime);
      const oiPrev = oiAt.get(closeTime - 7 * DAY);
      const oiVal = oiNow ? Number(oiNow.sumOpenInterestValue) : null;
      const circulating = oiNow ? Number(oiNow.CMCCirculatingSupply) : 0;
      const mcap = circulating > 0 ? circulating * close : null;

      // 펀딩: 종가 시점 이전 3일. 이력의 맨 앞 구간(주기 계산 불가)은 제외
      const recent = fund.filter((x) => x.t <= closeTime && x.t > closeTime - 3 * DAY && x.hours);
      const covered = fund.length > 0 && fund[0].t <= closeTime - 3 * DAY;
      const funding3d =
        covered && recent.length
          ? recent.reduce((s, x) => s + (x.rate * 8) / x.hours!, 0) / recent.length
          : null;

      return {
        age: ageAt(t),
        ...priceFeatures(bars, t, highUpTo[t]),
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
        ...spotFeatures(
          Object.fromEntries(
            Object.entries(spotVol).map(([ex, vols]) => [ex, vols.get(bars[t].t) ?? 0]),
          ),
          bars[t].qv,
        ),
        pumpHist: pumpHistOf(past, bars[t].t, close),
        alpha,
        fundNeg30: fundNeg30Of(fund, closeTime),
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
        past.push({ peakT: bars[p].t, peakC: bars[p].c });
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
    ath[u.symbol] = highUpTo[n - 1];
    if (past.length) pastPumps[u.symbol] = past.slice(-2);
    const lastSupply = Number(oiRaw[oiRaw.length - 1]?.CMCCirculatingSupply ?? 0);
    if (lastSupply > 0) supply[u.symbol] = lastSupply;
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
  })
    // 미결제약정 지표는 최근 30일치뿐이라, 결과 확정에 90일이 걸리는 지금 정의로는 표본이 없다
    .filter((l) => l.samples > 0);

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

  // ── 유사도 점수 모델 ──
  // 점수 = 지표별 log(배수)의 합. 앞 기간(train)으로 배수를 정하고,
  // 그 뒤 기간(test)에서 등급별 실제 펌핑 확률을 재서 과적합 여부를 확인한다.
  const train = samples.filter((s) => s.t < SPLIT);
  const test = samples.filter((s) => s.t >= SPLIT);
  const rateOf = (xs: Sample[]) => xs.filter((s) => s.pump).length / xs.length;
  const trainRate = rateOf(train);

  const model: ScoreModel = { weights: {}, tierMins: [] };
  for (const feat of FEATURES.filter((x) => SCORE_KEYS.includes(x.key))) {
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
    model.weights[feat.key] = Object.fromEntries(
      [...groups].map(([name, g]) => [
        name,
        Math.log((g.k + PRIOR * trainRate) / (g.n + PRIOR) / trainRate),
      ]),
    );
  }

  const trainScores = train.map((s) => scoreOf(model, s.f)).sort((a, b) => a - b);
  const quantile = (q: number) => trainScores[Math.floor(q * (trainScores.length - 1))];
  model.tierMins = [quantile(0.99), quantile(0.95), quantile(0.8)];
  const TIERS = [
    { name: "매우 유사", share: "상위 1%" },
    { name: "유사", share: "상위 1~5%" },
    { name: "약간 유사", share: "상위 5~20%" },
    { name: "해당 없음", share: "나머지 80%" },
  ];
  const tierStats = (xs: Sample[]) => {
    const stats = TIERS.map(() => ({ n: 0, pumpDays: 0 }));
    for (const s of xs) {
      const st = stats[tierOf(model, scoreOf(model, s.f))];
      st.n++;
      if (s.pump) st.pumpDays++;
    }
    return stats.map((st) => ({ ...st, rate: st.n ? st.pumpDays / st.n : null }));
  };
  const trainStats = tierStats(train);
  const testStats = tierStats(test);

  const modelFile = {
    generatedAt: new Date().toISOString(),
    asOf: new Date(lastDay).toISOString().slice(0, 10),
    definition: { windowDays: WINDOW, target: TARGET },
    split: new Date(SPLIT).toISOString().slice(0, 10),
    trainRate,
    testRate: rateOf(test),
    tiers: TIERS.map((t, i) => ({ ...t, train: trainStats[i], test: testStats[i] })),
    /** 펌핑 고점 30일 뒤 종가 변화의 중앙값 (화면 문구용) */
    after30Median: median(
      (events as { after30: number | null }[]).flatMap((e) => (e.after30 === null ? [] : [e.after30])),
    ),
    ...model,
    /** 심볼별 역대 고가 (asOf 까지) */
    ath,
    /** 심볼별 유통량 (바이낸스 제공, 없는 코인도 있음) */
    supply,
    /** 심볼별 최근 펌핑 고점 (asOf 까지) */
    pastPumps,
  };
  writeFileSync("src/data/model.json", JSON.stringify(modelFile));
  console.log(`\n점수 모델 (${modelFile.asOf} 기준, train < ${modelFile.split} ≤ test)`);
  console.log(`  평균: train ${(trainRate * 100).toFixed(2)}%, test ${(modelFile.testRate * 100).toFixed(2)}%`);
  for (const t of modelFile.tiers) {
    console.log(
      `  ${t.name.padEnd(8)} train ${((t.train.rate ?? 0) * 100).toFixed(2)}% (n=${t.train.n})  test ${((t.test.rate ?? 0) * 100).toFixed(2)}% (n=${t.test.n}, 펌핑일 ${t.test.pumpDays})`,
    );
  }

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
