"use client";

import { CoinName } from "../coin-name";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { SPOT_NAME } from "@/lib/pump-features";
import type { Row } from "@/lib/rows";
import { Funding } from "../listing-table";
import { SortTh, sortRows, type Sort } from "../sort-head";

type Coin = {
  symbol: string;
  base: string;
  score: number;
  tier: number;
  parts: { label: string; bucket: string; lift: number }[];
  mcap: number | null;
  ret7: number | null;
  spotTop: { exchange: string; share: number } | null;
  spotToPerp: number | null;
  funding: Row["funding"];
  upbit: string[];
  bithumb: string[];
  /** 바이비트 선물에 있는지 */
  bybit: boolean;
  bybitUrl: string | null;
  /** OKX 선물에 있는지 */
  okx: boolean;
};

type Tier = { name: string; rate: number | null; n: number; pumpDays: number };
/** 펌핑의 정의 (모델 기준) */
type Goal = { windowDays: number; target: number };

/** 직전 7일에 이미 이만큼 올랐으면 "이미 오른 코인"으로 본다 */
const ALREADY_UP = 0.5;

/** 점수에 들어가는 지표. label 은 모델이 쓰는 이름, head 는 표 머리글 */
const FACTORS = [
  { label: "바이낸스 알파", head: "알파", help: "바이낸스 알파(온체인 마켓) 토큰인지" },
  {
    label: "30일 펀딩 음수 비율",
    head: "펀딩 음수",
    help: "직전 30일 펀딩 정산 중 음수였던 비율. 요청 한도 때문에 점수 상위 150개만 계산",
  },
  { label: "현물 거래가 몰린 곳", head: "현물 1위", help: "해외 7개 거래소 중 현물 거래대금 1위와 그 비중 (24시간)" },
  { label: "현물 ÷ 선물 거래대금", head: "현물÷선물", help: "해외 현물 거래대금 합 ÷ 바이낸스 선물 거래대금 (24시간)" },
  { label: "과거 펌핑 후 상태", head: "펌핑 이력", help: "직전 펌핑 고점에서 -50% 이상 빠졌는지, 고점 후 며칠 지났는지" },
  { label: "국내 원화 상장", head: "국내", help: "업비트·빗썸 원화 마켓" },
  { label: "선물 상장 후 경과", head: "상장 후", help: "바이낸스 선물 상장 후 지난 기간" },
  { label: "직전 14일 가격 범위", head: "14일 변동폭", help: "(14일 고가 − 저가) ÷ 저가" },
  { label: "당일 거래대금 급증", head: "거래대금", help: "24시간 거래대금 ÷ 직전 14일 중앙값" },
  { label: "직전 7일 수익률", head: "7일", help: "7일 전 종가 대비" },
  { label: "역대 고점 대비 위치", head: "고점 대비", help: "현재가 ÷ 선물 상장 이후 최고가" },
] as const;
type FactorLabel = (typeof FACTORS)[number]["label"];

type SortKey = "score" | "base" | "mcap" | "funding" | FactorLabel;

/** 정렬 기준 값. 숫자가 있는 열은 그 숫자로, 구간만 있는 열은 펌핑 확률 배수로 */
function sortValue(c: Coin, key: SortKey): number | string | null {
  if (key === "score") return c.score;
  if (key === "base") return c.base;
  if (key === "mcap") return c.mcap;
  if (key === "funding") return c.funding?.rate8h ?? null;
  if (key === "현물 거래가 몰린 곳") return c.spotTop?.share ?? null;
  if (key === "현물 ÷ 선물 거래대금") return c.spotToPerp;
  if (key === "직전 7일 수익률") return c.ret7;
  return c.parts.find((p) => p.label === key)?.lift ?? null;
}

const SHORT: Record<string, string> = {
  "펌핑 이력 없음": "–",
  "펌핑 후 아직 -50% 안 빠짐": "아직 안 빠짐",
  "-90% 넘게 하락": "-90% 아래",
  "알파 토큰": "알파",
  "알파 아님": "–",
};

function usd(n: number | null) {
  if (n === null) return <span className="text-line">–</span>;
  const [v, unit] =
    n >= 1e9 ? [n / 1e9, "B"] : n >= 1e6 ? [n / 1e6, "M"] : [n / 1e3, "K"];
  return `$${v.toFixed(v >= 100 ? 0 : 1)}${unit}`;
}

const percent = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v * 100)}%`;

/** 지표 한 칸. 펌핑 확률을 끌어올린 값일수록 진하게, 옆에 평균 대비 배수를 붙인다 */
function Factor({ lift, help, children }: { lift: number; help: string; children: ReactNode }) {
  const weight = lift >= 2 ? "font-semibold" : lift >= 1.3 ? "" : "text-dim";
  return (
    <td
      className={`py-2 pl-2 text-right group-hover:bg-wash ${weight}`}
      title={`${help}\n이 구간의 펌핑 확률: 평균의 ${lift.toFixed(1)}배`}
    >
      {children}
      <span className="ml-1 inline-block w-7 text-left text-xs font-medium text-perp">
        {lift >= 1.3 ? `×${lift.toFixed(1)}` : ""}
      </span>
    </td>
  );
}

function cell(c: Coin, label: FactorLabel, bucket: string): ReactNode {
  if (label === "현물 거래가 몰린 곳") {
    return c.spotTop
      ? `${SPOT_NAME[c.spotTop.exchange]} ${Math.round(c.spotTop.share * 100)}%`
      : "없음";
  }
  if (label === "현물 ÷ 선물 거래대금") {
    if (c.spotToPerp === null) return "–";
    return c.spotToPerp >= 10 ? "10배 이상" : `${Math.round(c.spotToPerp * 100)}%`;
  }
  if (label === "국내 원화 상장") {
    const where = [
      c.upbit.includes("KRW") && "업비트",
      c.bithumb.includes("KRW") && "빗썸",
    ].filter(Boolean);
    return where.length ? where.join("·") : "미상장";
  }
  if (label === "직전 7일 수익률" && c.ret7 !== null) {
    return <span className={c.ret7 > 0 ? "text-up" : c.ret7 < 0 ? "text-down" : ""}>{percent(c.ret7)}</span>;
  }
  const text = bucket.replace(/ \(.*\)$/, "");
  return SHORT[text] ?? text;
}

export function WatchTable({ coins, tiers, goal }: { coins: Coin[]; tiers: Tier[]; goal: Goal }) {
  const [query, setQuery] = useState("");
  const [hideUp, setHideUp] = useState(true);
  const [onlyTiered, setOnlyTiered] = useState(true);
  const [onlyBybit, setOnlyBybit] = useState(true);
  const [hideOkx, setHideOkx] = useState(true);

  const [sort, setSort] = useState<Sort<SortKey>>({ key: "score", desc: true });

  const shown = useMemo(() => {
    const q = query.trim().toUpperCase();
    return sortRows(
      coins.filter(
        (c) =>
          (!q || c.base.toUpperCase().includes(q)) &&
          (!hideUp || (c.ret7 ?? 0) < ALREADY_UP) &&
          (!onlyTiered || c.tier < tiers.length - 1) &&
          (!onlyBybit || c.bybit) &&
          (!hideOkx || !c.okx),
      ),
      (c) => sortValue(c, sort.key),
      sort.desc,
    );
  }, [coins, query, hideUp, onlyTiered, onlyBybit, hideOkx, tiers.length, sort]);
  const th = { sort, onSort: setSort };

  const toggles: [string, boolean, (v: boolean) => void][] = [
    ["7일간 50% 넘게 오른 코인 빼기", hideUp, setHideUp],
    ["닮은 코인만", onlyTiered, setOnlyTiered],
    ["바이비트 선물에 있는 코인만", onlyBybit, setOnlyBybit],
    ["OKX 선물에 있는 코인 빼기", hideOkx, setHideOkx],
  ];

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="코인 검색"
          aria-label="코인 검색"
          className="w-40 rounded-md bg-wash px-3 py-1.5 text-sm placeholder:text-dim"
        />
        {toggles.map(([label, on, set]) => (
          <label key={label} className="flex cursor-pointer items-center gap-2 py-2 text-sm">
            <input
              type="checkbox"
              checked={on}
              onChange={() => set(!on)}
              className="size-4 accent-ink"
            />
            {label}
          </label>
        ))}
        {sort.key !== "score" && (
          <button
            onClick={() => setSort({ key: "score", desc: true })}
            className="press text-sm text-dim underline underline-offset-4 hover:text-ink"
          >
            점수순으로 되돌리기
          </button>
        )}
        <span className="text-sm tabular-nums text-dim sm:ml-auto">
          {coins.length}개 중 {shown.length}개
        </span>
      </div>

      <div className="max-h-[80vh] overflow-auto border-y border-line">
        <table className="w-full border-collapse text-sm whitespace-nowrap tabular-nums">
          <thead className="sticky top-0 z-10 bg-paper text-dim shadow-[0_1px_0_var(--color-line)]">
            <tr>
              <SortTh k="base" {...th} ascFirst align="left" className="sticky left-0 z-20 bg-paper pr-3">
                코인
              </SortTh>
              {FACTORS.map((f) => (
                <SortTh key={f.label} k={f.label} {...th} title={f.help} className="pr-7 pl-2">
                  {f.head}
                </SortTh>
              ))}
              <SortTh k="mcap" {...th} className="pl-3">
                시총
              </SortTh>
              <SortTh k="funding" {...th} className="pl-3">
                펀딩비 (8시간)
              </SortTh>
            </tr>
          </thead>
          <tbody>
            {tiers.map((tier, i) => {
              const rows = shown.filter((c) => c.tier === i);
              if (rows.length === 0) return null;
              return (
                <Fragment key={tier.name}>
                  <tr>
                    <th
                      colSpan={FACTORS.length + 3}
                      scope="colgroup"
                      className="bg-wash py-2 text-left font-normal"
                    >
                      <span className="sticky left-0 inline-flex items-baseline gap-3 px-3">
                        <span className="font-semibold">{tier.name}</span>
                        <span className="text-dim">
                          과거에 이 등급이던 날의{" "}
                          <strong className="font-semibold text-ink">
                            {tier.rate === null ? "–" : `${(tier.rate * 100).toFixed(1)}%`}
                          </strong>
                          가 {goal.windowDays}일 안에 {goal.target}배 ({tier.n.toLocaleString()}일 중{" "}
                          {tier.pumpDays}일)
                        </span>
                        <span className="text-dim">{rows.length}개</span>
                      </span>
                    </th>
                  </tr>
                  {rows.map((c) => {
                    const part = new Map(c.parts.map((p) => [p.label, p]));
                    return (
                      <tr key={c.symbol} className="group border-t border-line">
                        <td className="sticky left-0 bg-paper py-2 pr-3 font-semibold group-hover:bg-wash">
                          <CoinName base={c.base} href={c.bybitUrl} />
                        </td>
                        {FACTORS.map((f) => {
                          const p = part.get(f.label);
                          return (
                            <Factor key={f.label} lift={p?.lift ?? 1} help={f.help}>
                              {p ? cell(c, f.label, p.bucket) : "–"}
                            </Factor>
                          );
                        })}
                        <td className="py-2 pl-3 text-right group-hover:bg-wash">{usd(c.mcap)}</td>
                        <td className="py-2 pl-3 text-right group-hover:bg-wash">
                          <Funding funding={c.funding} />
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className="px-3 py-8 text-center text-sm text-dim">
            조건에 맞는 코인이 없습니다. 위 체크를 풀어 범위를 넓혀 보세요.
          </p>
        )}
      </div>
    </section>
  );
}
