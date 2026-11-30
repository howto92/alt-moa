import data from "@/data/pumps.json";
import { SCORE_KEYS } from "@/lib/pump-features";
import { EventTable } from "./event-table";

const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

type Lift = (typeof data)["lifts"][number];

function LiftChart({ l }: { l: Lift }) {
  const max = Math.max(...l.buckets.map((b) => b.rate));
  return (
    <article className="min-w-0 border-t border-line pt-4">
      <h3 className="font-semibold">{l.label}</h3>
      <p className="mb-4 text-sm text-dim">
        {l.help}. 표본 {l.samples.toLocaleString()}일, 평균 {pct(l.baseRate, 2)}
      </p>
      <ul className="flex flex-col gap-2.5">
        {l.buckets.map((b) => {
          // 강조는 배수가 높고 펌핑 건수도 충분한 구간만
          const strong = (b.lift ?? 0) >= 1.5 && b.events >= 5;
          return (
            <li
              key={b.name}
              className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[11rem_1fr_auto]"
            >
              <span className={`truncate ${strong ? "font-medium" : ""}`} title={b.name}>
                {b.name}
              </span>
              <span className="relative order-last col-span-2 h-2.5 bg-wash sm:order-none sm:col-span-1">
                <span
                  className={`absolute inset-y-0 left-0 ${strong ? "bg-perp" : "bg-dim/40"}`}
                  style={{ width: `${max ? (b.rate / max) * 100 : 0}%` }}
                />
                {/* 평균 확률 위치 */}
                <span
                  className="absolute -inset-y-1 w-px bg-ink"
                  style={{ left: `${max ? (l.baseRate / max) * 100 : 0}%` }}
                />
              </span>
              <span className="text-right tabular-nums sm:w-44">
                <span className={strong ? "font-semibold text-perp" : ""}>{pct(b.rate, 2)}</span>
                <span className="ml-2 text-dim">
                  {b.lift?.toFixed(1)}배, 펌핑 {b.events}건
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      {l.buckets.some((b) => b.events < 5) && (
        <p className="mt-3 text-xs text-dim">펌핑 5건 미만인 구간은 우연일 수 있습니다.</p>
      )}
    </article>
  );
}

export default function PumpsPage() {
  const after7 = data.events.flatMap((e) => (e.after7 === null ? [] : [e.after7]));
  const after30 = data.events.flatMap((e) => (e.after30 === null ? [] : [e.after30]));
  const halved30 = after30.filter((v) => v <= -0.5).length / after30.length;
  const scored = data.lifts.filter((l) => (SCORE_KEYS as string[]).includes(l.key));
  const others = data.lifts.filter((l) => !(SCORE_KEYS as string[]).includes(l.key));
  const m7 = median(after7);
  const m30 = median(after30);

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-[1360px] flex-col gap-14 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">펌핑 직전엔 무엇이 달랐나</h1>
        <p className="max-w-[68ch] text-[15px] leading-relaxed">
          바이낸스 코인 선물 {data.universe}개의 일봉({data.from} ~ {data.to})에서{" "}
          {data.definition.windowDays}일 안에 종가가 {data.definition.target}배 이상 오른 경우를
          펌핑으로 봤습니다. 전체 {data.samples.toLocaleString()}일 가운데 그런 날은{" "}
          {pct(data.baseRate, 2)}, 서로 다른 펌핑은 {data.events.length}건입니다.
        </p>
      </header>

      <section className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold">오른 뒤에는 대부분 되돌렸습니다</h2>
        <dl className="flex flex-wrap gap-x-14 gap-y-4">
          {[
            ["고점 7일 뒤 (중앙값)", m7 === null ? "–" : pct(m7, 0)],
            ["고점 30일 뒤 (중앙값)", m30 === null ? "–" : pct(m30, 0)],
            ["30일 뒤 고점 대비 반토막 이하였던 비율", pct(halved30, 0)],
          ].map(([label, v]) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-sm text-dim">{label}</dt>
              <dd className="text-3xl font-semibold tabular-nums text-down">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold">점수에 쓰는 지표</h2>
          <p className="max-w-[68ch] text-[15px] leading-relaxed text-dim">
            어느 날 그 조건이었을 때, 이후 {data.definition.windowDays}일 안에 펌핑이 온 비율입니다.
            세로선은 평균이고, 배수는 평균 대비입니다. 국내 상장 여부는 과거가 아닌 현재 상태라서
            펌핑 뒤에 상장된 코인도 상장으로 잡힙니다.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-x-14 gap-y-10 lg:grid-cols-2">
          {scored.map((l) => (
            <LiftChart key={l.key} l={l} />
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold">참고만 하는 지표</h2>
          <p className="max-w-[68ch] text-[15px] leading-relaxed text-dim">
            표본이 적거나(미결제약정은 최근 30일치만 있음) 다른 지표와 겹쳐서 점수에는 넣지
            않았습니다.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-x-14 gap-y-10 lg:grid-cols-2">
          {others.map((l) => (
            <LiftChart key={l.key} l={l} />
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold">펌핑 사례</h2>
        <EventTable events={data.events} />
      </section>
    </main>
  );
}