/**
 * 사이트의 워치리스트를 지금 값으로 채점해 JSON으로 출력한다 (알트선별 에이전트용).
 *   npx tsx scripts/watchlist.ts            등급이 있는 코인 전부 (OKX 선물에 있는 코인은 뺀다)
 *   npx tsx scripts/watchlist.ts --top 30   점수 상위 30개
 *   npx tsx scripts/watchlist.ts --all      등급 없는 코인과 OKX 선물에 있는 코인까지
 */
import model from "../src/data/model.json";
import { fetchListings } from "../src/lib/listings";
import { fetchMetrics } from "../src/lib/metrics";
import { fetchWatchlist } from "../src/lib/watchlist";

const args = process.argv.slice(2);
const topArg = args.indexOf("--top");
const top = topArg >= 0 ? Number(args[topArg + 1]) : Infinity;
const all = args.includes("--all");

async function main() {
  const listings = await fetchListings();
  const metrics = await fetchMetrics(listings.tradfi);
  const watch = await fetchWatchlist(listings, metrics);
  if (watch.error !== null) throw new Error(watch.error);
  const coinOf = new Map(listings.coins.map((c) => [c.base, c]));
  const lastTier = model.tiers.length - 1;
  const coins = watch.coins
    .filter((c) => all || (c.tier < lastTier && !coinOf.get(c.base)?.okx.perp))
    .slice(0, top)
    .map((c) => ({
      base: c.base,
      symbol: c.symbol,
      tier: model.tiers[c.tier].name,
      score: Number(c.score.toFixed(2)),
      ret7: c.ret7,
      mcap: c.mcap,
      oiToMcap: c.oiToMcap,
      spotTop: c.spotTop,
      spotToPerp: c.spotToPerp,
      bybitPerp: !!coinOf.get(c.base)?.bybit.perp,
      okxPerp: !!coinOf.get(c.base)?.okx.perp,
      closeTier: model.tiers[c.closeTier].name,
      prevCloseTier: model.tiers[c.prevCloseTier].name,
      parts: c.parts.map((p) => `${p.label}: ${p.bucket} ×${p.lift.toFixed(2)}`),
    }));
  console.log(
    JSON.stringify(
      {
        fetchedAt: watch.fetchedAt,
        modelAsOf: model.asOf,
        scored: watch.coins.length,
        skipped: watch.skipped,
        spotErrors: watch.spotErrors,
        alphaError: watch.alphaError,
        listingErrors: listings.errors,
        coins,
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
