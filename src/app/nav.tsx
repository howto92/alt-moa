"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";

const LINKS = [
  { href: "/", label: "상장 매트릭스" },
  { href: "/pumps", label: "펌핑 분석" },
  { href: "/watchlist", label: "워치리스트" },
  { href: "/picks", label: "살펴볼 5개" },
  { href: "/journal", label: "매매 기록" },
];

/** 테마를 바꾸고 기억해 둔다. 처음 적용은 layout.tsx 의 스크립트가 한다 */
function setTheme(theme: "light" | "dark") {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem("theme", theme);
  } catch {
    // 저장이 막혀 있어도 이번 화면에는 적용된다
  }
}

export function Nav() {
  const pathname = usePathname();
  const links = useRef<Record<string, HTMLAnchorElement | null>>({});
  const bar = useRef<HTMLSpanElement>(null);

  // 현재 페이지 밑줄을 해당 링크 아래로 옮긴다. 페이지를 바꾸면 미끄러지듯 이동한다
  useLayoutEffect(() => {
    const place = () => {
      const el = links.current[pathname];
      const b = bar.current;
      if (!b) return;
      b.style.opacity = el ? "1" : "0";
      if (el) b.style.transform = `translateX(${el.offsetLeft}px) scaleX(${el.offsetWidth / 100})`;
    };
    place();
    // 처음 자리 잡을 때는 움직이지 않게, 그 뒤부터 전환을 켠다
    const id = requestAnimationFrame(() => bar.current?.classList.add("nav-bar-ready"));
    document.fonts?.ready.then(place);
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("resize", place);
    };
  }, [pathname]);

  return (
    <nav className="border-b border-line">
      <div className="relative mx-auto flex w-full max-w-[1360px] items-center gap-6 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 py-3 font-semibold tracking-tight">
          {/* 로고: 여러 알트 가운데 눈에 띄는 하나 */}
          <svg viewBox="0 0 24 24" aria-hidden className="size-5">
            <circle cx="6" cy="6.5" r="3" fill="currentColor" opacity="0.3" />
            <circle cx="6" cy="18" r="3" fill="currentColor" opacity="0.3" />
            <circle cx="17.5" cy="18" r="3" fill="currentColor" opacity="0.3" />
            <circle cx="17" cy="7" r="5.5" className="fill-perp" />
          </svg>
          alt-moa
        </Link>
        {LINKS.map((l) => {
          const on = pathname === l.href;
          return (
            <Link
              key={l.href}
              href={l.href}
              ref={(el) => {
                links.current[l.href] = el;
              }}
              aria-current={on ? "page" : undefined}
              className={`py-3 text-sm ${on ? "text-ink" : "text-dim hover:text-ink"}`}
            >
              {l.label}
            </Link>
          );
        })}
        <span className="ml-auto flex gap-3 text-sm">
          <button type="button" onClick={() => setTheme("light")} className="press py-3 text-ink dark:text-dim">
            라이트
          </button>
          <button type="button" onClick={() => setTheme("dark")} className="press py-3 text-dim dark:text-ink">
            다크
          </button>
        </span>
        <span
          ref={bar}
          aria-hidden
          className="pointer-events-none absolute -bottom-px left-0 h-0.5 w-[100px] origin-left bg-ink opacity-0"
        />
      </div>
    </nav>
  );
}