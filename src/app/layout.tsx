import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Nav } from "./nav";

// 한글 2,350자 + 영문·숫자만 담은 파일. 쓰는 굵기 세 가지만 싣는다
const pretendard = localFont({
  variable: "--font-pretendard",
  src: [
    {
      path: "../../node_modules/pretendard/dist/web/static/woff2-subset/Pretendard-Regular.subset.woff2",
      weight: "400",
    },
    {
      path: "../../node_modules/pretendard/dist/web/static/woff2-subset/Pretendard-Medium.subset.woff2",
      weight: "500",
    },
    {
      path: "../../node_modules/pretendard/dist/web/static/woff2-subset/Pretendard-SemiBold.subset.woff2",
      weight: "600",
    },
  ],
});

export const metadata: Metadata = {
  title: "alt-moa",
  description: "글로벌 거래소 현·선물 상장 vs 국내 상장 매트릭스",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // 아래 스크립트가 html 에 data-theme 을 붙이므로 서버가 보낸 것과 달라도 경고하지 않게 한다
    <html lang="ko" className={`${pretendard.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* 화면을 그리기 전에 테마를 정한다: 고른 적이 있으면 그것, 없으면 기기 설정 */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("theme")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=t}catch(e){}`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        <Nav />
        {children}
      </body>
    </html>
  );
}