import model from "@/data/model.json";
import { getListings, getMetrics, getWatchlist } from "@/lib/cached";
import { toRow } from "@/lib/rows";
import { WatchTable } from "./watch-table";

const pct = (v: number | null, digits = 1) =>
  v === null ? "–" : `${(v * 100).toFixed(digits)}%`;

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
  });

export default async function WatchlistPage() {
  const [listings, metrics, watch] = await Promise.all([
    getListings(),
    getMetrics(),
    getWatchlist(),
  ]);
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
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            지금, 과거 펌핑 직전과 닮은 코인
          </h1>
          <p className="text-sm text-dim">{time(watch.fetchedAt)} 기준, 5분마다 갱신</p>
        </div>
        <p className="max-w-[70ch] text-sm leading-relaxed text-dim">
          바이낸스 코인 선물 {coins.length}개를 현재가로 채점했습니다. 점수는 {model.split} 이전
          데이터로 만들었고, 아래 확률은 그 이후 기간에 같은 등급이었던 날들이 실제로{" "}
          {model.definition.windowDays}일 안에 {model.definition.target}배가 된 비율입니다. 같은 기간
          전체 평균은 {pct(model.testRate, 2)}입니다.
        </p>
      </header>

      {watch.error !== null && (
        <p className="rounded border border-kr/50 bg-kr/10 px-3 py-2 text-sm">
          바이낸스에서 가격을 가져오지 못했습니다 ({watch.error}). 몇 분 뒤 새로고침해 주세요.
        </p>
      )}
      {watch.skipped > 0 && (
        <p className="text-sm text-dim">
          {watch.skipped}개 코인은 일봉을 받지 못해 이번 갱신에서 빠졌습니다.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded border border-line bg-line lg:grid-cols-4">
        {model.tiers.map((t, i) => (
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
        확률은 일봉 마감 시점 기준으로 검증한 값이고, 장중 점수는 아직 마감되지 않은 오늘 봉으로
        계산하므로 마감 전까지 등급이 바뀔 수 있습니다.
      </p>

      <WatchTable coins={coins} tiers={model.tiers.map((t) => t.name)} />
    </main>
  );
}
