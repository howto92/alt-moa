"use client";

import { CoinName } from "../coin-name";
import { useMemo, useState } from "react";
import type data from "@/data/pumps.json";
import { SPOT_NAME } from "@/lib/pump-features";
import { SortTh, sortRows, type Sort } from "../sort-head";

type Event = (typeof data)["events"][number];

const SHOW = 150;

const SORTS = {
  base: (e: Event) => e.base,
  start: (e: Event) => e.start,
  gain: (e: Event) => e.gain,
  days: (e: Event) => e.days,
  after7: (e: Event) => e.after7,
  after30: (e: Event) => e.after30,
  spot: (e: Event) => e.features.spotTop?.share ?? null,
  age: (e: Event) => e.features.age,
  dollarVol: (e: Event) => e.features.dollarVol,
  ret7: (e: Event) => e.features.ret7,
};
type SortKey = keyof typeof SORTS;

function usd(n: number | null) {
  if (n === null) return "–";
  const [v, unit] =
    n >= 1e9 ? [n / 1e9, "B"] : n >= 1e6 ? [n / 1e6, "M"] : [n / 1e3, "K"];
  return `$${v.toFixed(v >= 100 ? 0 : 1)}${unit}`;
}

function Change({ v }: { v: number | null }) {
  if (v === null) return <span className="text-line">–</span>;
  return (
    <span className={v < 0 ? "text-down" : "text-up"}>
      {v > 0 ? "+" : ""}
      {Math.round(v * 100)}%
    </span>
  );
}

/** 시작 30일 전 ~ 고점 14일 후 종가 (로그 축). 회색 = 직전, 호박 = 상승, 하늘 = 이후 */
function Spark({ e }: { e: Event }) {
  const W = 140;
  const H = 28;
  const logs = e.spark.map((v) => Math.log(v));
  const lo = Math.min(...logs);
  const span = Math.max(...logs) - lo || 1;
  const pt = (i: number) =>
    `${((i / (logs.length - 1)) * W).toFixed(1)},${(H - 2 - ((logs[i] - lo) / span) * (H - 4)).toFixed(1)}`;
  const seg = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, k) => pt(from + k)).join(" ");
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="가격 흐름">
      <polyline points={seg(0, e.startIdx)} fill="none" strokeWidth="1.5" className="stroke-dim" />
      <polyline points={seg(e.startIdx, e.peakIdx)} fill="none" strokeWidth="1.5" className="stroke-perp" />
      {e.peakIdx < logs.length - 1 && (
        <polyline points={seg(e.peakIdx, logs.length - 1)} fill="none" strokeWidth="1.5" className="stroke-down" />
      )}
    </svg>
  );
}

export function EventTable({ events }: { events: Event[] }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort<SortKey>>({ key: "start", desc: true });
  const matched = useMemo(() => {
    const q = query.trim().toUpperCase();
    return sortRows(
      q ? events.filter((e) => e.base.includes(q)) : events,
      SORTS[sort.key],
      sort.desc,
    );
  }, [events, query, sort]);
  const th = { sort, onSort: setSort };
  const shown = matched.slice(0, SHOW);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="코인 검색 (예: MYX)"
          aria-label="코인 검색"
          className="w-48 rounded-md bg-wash px-3 py-1.5 text-sm placeholder:text-dim"
        />
        <span className="text-sm tabular-nums text-dim">
          {matched.length.toLocaleString()}건 중 {shown.length}건
        </span>
      </div>
      <div className="max-h-[80vh] overflow-auto border-y border-line">
        <table className="w-full border-collapse text-sm whitespace-nowrap tabular-nums">
          <thead className="sticky top-0 z-10 bg-paper text-dim shadow-[0_1px_0_var(--color-line)]">
            <tr>
              <SortTh k="base" {...th} ascFirst align="left" className="sticky left-0 z-20 bg-paper px-3">
                코인
              </SortTh>
              <SortTh k="start" {...th} align="left" className="px-3">
                시작일
              </SortTh>
              <th className="px-3 py-2.5 text-left font-medium">가격 흐름</th>
              <SortTh k="gain" {...th} className="px-3">
                상승
              </SortTh>
              <SortTh k="days" {...th} className="px-3">
                고점까지
              </SortTh>
              <SortTh k="after7" {...th} className="px-3">
                7일 뒤
              </SortTh>
              <SortTh k="after30" {...th} className="px-3">
                30일 뒤
              </SortTh>
              <SortTh k="spot" {...th} align="left" className="border-l border-line px-3">
                현물 1위 거래소
              </SortTh>
              <th className="px-3 py-2.5 text-left font-medium">국내 원화</th>
              <SortTh k="age" {...th} className="px-3">
                상장 후
              </SortTh>
              <SortTh k="dollarVol" {...th} className="px-3">
                직전 거래대금
              </SortTh>
              <SortTh k="ret7" {...th} className="px-3">
                직전 7일
              </SortTh>
            </tr>
          </thead>
          <tbody>
            {shown.map((e) => (
              <tr key={`${e.symbol}-${e.start}`} className="group border-t border-line">
                <td className="sticky left-0 bg-paper px-3 py-1.5 font-semibold group-hover:bg-wash">
                  <CoinName base={e.base} />
                </td>
                <td className="px-3 py-1.5 text-dim group-hover:bg-wash">{e.start}</td>
                <td className="px-3 py-1 group-hover:bg-wash">
                  <Spark e={e} />
                </td>
                <td className="px-3 py-1.5 text-right font-semibold text-perp group-hover:bg-wash">
                  {e.gain.toFixed(1)}배
                </td>
                <td className="px-3 py-1.5 text-right group-hover:bg-wash">{e.days}일</td>
                <td className="px-3 py-1.5 text-right group-hover:bg-wash">
                  <Change v={e.after7} />
                </td>
                <td className="px-3 py-1.5 text-right group-hover:bg-wash">
                  <Change v={e.after30} />
                </td>
                <td
                  className={`border-l border-line px-3 py-1.5 group-hover:bg-wash ${e.features.spotVenue === "single" ? "text-perp" : "text-dim"}`}
                >
                  {e.features.spotTop
                    ? `${SPOT_NAME[e.features.spotTop.exchange]} ${Math.round(e.features.spotTop.share * 100)}%`
                    : "현물 없음"}
                </td>
                <td className="px-3 py-1.5 group-hover:bg-wash">
                  {e.features.kr ? (
                    "원화"
                  ) : (
                    <span className="text-dim">미상장</span>
                  )}
                </td>
                <td className="px-3 py-1.5 text-right group-hover:bg-wash">{e.features.age}일</td>
                <td className="px-3 py-1.5 text-right group-hover:bg-wash">
                  {usd(e.features.dollarVol)}
                </td>
                <td className="px-3 py-1.5 text-right group-hover:bg-wash">
                  <Change v={e.features.ret7} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className="px-3 py-8 text-center text-sm text-dim">
            그 코인은 이 기간에 펌핑 기록이 없습니다.
          </p>
        )}
      </div>
    </div>
  );
}
