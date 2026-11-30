"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "상장 매트릭스" },
  { href: "/pumps", label: "펌핑 분석" },
  { href: "/watchlist", label: "워치리스트" },
];

export function Nav() {
  const pathname = usePathname();
  return (
    <nav className="border-b border-line">
      <div className="mx-auto flex w-full max-w-[1280px] items-center gap-6 px-4 sm:px-6">
        <span className="py-3 font-semibold">alt-moa</span>
        {LINKS.map((l) => {
          const on = pathname === l.href;
          return (
            <Link
              key={l.href}
              href={l.href}
              aria-current={on ? "page" : undefined}
              className={`-mb-px border-b-2 py-3 text-sm ${
                on ? "border-perp text-ink" : "border-transparent text-dim hover:text-ink"
              }`}
            >
              {l.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
