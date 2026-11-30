"use client";

import { useMemo, useState } from "react";
import type data from "@/data/pumps.json";

type Event = (typeof data)["events"][number];

const SHOW = 150;
const SPOT_LABEL: Record<string, string> = {
  none: "선물만",
  other: "바이비트·OKX",
  binance: "바이낸스",
};

function usd(n: number | null) {
  if (n === null) return "–";
  const [v, unit] =
    n >= 1e9 ? [n / 1e9, "B"] : n >= 1e6 ? [n / 1e6, "M"] : [n / 1e3, "K"];
  return `$${v.toFixed(v >= 100 ? 0 : 1)}${unit}`;
}

function Change({ v }: { v: number | null }) {
  if (v === null) return <span className="text-line">–</span>;
  return (
    <span className={v < 0 ? "text-spot" : "text-kr"}>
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
        <polyline points={seg(e.peakIdx, logs.length - 1)} fill="none" strokeWidth="1.5" className="stroke-spot" />
      )}
    </svg>
  );
}

export function EventTable({ events }: { events: Event[] }) {
  const [query, setQuery] = useState("");
  const matched = useMemo(() => {
    const q = query.trim().toUpperCase();
    return q ? events.filter((e) => e.base.includes(q)) : events;
  }, [events, query]);
  const shown = matched.slice(0, SHOW);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="코인 검색 (예: MYX)"
          aria-label="코인 검색"
          className="w-48 rounded border border-line bg-panel px-3 py-1.5 text-sm placeholder:text-dim"
        />
        <span className="text-sm tabular-nums text-dim">
          {matched.length.toLocaleString()}건 중 최근 {shown.length}건
        </span>
      </div>
      <div className="max-h-[75vh] overflow-auto rounded border border-line">
        <table className="w-full border-collapse text-sm whitespace-nowrap tabular-nums">
          <thead className="sticky top-0 z-10 bg-panel text-dim">
            <tr>
              <th className="sticky left-0 z-20 bg-panel px-3 py-2.5 text-left font-medium">코인</th>
              <th className="px-3 py-2.5 text-left font-medium">시작일</th>
              <th className="px-3 py-2.5 text-left font-medium">가격 흐름</th>
              <th className="px-3 py-2.5 text-right font-medium">상승</th>
              <th className="px-3 py-2.5 text-right font-medium">고점까지</th>
              <th className="px-3 py-2.5 text-right font-medium">7일 뒤</th>
              <th className="px-3 py-2.5 text-right font-medium">30일 뒤</th>
              <th className="border-l border-line px-3 py-2.5 text-left font-medium">해외 현물</th>
              <th className="px-3 py-2.5 text-left font-medium">국내 원화</th>
              <th className="px-3 py-2.5 text-right font-medium">상장 후</th>
              <th className="px-3 py-2.5 text-right font-medium">직전 거래대금</th>
              <th className="px-3 py-2.5 text-right font-medium">직전 7일</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((e) => (
              <tr key={`${e.symbol}-${e.start}`} className="group border-t border-line/60">
                <td className="sticky left-0 bg-night px-3 py-1.5 font-semibold group-hover:bg-panel">
                  {e.base}
                </td>
                <td className="px-3 py-1.5 text-dim group-hover:bg-panel">{e.start}</td>
                <td className="px-3 py-1 group-hover:bg-panel">
                  <Spark e={e} />
                </td>
                <td className="px-3 py-1.5 text-right font-semibold text-perp group-hover:bg-panel">
                  {e.gain.toFixed(1)}배
                </td>
                <td className="px-3 py-1.5 text-right group-hover:bg-panel">{e.days}일</td>
                <td className="px-3 py-1.5 text-right group-hover:bg-panel">
                  <Change v={e.after7} />
                </td>
                <td className="px-3 py-1.5 text-right group-hover:bg-panel">
                  <Change v={e.after30} />
                </td>
                <td
                  className={`border-l border-line px-3 py-1.5 group-hover:bg-panel ${e.features.spot === "none" ? "text-perp" : "text-dim"}`}
                >
                  {SPOT_LABEL[e.features.spot]}
                </td>
                <td className="px-3 py-1.5 group-hover:bg-panel">
                  {e.features.kr ? (
                    <span className="rounded-sm bg-kr px-1.5 text-xs font-semibold text-night">원화</span>
                  ) : (
                    <span className="text-dim">미상장</span>
                  )}
                </td>
                <td className="px-3 py-1.5 text-right group-hover:bg-panel">{e.features.age}일</td>
                <td className="px-3 py-1.5 text-right group-hover:bg-panel">
                  {usd(e.features.dollarVol)}
                </td>
                <td className="px-3 py-1.5 text-right group-hover:bg-panel">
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
