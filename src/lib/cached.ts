import { cacheLife, cacheTag } from "next/cache";
import model from "../data/model.json";
import { bybitUrl, fetchListings } from "./listings";
import { fetchMetrics } from "./metrics";
import { toRow } from "./rows";
import { fetchWatchlist } from "./watchlist";

/** 화면용: 상장 목록은 1시간마다 갱신 */
export async function getListings() {
  "use cache";
  cacheLife("hours");
  return fetchListings();
}

/** 화면용: 지표는 5분마다 갱신 */
export async function getMetrics() {
  "use cache";
  cacheTag("watchlist");
  cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  const { tradfi } = await getListings();
  return fetchMetrics(tradfi);
}

/** 화면용: 유사도 점수는 5분마다 갱신. 워치리스트의 "지금 갱신" 버튼이 watchlist 태그를 비운다 */
export async function getWatchlist() {
  "use cache";
  cacheTag("watchlist");
  cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  const [listings, metrics] = await Promise.all([getListings(), getMetrics()]);
  return fetchWatchlist(listings, metrics);
}

/** 직전 7일에 이만큼 올랐으면 이미 움직인 코인으로 보고 후보에서 뺀다 */
const ALREADY_UP = 0.5;

/**
 * 지금 살펴볼 후보 5개. 점수가 높은 순서로, 이미 오른 코인, 등급이 없는 코인, OKX 선물에 있는 코인은 뺀다.
 * (알림은 이걸 직접 불러 방금 뽑은 목록을 보낸다)
 */
export async function buildPicks() {
  const [listings, metrics, watch] = await Promise.all([
    getListings(),
    getMetrics(),
    getWatchlist(),
  ]);
  const coinOf = new Map(listings.coins.map((c) => [c.base, c]));
  const lastTier = model.tiers.length - 1;
  // 바이비트 선물에 있는 코인만 뽑는다. 바이비트 목록을 못 받았으면(하나도 없으면) 거르지 않는다
  const bybitKnown = listings.coins.some((c) => c.bybit.perp);
  const coins = watch.coins
    .filter((c) => c.tier < lastTier && (c.ret7 ?? 0) < ALREADY_UP)
    .filter((c) => !bybitKnown || coinOf.get(c.base)?.bybit.perp)
    .filter((c) => !coinOf.get(c.base)?.okx.perp)
    .slice(0, 5)
    .map((c) => {
      const coin = coinOf.get(c.base);
      return {
        ...c,
        funding: coin ? toRow(coin, metrics.byBase[c.base]).funding : null,
        bybitUrl: coin?.bybitSymbol ? bybitUrl(coin.bybitSymbol) : null,
      };
    });
  return { coins, error: watch.error, pickedAt: watch.fetchedAt };
}
export type Pick = Awaited<ReturnType<typeof buildPicks>>["coins"][number];

/** 화면용: 후보 5개는 1시간마다 다시 뽑는다. 알림을 보낼 때도 새로 뽑게 된다 */
export async function getPicks() {
  "use cache";
  cacheTag("picks");
  const picks = await buildPicks();
  // 가격을 못 받아 비어 있는 결과가 1시간 동안 남지 않게 한다
  if (picks.error !== null) cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  else cacheLife({ stale: 300, revalidate: 3600, expire: 86400 });
  return picks;
}