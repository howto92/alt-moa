"use client";

import type { ReactNode } from "react";

export type Sort<K extends string> = { key: K; desc: boolean };

/** 값이 없는 행은 방향과 상관없이 항상 아래로 */
export function sortRows<T>(
  rows: T[],
  value: (row: T) => number | string | null,
  desc: boolean,
): T[] {
  return [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (x === y) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    const cmp = x < y ? -1 : 1;
    return desc ? -cmp : cmp;
  });
}

/** 누르면 그 열로 정렬하는 표 머리글. 같은 열을 다시 누르면 방향이 바뀐다 */
export function SortTh<K extends string>({
  k,
  sort,
  onSort,
  ascFirst = false,
  align = "right",
  className = "",
  title,
  children,
}: {
  k: K;
  sort: Sort<K>;
  onSort: (next: Sort<K>) => void;
  /** 처음 눌렀을 때 오름차순부터 (이름처럼 작은 값이 먼저인 열) */
  ascFirst?: boolean;
  align?: "left" | "right";
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  const on = sort.key === k;
  return (
    <th
      title={title}
      aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined}
      className={`py-2.5 font-medium ${align === "left" ? "text-left" : "text-right"} ${className}`}
    >
      <button
        onClick={() => onSort({ key: k, desc: on ? !sort.desc : !ascFirst })}
        className={`press whitespace-nowrap hover:text-ink ${on ? "text-ink" : ""}`}
      >
        {children}
        <span className="ml-1 inline-block w-2">{on ? (sort.desc ? "↓" : "↑") : ""}</span>
      </button>
    </th>
  );
}
