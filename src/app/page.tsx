import { getListings, getMetrics } from "@/lib/cached";
import { toRow } from "@/lib/rows";
import { Capsule, ListingTable } from "./listing-table";

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
  });

export default async function Home() {
  const [listings, metrics] = await Promise.all([getListings(), getMetrics()]);
  const rows = listings.coins.map((c) => toRow(c, metrics.byBase[c.base]));
  const failed = [
    ...Object.entries(listings.errors).map(([n, m]) => `${n} 상장 목록 (${m})`),
    ...Object.entries(metrics.errors).map(([n, m]) => `${n} 지표 (${m})`),
  ];

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-[1360px] flex-col gap-6 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h1 className="text-3xl font-semibold tracking-tight">
            해외 선물엔 있고, 국내엔 없는 코인
          </h1>
          <p className="text-sm text-dim">
            상장 {time(listings.fetchedAt)}, 지표 {time(metrics.fetchedAt)} 기준
          </p>
        </div>

        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-dim">
          <li className="flex items-center gap-2">
            <Capsule spot perp /> 현물과 선물 모두 상장
          </li>
          <li className="flex items-center gap-2">
            <Capsule spot perp={false} /> 현물만
          </li>
          <li className="flex items-center gap-2">
            <Capsule spot={false} perp /> 선물만
          </li>
          <li className="flex items-center gap-2">
            <span className="text-ink">원화</span> 국내 원화 마켓 상장
          </li>
        </ul>
      </header>

      {failed.length > 0 && (
        <p className="border-l-2 border-up bg-up/5 px-3 py-2 text-sm">
          일부 데이터를 가져오지 못해 빈 값으로 표시했습니다: {failed.join(", ")}
        </p>
      )}

      <ListingTable rows={rows} />
    </main>
  );
}
