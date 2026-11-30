import { cacheLife } from "next/cache";
import { fetchListings } from "./listings";
import { fetchMetrics } from "./metrics";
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
  cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  const { tradfi } = await getListings();
  return fetchMetrics(tradfi);
}

/** 화면용: 유사도 점수는 5분마다 갱신 */
export async function getWatchlist() {
  "use cache";
  cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  const [listings, metrics] = await Promise.all([getListings(), getMetrics()]);
  return fetchWatchlist(listings, metrics);
}
