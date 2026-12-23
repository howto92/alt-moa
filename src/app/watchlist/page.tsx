import model from "@/data/model.json";
import { getListings, getMetrics, getWatchlist } from "@/lib/cached";
import { bybitUrl } from "@/lib/listings";
import { SPOT_NAME } from "@/lib/pump-features";
import { toRow } from "@/lib/rows";
import { RefreshButton } from "./refresh-button";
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
  const bybitPerp = new Set(listings.coins.filter((c) => c.bybit.perp).map((c) => c.base));
  const okxPerp = new Set(listings.coins.filter((c) => c.okx.perp).map((c) => c.base));
  const bybitSymbol = new Map(listings.coins.map((c) => [c.base, c.bybitSymbol]));
  const coins = watch.coins.map((c) => {
    const row = rowOf.get(c.base);
    const symbol = bybitSymbol.get(c.base);
    return {
      ...c,
      bybitUrl: symbol ? bybitUrl(symbol) : null,
      // 바이비트 목록을 못 받았으면(하나도 없으면) 전부 있는 것으로 본다
      bybit: bybitPerp.size === 0 || bybitPerp.has(c.base),
      okx: okxPerp.has(c.base),
      funding: row?.funding ?? null,
      upbit: row?.upbit ?? [],
      bithumb: row?.bithumb ?? [],
    };
  });

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-[1360px] flex-col gap-8 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h1 className="text-3xl font-semibold tracking-tight">지금, 펌핑 직전과 닮은 코인</h1>
          <p className="flex items-center gap-3 text-sm text-dim">
            {time(watch.fetchedAt)} 기준, 5분마다 갱신
            <RefreshButton />
          </p>
        </div>
        <div className="grid max-w-5xl gap-x-10 gap-y-3 text-[15px] leading-relaxed md:grid-cols-2">
          <p>
            바이낸스 코인 선물 {coins.length}개를 과거 펌핑 직전의 공통점으로 채점했습니다. 값 옆의{" "}
            <span className="text-xs font-medium text-perp">×3.4</span> 는 그 조건이던 날의 펌핑 확률이
            평균의 몇 배였는지입니다. 등급별 확률은 점수를 만든 뒤({model.split} 이후)의 실제
            결과이고, 같은 기간 전체 평균은 {pct(model.testRate, 2)}입니다.
          </p>
          <p className="text-dim">
            가장 높은 등급도 {pct(1 - (model.tiers[0].test.rate ?? 0), 0)}는 펌핑이 오지 않았고, 온
            경우에도 고점 30일 뒤 중앙값은 {pct(model.after30Median, 0)}였습니다. 매수 신호가 아니라 살펴볼 후보를 좁히는 목록입니다. 장중에는 마감 전인
            오늘 봉으로 계산하므로 등급이 바뀔 수 있습니다.
          </p>
        </div>
      </header>

      {watch.error !== null && (
        <p className="border-l-2 border-up bg-up/5 px-3 py-2 text-sm">
          바이낸스에서 가격을 가져오지 못했습니다 ({watch.error}). 몇 분 뒤 새로고침해 주세요.
        </p>
      )}
      {watch.spotErrors.length > 0 && (
        <p className="text-sm text-dim">
          {watch.spotErrors.map((ex) => SPOT_NAME[ex]).join(", ")} 현물 거래대금을 가져오지 못해,
          이번 갱신에서는 현물 집중도가 실제보다 높게 나올 수 있습니다.
        </p>
      )}
      {watch.alphaError && (
        <p className="text-sm text-dim">
          바이낸스 알파 목록을 가져오지 못해, 이번 갱신에서는 모든 코인을 알파 아님으로 채점했습니다.
        </p>
      )}
      {watch.skipped > 0 && (
        <p className="text-sm text-dim">
          {watch.skipped}개 코인은 일봉을 받지 못해 이번 갱신에서 빠졌습니다.
        </p>
      )}

      <WatchTable
        coins={coins}
        tiers={model.tiers.map((t) => ({ name: t.name, ...t.test }))}
        goal={model.definition}
      />
    </main>
  );
}