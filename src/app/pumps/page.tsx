import data from "@/data/pumps.json";
import { EventTable } from "./event-table";

const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

export default function PumpsPage() {
  const after7 = data.events.flatMap((e) => (e.after7 === null ? [] : [e.after7]));
  const after30 = data.events.flatMap((e) => (e.after30 === null ? [] : [e.after30]));
  const halved30 = after30.filter((v) => v <= -0.5).length / after30.length;

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-[1280px] flex-col gap-10 px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          펌핑 직전엔 무엇이 달랐나
        </h1>
        <p className="max-w-[70ch] text-sm leading-relaxed text-dim">
          바이낸스 코인 선물 {data.universe}개의 일봉({data.from} ~ {data.to})에서{" "}
          <strong className="font-medium text-ink">
            {data.definition.windowDays}일 안에 종가가 {data.definition.target}배 이상
          </strong>{" "}
          오른 경우를 펌핑으로 봤습니다. 전체 {data.samples.toLocaleString()}일 가운데 그런 날은{" "}
          {pct(data.baseRate, 2)}, 서로 다른 펌핑은 {data.events.length}건입니다.
        </p>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">오른 뒤에는 대부분 되돌렸습니다</h2>
        <dl className="grid max-w-3xl grid-cols-1 gap-px overflow-hidden rounded border border-line bg-line sm:grid-cols-3">
          {[
            ["고점 7일 뒤 (중앙값)", median(after7)],
            ["고점 30일 뒤 (중앙값)", median(after30)],
          ].map(([label, v]) => (
            <div key={label as string} className="bg-night px-4 py-3">
              <dt className="text-sm text-dim">{label}</dt>
              <dd className="text-xl font-semibold tabular-nums text-spot">
                {v === null ? "–" : pct(v as number, 0)}
              </dd>
            </div>
          ))}
          <div className="bg-night px-4 py-3">
            <dt className="text-sm text-dim">30일 뒤 고점 대비 반토막 이하</dt>
            <dd className="text-xl font-semibold tabular-nums text-spot">
              {pct(halved30, 0)}
            </dd>
          </div>
        </dl>
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">지표별 펌핑 확률</h2>
          <p className="max-w-[70ch] text-sm leading-relaxed text-dim">
            어느 날 그 조건이었을 때, 이후 {data.definition.windowDays}일 안에 펌핑이 온 비율입니다.
            배수는 같은 지표 표본의 평균 확률 대비입니다. 상장 여부는 과거가 아닌 현재 상태라서,
            펌핑 뒤에 상장된 코인도 상장으로 잡힙니다.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {data.lifts.map((l) => {
            const max = Math.max(...l.buckets.map((b) => b.rate));
            return (
              <article key={l.key} className="min-w-0 rounded border border-line p-4">
                <h3 className="font-semibold">{l.label}</h3>
                <p className="mb-3 text-xs text-dim">
                  {l.help}. 표본 {l.samples.toLocaleString()}일, 평균 {pct(l.baseRate, 2)}
                </p>
                <ul className="flex flex-col gap-2">
                  {l.buckets.map((b) => {
                    // 강조는 배수가 높고 펌핑 건수도 충분한 구간만
                    const strong = (b.lift ?? 0) >= 1.5 && b.events >= 5;
                    return (
                      <li key={b.name} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[11rem_1fr_auto]">
                        <span className="truncate" title={b.name}>
                          {b.name}
                        </span>
                        <span className="relative order-last col-span-2 h-2 rounded-sm bg-panel sm:order-none sm:col-span-1">
                          <span
                            className={`absolute inset-y-0 left-0 rounded-sm ${strong ? "bg-perp" : "bg-dim/50"}`}
                            style={{ width: `${max ? (b.rate / max) * 100 : 0}%` }}
                          />
                          {/* 평균 확률 위치 */}
                          <span
                            className="absolute -inset-y-1 w-px bg-ink/70"
                            style={{ left: `${max ? (l.baseRate / max) * 100 : 0}%` }}
                          />
                        </span>
                        <span className="text-right tabular-nums sm:w-44">
                          <span className={strong ? "font-semibold text-perp" : ""}>
                            {pct(b.rate, 2)}
                          </span>
                          <span className="ml-2 text-dim">
                            {b.lift?.toFixed(1)}배, 펌핑 {b.events}건
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {l.buckets.some((b) => b.events < 5) && (
                  <p className="mt-3 text-xs text-dim">
                    펌핑 5건 미만인 구간은 우연일 수 있습니다.
                  </p>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">펌핑 사례</h2>
        <EventTable events={data.events} />
      </section>
    </main>
  );
}
