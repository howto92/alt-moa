import { connection } from "next/server";
import { Suspense } from "react";
import { afterExit, afterExitComplete, loadSeed, loadTrades } from "@/lib/journal";
import { isAuthed } from "@/lib/journal-auth";
import { dayKey, result, seedDays, type Seed, type Trade } from "@/lib/trade";
import { CoinName } from "../coin-name";
import { DeleteButton, Flows, LoginForm, SeedForm, SizeCalc, TradeForm } from "./journal-client";

const nowMs = () => Date.now();

const when = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const signed = (v: number, digits = 1) => `${v > 0 ? "+" : ""}${(v * 100).toFixed(digits)}%`;
const money = (v: number) => `${v > 0 ? "+" : v < 0 ? "-" : ""}$${Math.abs(v).toFixed(2)}`;
const tone = (v: number) => (v > 0 ? "text-up" : v < 0 ? "text-down" : "");

function held(ms: number) {
  const hours = ms / 3_600_000;
  return hours < 1 ? `${Math.round(hours * 60)}분` : hours < 48 ? `${Math.round(hours)}시간` : `${Math.round(hours / 24)}일`;
}

function Photos({ ids }: { ids: string[] }) {
  if (ids.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {ids.map((id) => (
        <li key={id}>
          <a href={`/api/journal/image/${id}`} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/journal/image/${id}`} alt="근거 사진 크게 보기" loading="lazy" className="h-24 rounded-sm" />
          </a>
        </li>
      ))}
    </ul>
  );
}

async function TradeRow({ t, tagOptions }: { t: Trade; tagOptions: string[] }) {
  const r = result(t);
  const after =
    r && t.exitAt && t.exitPrice
      ? await afterExit(t.base, t.side, t.exitAt, t.exitPrice, afterExitComplete(t.exitAt))
      : null;

  return (
    <li className="grid gap-x-10 gap-y-4 border-t border-line py-6 md:grid-cols-[14rem_1fr_15rem]">
      <div className="flex flex-col gap-1">
        <span className="text-xl font-semibold">
          <CoinName base={t.base} />
          <span className={`ml-2 text-base ${t.side === "long" ? "text-up" : "text-down"}`}>
            {t.side === "long" ? "롱" : "숏"} {t.leverage}배
          </span>
        </span>
        <span className="text-sm text-dim tabular-nums">
          {when(t.entryAt)} 진입{t.exitAt ? `, ${when(t.exitAt)} 청산` : ", 보유 중"}
        </span>
        {t.tier && <span className="text-sm text-dim">진입 당시 워치리스트 등급: {t.tier}</span>}
        {t.tags && t.tags.length > 0 && (
          <span className="flex flex-wrap gap-1.5 py-0.5">
            {t.tags.map((tag) => (
              <span key={tag} className="rounded-full border border-line px-2.5 py-0.5 text-sm text-dim">
                {tag}
              </span>
            ))}
          </span>
        )}
        {t.keptPlan !== undefined && (
          <span className="text-sm text-dim">
            {t.keptPlan ? "계획한 자리에서 진입" : "계획과 다른 자리에서 진입"},{" "}
            {t.keptStop ? "손절가 지킴" : "손절가 안 지킴"}
          </span>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-3 text-[15px]">
        {t.reason && <p className="whitespace-pre-wrap">{t.reason}</p>}
        <Photos ids={t.entryImages} />
        {(t.exitReason || t.exitNote) && (
          <p className="whitespace-pre-wrap text-dim">
            {t.exitReason && <span className="text-ink">청산: {t.exitReason}. </span>}
            {t.exitNote}
          </p>
        )}
        <Photos ids={t.exitImages} />
        <details>
          <summary className="cursor-pointer text-sm text-dim underline underline-offset-4 hover:text-ink">
            고치기
          </summary>
          <TradeForm trade={t} tagOptions={tagOptions} />
          <DeleteButton id={t.id} label={`${t.base} ${when(t.entryAt)}`} />
        </details>
      </div>

      <dl className="grid grid-cols-[auto_1fr] content-start gap-x-4 gap-y-1.5 text-sm tabular-nums">
        <dt className="text-dim">진입가 → 청산가</dt>
        <dd className="text-right">
          {t.entryPrice} → {t.exitPrice ?? "–"}
        </dd>
        <dt className="text-dim">증거금</dt>
        <dd className="text-right">${t.margin}</dd>
        {t.stop !== null && (
          <>
            <dt className="text-dim">손절가</dt>
            <dd className="text-right">{t.stop}</dd>
          </>
        )}
        {r && (
          <>
            <dt className="text-dim">{t.realized == null ? "손익 (계산값)" : "손익 (실현)"}</dt>
            <dd className={`text-right font-semibold ${tone(r.pnl)}`}>
              {money(r.pnl)} ({signed(r.pnlPct)})
            </dd>
            {r.r !== null && (
              <>
                <dt className="text-dim">손절 폭 대비</dt>
                <dd className="text-right">{r.r.toFixed(1)}배</dd>
              </>
            )}
            <dt className="text-dim">보유</dt>
            <dd className="text-right">{held(r.holdMs)}</dd>
            {after && (
              <>
                <dt className="text-dim">청산 후 {after.complete ? "7일간" : "지금까지"}</dt>
                <dd className="text-right">{signed(after.extra)} 더 감</dd>
              </>
            )}
          </>
        )}
      </dl>
    </li>
  );
}

async function Journal() {
  if (!(await isAuthed())) return <LoginForm />;
  // 아래에서 현재 시각을 쓴다 (구글 토큰 만료 확인, 청산 후 7일 계산). 요청 때마다 그리게 한다
  await connection();

  let trades: Trade[];
  let seed: Seed | null;
  try {
    const [a, b] = await Promise.all([loadTrades(), loadSeed()]);
    trades = a.trades;
    seed = b.seed;
  } catch (e) {
    return (
      <p className="border-l-2 border-up bg-up/5 px-3 py-2 text-sm">
        구글 드라이브에서 기록을 불러오지 못했습니다 ({e instanceof Error ? e.message : String(e)}).
      </p>
    );
  }
  const sorted = [...trades].sort((a, b) => b.entryAt.localeCompare(a.entryAt));
  const closed = sorted.flatMap((t) => result(t) ?? []);
  const wins = closed.filter((r) => r.pnl > 0).length;
  const total = closed.reduce((a, r) => a + r.pnl, 0);

  const now = nowMs();
  const days = seed ? seedDays(seed, trades, now) : [];
  const current = days.at(-1)?.value ?? seed?.amount ?? 0;
  /** 최근 n일 수익률 (날마다의 수익률을 곱해서, 입출금은 빼고). 시작한 지 n일이 안 됐으면 시작일부터 */
  const over = (n: number) => days.slice(-n).reduce((a, d) => a * (1 + d.ret), 1) - 1;
  const overLimit = seed?.dailyLimit && over(1) <= -seed.dailyLimit ? seed.dailyLimit : null;

  // 계획을 지켰는지, 태그가 무엇인지에 따라 성적을 나눠 본다
  const done = sorted.filter((t) => result(t));
  const tagOptions = [...new Set(trades.flatMap((t) => t.tags ?? []))];
  const groups: [string, Trade[]][] = [
    ["계획대로 한 매매", done.filter((t) => t.keptPlan && t.keptStop)],
    ["계획을 어긴 매매", done.filter((t) => t.keptPlan === false || t.keptStop === false)],
    ...tagOptions.map((tag): [string, Trade[]] => [`태그: ${tag}`, done.filter((t) => t.tags?.includes(tag))]),
  ];
  const breakdown = groups.flatMap(([label, list]) => {
    if (list.length === 0) return [];
    const pnls = list.map((t) => result(t)!.pnl);
    const sum = pnls.reduce((a, b) => a + b, 0);
    return [{ label, count: list.length, win: pnls.filter((p) => p > 0).length / list.length, avg: sum / list.length, sum }];
  });
  const stats: [string, string, string][] = [
    ...(seed
      ? ([
          ["현재 시드", `$${current.toFixed(2)}`, ""],
          ["오늘", signed(over(1), 2), tone(over(1))],
          ["최근 7일", signed(over(7), 2), tone(over(7))],
          ["최근 30일", signed(over(30), 2), tone(over(30))],
        ] as [string, string, string][])
      : []),
    ...(closed.length > 0
      ? ([
          ["청산한 매매", `${closed.length}건`, ""],
          ["이긴 비율", `${Math.round((wins / closed.length) * 100)}%`, ""],
          ["누적 손익", money(total), tone(total)],
        ] as [string, string, string][])
      : []),
  ];

  return (
    <>
      {overLimit && (
        <p role="alert" className="border-l-2 border-up bg-up/5 px-3 py-2 font-semibold">
          오늘 {signed(over(1), 2)}로 하루 손실 한도 -{overLimit * 100}%를 넘겼습니다. 오늘은 그만하세요.
        </p>
      )}

      {/* 왼쪽에 시드와 수익률 요약, 오른쪽에 날마다의 시드 */}
      <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_25rem]">
        <section className="flex flex-col gap-5">
          {stats.length > 0 && (
            <dl className="flex flex-wrap gap-x-12 gap-y-5">
              {stats.map(([label, value, cls]) => (
                <div key={label} className="flex flex-col-reverse">
                  <dt className="text-sm text-dim">{label}</dt>
                  <dd className={`text-3xl font-semibold tabular-nums ${cls}`}>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {seed ? (
            <details>
              <summary className="cursor-pointer text-sm text-dim underline underline-offset-4 hover:text-ink">
                시드 · 입출금 · 손실 한도 설정 (지금은 {seed.date}에 ${seed.amount}로 시작)
              </summary>
              <SeedForm seed={seed} today={dayKey(now)} />
              <Flows flows={seed.flows ?? []} today={dayKey(now)} />
            </details>
          ) : (
            <div>
              <p className="max-w-[68ch] text-sm text-dim">
                시작 시드를 넣으면 아래 매매 기록의 손익을 더해서 날마다의 시드와 수익률을 계산합니다.
              </p>
              <SeedForm seed={null} today={dayKey(now)} />
            </div>
          )}
        </section>

        {days.length > 0 && (
          <div className="max-h-64 self-start overflow-y-auto lg:border-l lg:border-line lg:pl-12">
            <table className="w-full text-sm tabular-nums">
              <thead className="sticky top-0 bg-paper text-dim">
                <tr>
                  <th className="py-1 text-left font-normal">날짜</th>
                  <th className="py-1 text-right font-normal">시드</th>
                  <th className="py-1 text-right font-normal">손익</th>
                  <th className="py-1 text-right font-normal">수익률</th>
                </tr>
              </thead>
              <tbody>
                {days
                  .slice(-90)
                  .reverse()
                  .map((d) => (
                    <tr key={d.date} className="border-t border-line">
                      <td className="py-1">
                        {d.date.slice(5).replace("-", ".")}
                        {d.flow !== 0 && (
                          <span className="ml-2 text-dim">
                            {d.flow > 0 ? "입금" : "출금"} ${Math.abs(d.flow)}
                          </span>
                        )}
                      </td>
                      <td className="py-1 text-right">${d.value.toFixed(2)}</td>
                      <td className={`py-1 text-right ${tone(d.pnl)}`}>{d.pnl === 0 ? "–" : money(d.pnl)}</td>
                      <td className={`py-1 text-right ${tone(d.ret)}`}>{d.pnl === 0 ? "–" : signed(d.ret, 2)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 넓은 화면에서는 왼쪽에 매매 적기, 오른쪽에 계산기. 계산기는 스크롤해도 따라온다 */}
      <div className="grid gap-x-12 gap-y-10 border-t border-line pt-8 lg:grid-cols-[minmax(0,1fr)_25rem]">
        <section>
          <h2 className="font-semibold">새 매매 적기</h2>
          <TradeForm tagOptions={tagOptions} />
        </section>
        <div className="self-start lg:sticky lg:top-6 lg:border-l lg:border-line lg:pl-12">
          <SizeCalc />
        </div>
      </div>

      {breakdown.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold">나눠 본 성적</h2>
          <table className="w-full max-w-2xl text-sm tabular-nums">
            <thead className="text-dim">
              <tr>
                <th className="py-1 text-left font-normal">구분</th>
                <th className="py-1 text-right font-normal">건수</th>
                <th className="py-1 text-right font-normal">이긴 비율</th>
                <th className="py-1 text-right font-normal">평균 손익</th>
                <th className="py-1 text-right font-normal">합계</th>
              </tr>
            </thead>
            <tbody>
              {breakdown.map((g) => (
                <tr key={g.label} className="border-t border-line">
                  <td className="py-1">{g.label}</td>
                  <td className="py-1 text-right">{g.count}</td>
                  <td className="py-1 text-right">{Math.round(g.win * 100)}%</td>
                  <td className={`py-1 text-right ${tone(g.avg)}`}>{money(g.avg)}</td>
                  <td className={`py-1 text-right ${tone(g.sum)}`}>{money(g.sum)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {sorted.length === 0 ? (
        <p className="text-sm text-dim">아직 기록이 없습니다. 위에서 첫 매매를 적어 보세요.</p>
      ) : (
        <ol className="border-b border-line">
          {sorted.map((t) => (
            <TradeRow key={t.id} t={t} tagOptions={tagOptions} />
          ))}
        </ol>
      )}
    </>
  );
}

export default function JournalPage() {
  return (
    <main className="mx-auto flex w-full min-w-0 max-w-[1360px] flex-col gap-8 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">매매 기록</h1>
        <p className="max-w-[68ch] text-[15px] leading-relaxed text-dim">
          나만 보는 페이지입니다. 기록과 사진은 내 구글 드라이브의 &ldquo;alt-moa 매매기록&rdquo; 폴더에
          저장됩니다.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-dim">불러오는 중…</p>}>
        <Journal />
      </Suspense>
    </main>
  );
}
