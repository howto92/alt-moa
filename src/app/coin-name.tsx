"use client";

import { useState } from "react";
import icons from "@/data/icons.json";

const ICONS: Record<string, string> = icons;

/** 아이콘 + 코인 이름. 아이콘이 없거나 못 불러오면 첫 글자를 대신 보여준다 */
export function CoinName({ base, href }: { base: string; href?: string | null }) {
  const [failed, setFailed] = useState(false);
  const src = ICONS[base];
  // 주소가 있으면 누를 때 새 탭으로 거래 화면을 연다
  if (href) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
        <CoinName base={base} />
      </a>
    );
  }
  return (
    <span className="inline-flex items-center gap-2">
      {src && !failed ? (
        // 외부 이미지를 그대로 쓴다 (Vercel 이미지 변환 사용량을 쓰지 않으려고 next/image 대신)
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          width={18}
          height={18}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="size-[18px] shrink-0 rounded-full"
        />
      ) : (
        <span
          aria-hidden
          className="grid size-[18px] shrink-0 place-items-center rounded-full bg-wash text-[10px] font-medium text-dim"
        >
          {base[0]}
        </span>
      )}
      {base}
    </span>
  );
}
