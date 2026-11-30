"use client";

import { useMemo, useState } from "react";
import type { Row } from "@/lib/rows";
import { Funding, KrChip } from "../listing-table";

type Coin = {
  symbol: string;
  base: string;
  score: number;
  tier: number;
  parts: { label: string; bucket: string; lift: number }[];
  mcap: number | null;
  oiToMcap: number | null;
  oiChg7: number | null;
  ret7: number | null;
  funding: Row["funding"];
  upbit: string[];
  bithumb: string[];
};

/** 직전 7일에 이미 이만큼 올랐으면 "이미 오른 코인"으로 본다 */
const ALREADY_UP = 0.5;

/** 칩에서 구간 이름 앞에 붙여 어떤 지표인지 알려주는 말 */
const CHIP_PREFIX: Record<string, string> = {
  "국내 원화 상장": "국내 ",
  "선물 상장 후 경과": "상장 ",
  "직전 14일 가격 범위": "14일 변동폭 ",
  "당일 거래대금 급증": "거래대금 평소의 ",
  "직전 7일 수익률": "7일 수익률 ",
  "역대 고점 대비 위치": "고점 대비 ",
};

const TIER_STYLE = [
  "bg-perp text-night font-semibold",
  "border border-perp text-perp",
  "border border-line text-ink",
  "text-dim",
];

function usd(n: number | null) {
  if (n === null) return <span className="text-line">–</span>;
  const [v, unit] =
    n >= 1e9 ? [n / 1e9, "B"] : n >= 1e6 ? [n / 1e6, "M"] : [n / 1e3, "K"];
  return `$${v.toFixed(v >= 100 ? 0 : 1)}${unit}`;
}

function Pct({ v, signed }: { v: number | null; signed?: boolean }) {
  if (v === null) return <span className="text-line">–</span>;
  const tone = !signed ? "" : v > 0 ? "text-kr" : v < 0 ? "text-spot" : "";
  return (
    <span className={tone}>
      {signed && v > 0 ? "+" : ""}
      {Math.round(v * 100)}%
    </span>
  );
}

export function WatchTable({ coins, tiers }: { coins: Coin[]; tiers: string[] }) {
  const [query, setQuery] = useState("");
  const [hideUp, setHideUp] = useState(true);
  const [onlyTiered, setOnlyTiered] = useState(true);

  const shown = useMemo(() => {
    const q = query.trim().toUpperCase();
    return coins.filter(
      (c) =>
        (!q || c.base.toUpperCase().includes(q)) &&
        (!hideUp || (c.ret7 ?? 0) < ALREADY_UP) &&
        (!onlyTiered || c.tier < tiers.length - 1),
    );
  }, [coins, query, hideUp, onlyTiered, tiers.length]);

  const toggles: [string, boolean, (v: boolean) => void][] = [
    ["이미 오른 코인 숨기기 (7일 +50% 이상)", hideUp, setHideUp],
    ["닮은 코인만", onlyTiered, setOnlyTiered],
  ];

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="코인 검색"
          aria-label="코인 검색"
          className="w-40 rounded border border-line bg-panel px-3 py-1.5 text-sm placeholder:text-dim"
        />
        {toggles.map(([label, on, set]) => (
          <button
            key={label}
            onClick={() => set(!on)}
            aria-pressed={on}
            className={`rounded border px-3 py-1.5 text-sm ${
              on
                ? "border-perp bg-perp text-night font-medium"
                : "border-line text-dim hover:text-ink"
            }`}
          >
            {label}
          </button>
        ))}
        <span className="text-sm tabular-nums text-dim sm:ml-auto">
          {shown.length}개 표시 (전체 {coins.length}개)
        </span>
      </div>

      <div className="max-h-[75vh] overflow-auto rounded border border-line">
        <table className="w-full border-collapse text-sm whitespace-nowrap tabular-nums">
          <thead className="sticky top-0 z-10 bg-panel text-dim">
            <tr>
              <th className="sticky left-0 z-20 bg-panel px-3 py-2.5 text-left font-medium">코인</th>
              <th className="px-3 py-2.5 text-left font-medium">등급</th>
              <th className="px-3 py-2.5 text-left font-medium">닮은 점 (평균 대비 배수)</th>
              <th className="px-3 py-2.5 text-right font-medium">직전 7일</th>
              <th className="px-3 py-2.5 text-right font-medium">시총</th>
              <th className="px-3 py-2.5 text-right font-medium">OI÷시총</th>
              <th className="px-3 py-2.5 text-right font-medium">OI 7일 변화</th>
              <th className="px-3 py-2.5 text-right font-medium">펀딩비 (8시간)</th>
              <th className="border-l border-line px-2 py-2.5 font-medium">업비트</th>
              <th className="px-2 py-2.5 font-medium">빗썸</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((c) => (
              <tr key={c.symbol} className="group border-t border-line/60">
                <td className="sticky left-0 bg-night px-3 py-1.5 font-semibold group-hover:bg-panel">
                  {c.base}
                </td>
                <td className="px-3 py-1.5 group-hover:bg-panel">
                  <span className={`rounded-sm px-1.5 py-0.5 text-xs ${TIER_STYLE[c.tier]}`}>
                    {tiers[c.tier]}
                  </span>
                </td>
                <td
                  className="px-3 py-1.5 group-hover:bg-panel"
                  title={c.parts
                    .map((p) => `${p.label}: ${p.bucket} (${p.lift.toFixed(1)}배)`)
                    .join("\n")}
                >
                  <span className="flex max-w-xl flex-wrap gap-1.5">
                    {c.parts
                      .filter((p) => p.lift >= 1.3)
                      .sort((a, b) => b.lift - a.lift)
                      .map((p) => (
                        <span
                          key={p.label}
                          className="rounded-sm border border-line px-1.5 text-xs text-dim"
                        >
                          {CHIP_PREFIX[p.label] ?? ""}
                          {p.bucket.replace(/ \(.*\)$/, "")}
                          <span className="ml-1 text-perp">{p.lift.toFixed(1)}배</span>
                        </span>
                      ))}
                  </span>
                </td>
                <td className="px-3 py-1.5 text-right group-hover:bg-panel">
                  <Pct v={c.ret7} signed />
                </td>
                <td className="px-3 py-1.5 text-right group-hover:bg-panel">{usd(c.mcap)}</td>
                <td className="px-3 py-1.5 text-right group-hover:bg-panel">
                  <Pct v={c.oiToMcap} />
                </td>
                <td className="px-3 py-1.5 text-right group-hover:bg-panel">
                  <Pct v={c.oiChg7} signed />
                </td>
                <td className="px-3 py-1.5 text-right group-hover:bg-panel">
                  <Funding funding={c.funding} />
                </td>
                <td className="border-l border-line px-2 py-1.5 text-center group-hover:bg-panel">
                  <KrChip quotes={c.upbit} />
                </td>
                <td className="px-2 py-1.5 text-center group-hover:bg-panel">
                  <KrChip quotes={c.bithumb} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className="px-3 py-8 text-center text-sm text-dim">
            조건에 맞는 코인이 없습니다. 위 버튼을 꺼서 범위를 넓혀 보세요.
          </p>
        )}
      </div>
    </section>
  );
}
