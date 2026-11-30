import watch from "@/data/watchlist.json";
import { getListings, getMetrics } from "@/lib/cached";
import { toRow } from "@/lib/rows";
import { WatchTable } from "./watch-table";

const pct = (v: number | null, digits = 1) =>
  v === null ? "–" : `${(v * 100).toFixed(digits)}%`;

export default async function WatchlistPage() {
  const [listings, metrics] = await Promise.all([getListings(), getMetrics()]);
  const rowOf = new Map(
    listings.coins.map((c) => [c.base, toRow(c, metrics.byBase[c.base])]),
  );
  const coins = watch.coins.map((c) => {
    const row = rowOf.get(c.base);
    return {
      ...c,
      funding: row?.funding ?? null,
      upbit: row?.upbit ?? [],
      bithumb: row?.bithumb ?? [],
    };
  });

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-[1280px] flex-col gap-8 px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          지금, 과거 펌핑 직전과 닮은 코인
        </h1>
        <p className="max-w-[70ch] text-sm leading-relaxed text-dim">
          {watch.asOf} 종가 기준으로 바이낸스 코인 선물 {coins.length}개를 채점했습니다. 점수는{" "}
          {watch.split} 이전 데이터로 만들었고, 아래 확률은 그 이후 기간에 같은 등급이었던 날들이
          실제로 {watch.definition.windowDays}일 안에 {watch.definition.target}배가 된 비율입니다.
          같은 기간 전체 평균은 {pct(watch.testRate, 2)}입니다.
        </p>
      </header>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded border border-line bg-line lg:grid-cols-4">
        {watch.tiers.map((t, i) => (
          <div key={t.name} className="flex flex-col gap-1 bg-night px-4 py-3">
            <dt className={`text-sm ${i === 0 ? "font-semibold text-perp" : "text-dim"}`}>
              {t.name}
              <span className="ml-2 font-normal text-dim">{t.share}</span>
            </dt>
            <dd className="text-2xl font-semibold tabular-nums">{pct(t.test.rate)}</dd>
            <dd className="text-xs text-dim tabular-nums">
              {t.test.n.toLocaleString()}일 중 {t.test.pumpDays}일, 현재{" "}
              {coins.filter((c) => c.tier === i).length}개
            </dd>
          </div>
        ))}
      </dl>

      <p className="max-w-[70ch] rounded border border-line px-4 py-3 text-sm leading-relaxed text-dim">
        가장 높은 등급도 열에 아홉은 펌핑이 오지 않았습니다. 펌핑이 온 경우에도 고점 30일 뒤
        중앙값은 -47%였습니다. 이 목록은 매수 신호가 아니라 살펴볼 후보를 좁히는 용도입니다.
      </p>

      <WatchTable coins={coins} tiers={watch.tiers.map((t) => t.name)} />
    </main>
  );
}
