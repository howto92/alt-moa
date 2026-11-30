"use client";

import { useMemo, useState } from "react";
import { GLOBALS, type Row } from "@/lib/rows";

const LABEL = Object.fromEntries(GLOBALS.map((g) => [g.key, g.label]));

const hasSpot = (r: Row) => GLOBALS.some((g) => r[g.key].spot);
const hasPerp = (r: Row) => GLOBALS.some((g) => r[g.key].perp);
const hasKr = (r: Row) => r.upbit.length > 0 || r.bithumb.length > 0;

const FILTERS = {
  noKr: { label: "국내 미상장", test: (r: Row) => !hasKr(r) },
  perpOnly: { label: "선물만 상장", test: (r: Row) => hasPerp(r) && !hasSpot(r) },
  hasPerp: { label: "선물 있음", test: hasPerp },
} as const;
type FilterKey = keyof typeof FILTERS;

/** 선물÷현물. 현물 거래가 없으면 무한대로 취급 */
const ratio = (r: Row) =>
  r.perpVol === 0 ? null : r.spotVol === 0 ? Infinity : r.perpVol / r.spotVol;

const SORTS = {
  base: { label: "코인", value: (r: Row) => r.base },
  oi: { label: "미결제약정", value: (r: Row) => r.oi || null },
  oiTop: { label: "OI 쏠림", value: (r: Row) => r.oiTop?.share ?? null },
  perpVol: { label: "선물 거래대금", value: (r: Row) => r.perpVol || null },
  spotVol: { label: "현물 거래대금", value: (r: Row) => r.spotVol || null },
  ratio: { label: "선물÷현물", value: ratio },
  funding: { label: "펀딩비 (8시간)", value: (r: Row) => r.funding?.rate8h ?? null },
} as const;
type SortKey = keyof typeof SORTS;

function usd(n: number) {
  if (!n) return <span className="text-line">–</span>;
  if (n < 1e3) return "$1K 미만";
  const [v, unit] =
    n >= 1e9 ? [n / 1e9, "B"] : n >= 1e6 ? [n / 1e6, "M"] : [n / 1e3, "K"];
  return `$${v.toFixed(v >= 100 ? 0 : 1)}${unit}`;
}

/** 왼쪽 반 = 현물, 오른쪽 반 = 선물 */
export function Capsule({ spot, perp }: { spot: boolean; perp: boolean }) {
  return (
    <span
      className="inline-flex gap-px align-middle"
      role="img"
      aria-label={`현물 ${spot ? "상장" : "없음"}, 선물 ${perp ? "상장" : "없음"}`}
    >
      <span
        className={`h-3.5 w-3.5 rounded-l-full ${spot ? "bg-spot" : "bg-line/60"}`}
      />
      <span
        className={`h-3.5 w-3.5 rounded-r-full ${perp ? "bg-perp" : "bg-line/60"}`}
      />
    </span>
  );
}

export function KrChip({ quotes }: { quotes: string[] }) {
  if (quotes.length === 0) return <span className="text-line">–</span>;
  if (quotes.includes("KRW")) {
    return (
      <span className="rounded-sm bg-kr px-1.5 text-xs font-semibold text-night">
        원화
      </span>
    );
  }
  return (
    <span className="rounded-sm border border-line px-1.5 text-xs text-dim">
      {quotes.join("·")}
    </span>
  );
}

export function Funding({ funding }: { funding: Row["funding"] }) {
  if (!funding) return <span className="text-line">–</span>;
  const pct = funding.rate8h * 100;
  const tone = pct > 0.005 ? "text-kr" : pct < -0.005 ? "text-spot" : "text-dim";
  return (
    <span title={funding.detail} className="whitespace-nowrap">
      {funding.minHours !== null && funding.minHours < 8 && (
        <span className="mr-1.5 rounded-sm border border-line px-1 text-xs text-dim">
          {funding.minHours}시간
        </span>
      )}
      <span className={tone}>
        {pct > 0 ? "+" : ""}
        {pct.toFixed(3)}%
      </span>
    </span>
  );
}

export function ListingTable({ rows }: { rows: Row[] }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<Set<FilterKey>>(new Set());
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({
    key: "oi",
    desc: true,
  });

  const shown = useMemo(() => {
    const q = query.trim().toUpperCase();
    const value = SORTS[sort.key].value;
    return rows
      .filter(
        (r) =>
          (!q || r.base.includes(q)) &&
          [...active].every((k) => FILTERS[k].test(r)),
      )
      .sort((a, b) => {
        const x = value(a);
        const y = value(b);
        if (x === y) return a.base.localeCompare(b.base);
        if (x === null) return 1; // 값 없는 행은 항상 아래로
        if (y === null) return -1;
        const cmp = x < y ? -1 : 1;
        return sort.desc ? -cmp : cmp;
      });
  }, [rows, query, active, sort]);

  const toggle = (k: FilterKey) =>
    setActive((prev) => {
      const next = new Set(prev);
      if (!next.delete(k)) next.add(k);
      return next;
    });

  const th = (k: SortKey, left = false) => {
    const on = sort.key === k;
    return (
      <th
        key={k}
        aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined}
        className={`px-3 py-2.5 font-medium ${left ? "sticky left-0 z-20 bg-panel text-left" : "text-right"}`}
      >
        <button
          onClick={() =>
            setSort({ key: k, desc: on ? !sort.desc : k !== "base" })
          }
          className={`whitespace-nowrap hover:text-ink ${on ? "text-ink" : ""}`}
        >
          {SORTS[k].label}
          <span className="ml-1 inline-block w-2 text-perp">
            {on ? (sort.desc ? "↓" : "↑") : ""}
          </span>
        </button>
      </th>
    );
  };

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="코인 검색 (예: MYX)"
          aria-label="코인 검색"
          className="w-48 rounded border border-line bg-panel px-3 py-1.5 text-sm placeholder:text-dim"
        />
        {(Object.keys(FILTERS) as FilterKey[]).map((k) => (
          <button
            key={k}
            onClick={() => toggle(k)}
            aria-pressed={active.has(k)}
            className={`rounded border px-3 py-1.5 text-sm ${
              active.has(k)
                ? "border-perp bg-perp text-night font-medium"
                : "border-line text-dim hover:text-ink"
            }`}
          >
            {FILTERS[k].label}
          </button>
        ))}
        <span className="text-sm tabular-nums text-dim sm:ml-auto">
          {shown.length.toLocaleString()}개 표시 (전체 {rows.length.toLocaleString()}개)
        </span>
      </div>

      <div className="max-h-[75vh] overflow-auto rounded border border-line">
        <table className="w-full border-collapse text-sm whitespace-nowrap tabular-nums">
          <thead className="sticky top-0 z-10 bg-panel text-dim">
            <tr>
              {th("base", true)}
              {GLOBALS.map((g) => (
                <th key={g.key} className="px-2 py-2.5 font-medium whitespace-nowrap">
                  {g.label}
                </th>
              ))}
              <th className="border-l border-line px-2 py-2.5 font-medium">업비트</th>
              <th className="px-2 py-2.5 font-medium">빗썸</th>
              {th("oi")}
              {th("oiTop")}
              {th("perpVol")}
              {th("spotVol")}
              {th("ratio")}
              {th("funding")}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const x = ratio(r);
              return (
                <tr key={r.base} className="group border-t border-line/60">
                  <td className="sticky left-0 bg-night px-3 py-1.5 font-semibold group-hover:bg-panel">
                    {r.base}
                  </td>
                  {GLOBALS.map((g) => (
                    <td key={g.key} className="px-2 py-1.5 text-center group-hover:bg-panel">
                      <Capsule spot={r[g.key].spot} perp={r[g.key].perp} />
                    </td>
                  ))}
                  <td className="border-l border-line px-2 py-1.5 text-center group-hover:bg-panel">
                    <KrChip quotes={r.upbit} />
                  </td>
                  <td className="px-2 py-1.5 text-center group-hover:bg-panel">
                    <KrChip quotes={r.bithumb} />
                  </td>
                  <td className="px-3 py-1.5 text-right group-hover:bg-panel">{usd(r.oi)}</td>
                  <td className="px-3 py-1.5 text-right whitespace-nowrap group-hover:bg-panel">
                    {r.oiTop ? (
                      <>
                        <span className="mr-1.5 text-xs text-dim">{LABEL[r.oiTop.exchange]}</span>
                        {Math.round(r.oiTop.share * 100)}%
                      </>
                    ) : (
                      <span className="text-line">–</span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-right group-hover:bg-panel">{usd(r.perpVol)}</td>
                  <td className="px-3 py-1.5 text-right group-hover:bg-panel">{usd(r.spotVol)}</td>
                  <td className="px-3 py-1.5 text-right whitespace-nowrap group-hover:bg-panel">
                    {x === null ? (
                      <span className="text-line">–</span>
                    ) : x === Infinity ? (
                      <span className="text-perp">현물 거래 없음</span>
                    ) : (
                      x >= 1000 ? "1,000배 이상" : `${x >= 100 ? Math.round(x) : x.toFixed(1)}배`
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-right group-hover:bg-panel">
                    <Funding funding={r.funding} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className="px-3 py-8 text-center text-sm text-dim">
            조건에 맞는 코인이 없습니다. 검색어나 필터를 줄여 보세요.
          </p>
        )}
      </div>
    </section>
  );
}
