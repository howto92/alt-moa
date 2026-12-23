import model from "@/data/model.json";
import { getPicks } from "@/lib/cached";
import { reason } from "@/lib/pick-reason";
import { CoinName } from "../coin-name";
import { Funding } from "../listing-table";

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
  });

const percent = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v * 100)}%`;

function usd(n: number | null) {
  if (n === null) return "–";
  const [v, unit] = n >= 1e9 ? [n / 1e9, "B"] : n >= 1e6 ? [n / 1e6, "M"] : [n / 1e3, "K"];
  return `$${v.toFixed(v >= 100 ? 0 : 1)}${unit}`;
}

export default async function PicksPage() {
  const picks = await getPicks();

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-[1360px] flex-col gap-8 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h1 className="text-3xl font-semibold tracking-tight">지금 살펴볼 5개</h1>
          <p className="text-sm text-dim">{time(picks.pickedAt)}에 뽑음, 1시간마다 다시 뽑습니다</p>
        </div>
        <p className="max-w-[68ch] text-[15px] leading-relaxed">
          워치리스트에서 점수가 가장 높은 5개입니다. 7일간 50% 넘게 오른 코인은 이미 움직인 것으로
          보고 뺐고, OKX 선물에 있는 코인도 뺐습니다. <span className="text-xs font-medium text-perp">×3.4</span> 는 그 조건이던
          날의 펌핑 확률이 평균의 몇 배였는지입니다.
        </p>
        <p className="max-w-[68ch] text-[15px] leading-relaxed text-dim">
          매수 신호가 아닙니다. 가장 높은 등급도{" "}
          {Math.round((1 - (model.tiers[0].test.rate ?? 0)) * 100)}%는 펌핑이 오지 않았습니다.
        </p>
      </header>

      {picks.error !== null && (
        <p className="border-l-2 border-up bg-up/5 px-3 py-2 text-sm">
          바이낸스에서 가격을 가져오지 못했습니다 ({picks.error}). 몇 분 뒤 새로고침해 주세요.
        </p>
      )}
      {picks.error === null && picks.coins.length === 0 && (
        <p className="text-sm text-dim">지금은 조건에 맞는 코인이 없습니다.</p>
      )}

      <ol className="border-b border-line">
        {picks.coins.map((c, i) => {
          const tier = model.tiers[c.tier];
          const reasons = c.parts.filter((p) => p.lift >= 1.3).sort((a, b) => b.lift - a.lift);
          return (
            <li
              key={c.symbol}
              className="grid gap-x-10 gap-y-4 border-t border-line py-6 md:grid-cols-[16rem_1fr_14rem]"
            >
              <div className="flex items-baseline gap-4">
                <span className="w-5 text-2xl font-semibold tabular-nums text-dim">{i + 1}</span>
                <div className="flex flex-col gap-1">
                  <span className="text-2xl font-semibold">
                    <CoinName base={c.base} href={c.bybitUrl} />
                  </span>
                  <span className="text-sm text-dim">
                    {tier.name}, 이 등급의 {((tier.test.rate ?? 0) * 100).toFixed(1)}%가{" "}
                    {model.definition.windowDays}일 안에 {model.definition.target}배
                  </span>
                </div>
              </div>

              <ul className="flex flex-col gap-1.5 text-[15px]">
                {reasons.map((p) => (
                  <li key={p.label} className={p.lift >= 2 ? "" : "text-dim"}>
                    {reason(c, p.label, p.bucket)}
                    <span className="ml-1.5 text-xs font-medium text-perp">×{p.lift.toFixed(1)}</span>
                  </li>
                ))}
              </ul>

              <dl className="grid grid-cols-[auto_1fr] content-start gap-x-4 gap-y-1.5 text-sm tabular-nums">
                <dt className="text-dim">직전 7일</dt>
                <dd
                  className={`text-right ${(c.ret7 ?? 0) > 0 ? "text-up" : (c.ret7 ?? 0) < 0 ? "text-down" : ""}`}
                >
                  {c.ret7 === null ? "–" : percent(c.ret7)}
                </dd>
                <dt className="text-dim">시총</dt>
                <dd className="text-right">{usd(c.mcap)}</dd>
                <dt className="text-dim">펀딩비 (8시간)</dt>
                <dd className="text-right">
                  <Funding funding={c.funding} />
                </dd>
              </dl>
            </li>
          );
        })}
      </ol>
    </main>
  );
}
