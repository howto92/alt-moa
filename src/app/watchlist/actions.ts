"use server";

import { updateTag } from "next/cache";
import { getWatchlist } from "@/lib/cached";

/** 한 번 갱신하면 거래소에 수백 번 요청하므로, 방금 갱신했으면 다시 하지 않는다 */
const COOLDOWN = 30_000;

/** 워치리스트(가격 지표와 점수)를 지금 다시 계산하게 한다 */
export async function refreshWatchlist() {
  const { fetchedAt } = await getWatchlist();
  if (Date.now() - Date.parse(fetchedAt) < COOLDOWN) return;
  updateTag("watchlist");
}
