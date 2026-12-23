import { revalidateTag } from "next/cache";
import model from "@/data/model.json";
import { newAlphaListings } from "@/lib/alpha-futures";
import { buildPicks, getListings, getMetrics } from "@/lib/cached";
import { bybitUrl } from "@/lib/listings";
import { checkNes } from "@/lib/nes-watch";
import { reason } from "@/lib/pick-reason";
import { fetchWatchlist } from "@/lib/watchlist";

/**
 * 살펴볼 5개를 새로 뽑아 텔레그램으로 보낸다. 예약 실행(.github/workflows/notify.yml)이 1시간마다 부른다.
 * 알파에 30일 넘게 있던 토큰이 바이낸스 선물에 올라오면 따로 한 통 더 보낸다.
 * 하루 한 번(UTC 0시대 실행)은 어제 마감 기준으로 상위 등급에 새로 들어온 코인을 따로 보낸다 (OKX 선물에 있는 코인은 뺀다).
 * OKX NES에 숏 정리 신호나 4시간봉 돌파가 새로 생기면 따로 보낸다.
 * 필요한 환경 변수: CRON_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
 */
const RANK = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];
/** 등급 표시 (높은 등급부터) */
const TIER_MARK = ["🔥", "⭐", "👀"];
/** 이 등급(0부터)보다 높은 등급에 새로 들어오면 알린다: 매우 유사, 유사 */
const ENTRY_TIERS = 2;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    return Response.json(
      { ok: false, error: "TELEGRAM_BOT_TOKEN 또는 TELEGRAM_CHAT_ID 가 없습니다" },
      { status: 500 },
    );
  }

  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const send = async (text: string) => {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.ok) return null;
    // 텔레그램이 준 사유만 돌려준다 (주소에 토큰이 들어 있어 주소는 남기지 않는다)
    const body = (await res.json().catch(() => null)) as { description?: string } | null;
    return `텔레그램 전송 실패 (${res.status}): ${body?.description ?? ""}`;
  };

  // 알파에 오래 있던 토큰의 바이낸스 선물 상장. 실패해도 살펴볼 5개는 보낸다
  let alpha: string[] | string;
  try {
    const found = await newAlphaListings();
    alpha = found.map((l) => l.base);
    if (found.length > 0) {
      const at = (ms: number) =>
        new Date(ms).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
      const error = await send(
        [
          "🚨 <b>바이낸스 알파 → 바이낸스 선물 상장</b>",
          "",
          ...found.map(
            (l) =>
              `▪️ <b>${esc(l.base)}</b> (${esc(l.name)}) ${l.symbol}\n   알파 ${l.alphaDays}일 만에 · 거래 ${l.onboardAt > Date.now() ? "시작 예정" : "시작"} ${at(l.onboardAt)}`,
          ),
        ].join("\n"),
      );
      if (error) alpha = error;
    }
  } catch (e) {
    alpha = `알파 확인 실패: ${e instanceof Error ? e.message : String(e)}`;
  }

  // NES 관찰. 실패해도 나머지 알림은 보낸다
  let nes: boolean | string;
  try {
    const text = await checkNes();
    nes = text !== null;
    if (text) nes = (await send(text)) ?? true;
  } catch (e) {
    nes = `NES 확인 실패: ${e instanceof Error ? e.message : String(e)}`;
  }

  // 어제 마감 기준 새로 상위 등급에 든 코인. 일봉이 마감된 직후(UTC 0시대) 한 번만 보낸다.
  // 저장해 둔 상태 없이 "어제 마감 등급 vs 그 전날 마감 등급"으로 판단하므로 같은 코인이 반복되지 않는다.
  // 캐시된 워치리스트는 자정 전에 계산됐을 수 있어 여기서는 새로 계산한다
  let entered: string[] | string | null = null;
  if (new Date().getUTCHours() === 0) {
    try {
      const [listings, metrics] = await Promise.all([getListings(), getMetrics()]);
      const watch = await fetchWatchlist(listings, metrics);
      if (watch.error !== null) throw new Error(watch.error);
      const symbolOf = new Map(listings.coins.map((c) => [c.base, c.bybitSymbol]));
      const okxPerp = new Set(listings.coins.filter((c) => c.okx.perp).map((c) => c.base));
      const found = watch.coins.filter(
        (c) => c.closeTier < ENTRY_TIERS && c.prevCloseTier >= ENTRY_TIERS && !okxPerp.has(c.base),
      );
      entered = found.map((c) => c.base);
      if (found.length > 0) {
        const error = await send(
          [
            "🆕 <b>펌핑 직전과 닮은 코인에 새로 들어옴</b> (어제 마감 기준)",
            "",
            ...found.map((c) => {
              const symbol = symbolOf.get(c.base);
              const name = symbol ? `<a href="${bybitUrl(symbol)}">${esc(c.base)}</a>` : esc(c.base);
              const why = c.parts
                .filter((p) => p.lift >= 2)
                .sort((a, b) => b.lift - a.lift)
                .slice(0, 3)
                .map((p) => `   ▫️ ${esc(reason(c, p.label, p.bucket))} (×${p.lift.toFixed(1)})`);
              return [`▪️ <b>${name}</b>${TIER_MARK[c.closeTier] ?? ""} ${model.tiers[c.closeTier].name}`, ...why].join("\n");
            }),
            "",
            `👉 ${new URL(request.url).origin}/watchlist`,
          ].join("\n"),
        );
        if (error) entered = error;
      }
    } catch (e) {
      entered = `새 진입 확인 실패: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  const picks = await buildPicks();
  if (picks.error !== null) {
    return Response.json({ ok: false, error: `가격 조회 실패: ${picks.error}`, alpha, entered, nes }, { status: 502 });
  }

  const time = new Date(picks.pickedAt).toLocaleTimeString("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
  });
  const lines = picks.coins.map((c, i) => {
    const ret7 =
      c.ret7 === null
        ? "–"
        : `${c.ret7 >= 0 ? "📈 +" : "📉 "}${Math.round(c.ret7 * 100)}%`;
    const why = c.parts
      .filter((p) => p.lift >= 2)
      .sort((a, b) => b.lift - a.lift)
      .slice(0, 3)
      .map((p) => `   ▫️ ${esc(reason(c, p.label, p.bucket))} (×${p.lift.toFixed(1)})`);
    return [
      // 이름을 누르면 바이비트 선물 거래 화면이 열린다
      `${RANK[i]} <b>${c.bybitUrl ? `<a href="${c.bybitUrl}">${esc(c.base)}</a>` : esc(c.base)}</b>${TIER_MARK[c.tier] ?? ""} ${model.tiers[c.tier].name}`,
      `   7일 ${ret7}`,
      ...why,
    ].join("\n");
  });
  const text = [
    `🔎 <b>지금 살펴볼 5개</b>  🕓 ${time}`,
    "",
    lines.length ? lines.join("\n\n") : "😴 지금은 조건에 맞는 코인이 없습니다.",
    "",
    `👉 ${new URL(request.url).origin}/picks`,
  ].join("\n");

  const error = await send(text);
  if (error) return Response.json({ ok: false, error, alpha, entered, nes }, { status: 502 });

  // 사이트의 "살펴볼 5개"도 다음에 열릴 때 새로 뽑게 한다
  revalidateTag("picks", { expire: 0 });
  return Response.json({ ok: true, sent: picks.coins.map((c) => c.base), alpha, entered, nes });
}
