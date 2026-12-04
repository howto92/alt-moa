"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { DEFAULT_TAGS, EXIT_REASONS, type Flow, type Seed, type Trade } from "@/lib/trade";
import { addFlow, deleteFlow, deleteTrade, login, saveNote, saveTrade, setSeed } from "./actions";

const input = "w-full rounded-md bg-wash px-3 py-1.5 text-sm placeholder:text-dim";
const button = "press rounded-md bg-ink px-4 py-1.5 text-sm font-medium text-paper";
/** 칸 옆에 붙는 작은 버튼 */
const small = "press rounded-md border border-line px-2.5 py-1 text-sm font-normal hover:bg-wash";

export function LoginForm() {
  const [error, action, pending] = useActionState(login, null);
  return (
    <form action={action} className="flex max-w-xs flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-sm">
        비밀번호
        <input name="password" type="password" required autoFocus className={input} />
      </label>
      {error && <p className="text-sm text-up">{error}</p>}
      <button disabled={pending} className={`${button} self-start disabled:opacity-50`}>
        {pending ? "확인 중…" : "잠금 풀기"}
      </button>
    </form>
  );
}

/** 매매 전에 읽을 메모. 페이지 맨 위에 크게 보이고, "고치기"를 눌러 바꾼다 */
export function Note({ text }: { text: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <section className="flex flex-col gap-3 rounded-r-md border-l-4 border-perp bg-wash px-5 py-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-sm font-semibold text-perp">매매 전에 읽기</h2>
        {!editing && (
          <button
            type="button"
            onClick={() => {
              setDraft(text);
              setEditing(true);
            }}
            className={`${small} bg-paper`}
          >
            {text ? "고치기" : "메모 적기"}
          </button>
        )}
      </div>
      {editing ? (
        <>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={4}
            autoFocus
            aria-label="매매 전에 읽을 메모"
            placeholder={"손절가 없이는 들어가지 않는다\n하루 한도를 넘기면 그날은 끝"}
            className="block w-full resize-y rounded-md bg-paper px-3 py-2 text-[15px] placeholder:text-dim"
          />
          {error && <p className="text-sm text-up">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={async () => {
                setError(null);
                setPending(true);
                const failed = await saveNote(draft);
                setPending(false);
                if (failed) return setError(failed);
                setEditing(false);
              }}
              className={`${button} disabled:opacity-50`}
            >
              {pending ? "저장 중…" : "저장"}
            </button>
            <button type="button" onClick={() => setEditing(false)} className={`${small} bg-paper`}>
              취소
            </button>
          </div>
        </>
      ) : text ? (
        <p className="max-w-[60ch] text-xl leading-relaxed font-semibold whitespace-pre-wrap">{text}</p>
      ) : (
        <p className="text-sm text-dim">매매하기 전에 스스로에게 해 둘 말을 적어 두세요. 이 페이지를 열 때마다 맨 위에 보입니다.</p>
      )}
    </section>
  );
}

/** 시작 시드 입력. 다시 정하면 그 날짜부터 새로 계산한다 */
export function SeedForm({ seed, today }: { seed: Seed | null; today: string }) {
  const [error, action, pending] = useActionState(setSeed, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3 py-3">
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="text-dim">시작 시드 (USDT)</span>
        <input name="amount" inputMode="decimal" required defaultValue={seed?.amount} className={`${input} w-36`} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="text-dim">시작일</span>
        <input name="date" type="date" required defaultValue={seed?.date ?? today} className={input} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="text-dim">하루 손실 한도 (%, 비워도 됨)</span>
        <input
          name="dailyLimit"
          inputMode="decimal"
          placeholder="3"
          defaultValue={seed?.dailyLimit ? seed.dailyLimit * 100 : ""}
          className={`${input} w-36`}
        />
      </label>
      <button disabled={pending} className={`${button} disabled:opacity-50`}>
        {pending ? "저장 중…" : "저장"}
      </button>
      {error && <p className="w-full text-sm text-up">{error}</p>}
    </form>
  );
}

/** 입출금 적기와 적어 둔 목록 */
export function Flows({ flows, today }: { flows: Flow[]; today: string }) {
  const [error, action, pending] = useActionState(addFlow, null);
  return (
    <div className="flex flex-col gap-2 text-sm">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-dim">입출금</span>
          <select name="kind" className={input}>
            <option value="in">입금</option>
            <option value="out">출금</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-dim">금액 (USDT)</span>
          <input name="amount" inputMode="decimal" required className={`${input} w-36`} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-dim">날짜</span>
          <input name="date" type="date" required defaultValue={today} className={input} />
        </label>
        <button disabled={pending} className={`${button} disabled:opacity-50`}>
          {pending ? "저장 중…" : "입출금 적기"}
        </button>
        {error && <p className="w-full text-up">{error}</p>}
      </form>
      {flows.length > 0 && (
        <ul className="tabular-nums">
          {flows.map((f, i) => (
            <li key={i} className="flex gap-3 py-0.5">
              <span className="text-dim">{f.date}</span>
              <span>
                {f.amount > 0 ? "입금" : "출금"} ${Math.abs(f.amount)}
              </span>
              <button
                type="button"
                onClick={() => deleteFlow(i, f.date, f.amount)}
                className={`${small} py-0 text-dim hover:text-up`}
              >
                지우기
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const positive = (s: string) => (Number(s) > 0 ? Number(s) : null);
const usdt = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
/** 코인 개수. 열 수 있는 양을 넘기지 않도록 유효 숫자 4자리에서 내린다 */
const amount = (v: number) => {
  const unit = 10 ** (Math.floor(Math.log10(v)) - 3);
  return Number((Math.floor(v / unit) * unit).toPrecision(4));
};
const LEVERAGES = [2, 3, 5, 10, 20, 25, 50, 75, 100];

/** 최대 손실, 진입가, 손절가를 넣으면 배율별로 증거금을 얼마 넣어야 하는지 알려준다 */
export function SizeCalc() {
  const [v, setV] = useState({ base: "BTC", balance: "", loss: "50", entry: "", stop: "" });
  // 바이낸스 선물 현재가. 2초마다 다시 읽는다
  // undefined 는 아직 한 번도 못 읽은 상태, null 은 읽기 실패
  const [live, setLive] = useState<{ base: string; price: number } | null | undefined>(undefined);
  const base = v.base.trim().toUpperCase();
  useEffect(() => {
    if (!base) return;
    let stopped = false;
    const read = async () => {
      // 다른 탭을 보고 있을 때는 쉰다
      if (document.hidden) return;
      try {
        const res = await fetch(`https://fapi.binance.com/fapi/v1/ticker/price?symbol=${base}USDT`);
        const price = res.ok ? Number((await res.json()).price) : 0;
        if (!stopped) setLive(price > 0 ? { base, price } : null);
      } catch {
        if (!stopped) setLive(null);
      }
    };
    read();
    const timer = setInterval(read, 2000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [base]);
  const price = live?.base === base ? live.price : null;
  const balance = positive(v.balance);

  const loss = positive(v.loss);
  const entry = positive(v.entry);
  const stop = positive(v.stop);
  const ready = loss && entry && stop && entry !== stop;
  // 손절 폭 (진입가 대비 비율)
  const dist = ready ? Math.abs(entry - stop) / entry : 0;
  const size = ready ? loss / dist : 0;
  // 격리 기준으로 대략 1/배율만큼 반대로 가면 강제 청산된다
  // 손절 폭을 모르면 배율을 전부 보여준다
  const levs = ready ? LEVERAGES.filter((lev) => 1 / lev > dist) : LEVERAGES;
  // 손절가에서 최대 손실만큼만 잃는 개수
  const qty = ready ? size / entry : null;
  // 가진 돈으로 열 수 있는 최대 개수는 현재가 기준
  const maxQty = (lev: number) => (balance && price ? (balance * lev) / price : null);

  const field = (key: keyof typeof v, label: React.ReactNode) => (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="text-dim">{label}</span>
      <input
        inputMode={key === "base" ? "text" : "decimal"}
        value={v[key]}
        onChange={(e) => setV({ ...v, [key]: e.target.value })}
        className={`${input} ${key === "base" ? "uppercase" : ""}`}
      />
    </label>
  );

  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-semibold">진입 크기 계산기</h2>
      <p className="flex flex-wrap items-baseline gap-x-3">
        <span className="text-3xl font-semibold tabular-nums">{price ? price.toLocaleString("en-US") : "–"}</span>
        <span className="text-sm text-dim">
          {price
            ? `${base} 현재가 (바이낸스 선물, 2초마다 갱신)`
            : live === undefined
              ? "가격을 불러오는 중…"
              : `${base || "코인"} 가격을 불러오지 못했습니다`}
        </span>
        {price && (
          <button
            type="button"
            onClick={() => setV({ ...v, entry: String(price) })}
            className={small}
          >
            진입가에 넣기
          </button>
        )}
      </p>
      <div className="grid max-w-3xl grid-cols-2 gap-4 sm:grid-cols-5 lg:grid-cols-2">
        {field("base", "코인")}
        {field("balance", "가진 돈 (USDT)")}
        {field("loss", "최대 손실 (USDT)")}
        {field("entry", "진입가")}
        {field("stop", "손절가")}
      </div>

      {qty && ready && (
        <p className="text-sm">
          {stop < entry ? "롱" : "숏"}, 손절 폭 {(dist * 100).toFixed(2)}%.{" "}
          <strong className="text-base font-semibold tabular-nums">
            {amount(qty)} {base}
          </strong>{" "}
          ({usdt(size)} USDT어치)를 열면 손절가에서 {usdt(loss)} USDT를 잃습니다.{" "}
          <button
            type="button"
            onClick={() => {
              // 새 매매 폼의 코인, 방향, 진입가, 손절가 칸을 채운다
              const form = document.getElementById("new-trade");
              if (!(form instanceof HTMLFormElement)) return;
              const fill = { base, side: stop < entry ? "long" : "short", entryPrice: v.entry, stop: v.stop };
              for (const [name, value] of Object.entries(fill)) {
                const el = form.elements.namedItem(name);
                if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) el.value = value;
              }
              form.scrollIntoView({ behavior: "smooth", block: "nearest" });
            }}
            className={`${small} ml-1`}
          >
            기록 폼에 넣기
          </button>
        </p>
      )}

      {(ready || (balance && price)) && (
        <table className="w-fit text-sm tabular-nums">
          <thead>
            <tr className="text-left text-dim">
              <th className="pr-10 font-normal">배율</th>
              {balance && price && <th className="pr-10 text-right font-normal">최대 개수</th>}
              {qty && <th className="text-right font-normal">{amount(qty)}개 증거금</th>}
            </tr>
          </thead>
          <tbody>
            {levs.map((lev) => {
              const max = maxQty(lev);
              return (
                <tr key={lev} className="border-t border-line">
                  <td className="py-1 pr-10">{lev}배</td>
                  {max !== null && (
                    <td className="py-1 pr-10 text-right">
                      {amount(max)} {base}
                    </td>
                  )}
                  {qty && (
                    <td className="py-1 text-right">
                      {usdt(size / lev)} USDT
                      {max !== null && max < qty && <span className="ml-2 text-up">돈이 모자람</span>}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <p className="max-w-[68ch] text-sm text-dim">
        {ready
          ? `어느 배율을 골라도 손실은 같습니다. 약 ${Math.floor(1 / dist)}배부터는 손절가에 닿기 전에 강제 청산되므로 뺐습니다. `
          : "가진 돈을 넣으면 배율별 최대 개수가, 진입가와 손절가를 넣으면 열어야 할 개수가 나옵니다. "}
        수수료와 펀딩은 계산에 넣지 않아서, 실제로 열 수 있는 개수는 조금 적습니다.
      </p>
    </section>
  );
}

/** ISO 시각 → 입력칸 값 (한국 시간) */
const toInput = (iso: string | null) =>
  iso ? new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 16) : "";

/** 일시 입력칸. "지금"을 누르면 현재 시각이 들어간다 */
function DateField({ label, name, defaultValue }: { label: string; name: string; defaultValue: string }) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <span className="flex items-center justify-between">
        <label htmlFor={id} className="text-dim">
          {label}
        </label>
        <button
          type="button"
          onClick={() => {
            if (ref.current) ref.current.value = toInput(new Date().toISOString());
          }}
          className={`${small} -my-1 px-2 py-0 text-xs`}
        >
          지금
        </button>
      </span>
      <input id={id} ref={ref} name={name} type="datetime-local" required defaultValue={defaultValue} className={input} />
    </div>
  );
}

const images = (files: FileList) => [...files].filter((f) => f.type.startsWith("image/"));

/** 사진을 화면 가득 크게 본다. 아무 데나 누르거나 Esc 로 닫고, 여러 장이면 좌우 화살표로 넘긴다 */
function Lightbox({
  ids,
  index,
  onMove,
  onClose,
}: {
  ids: string[];
  index: number;
  onMove: (index: number) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const move = (step: number) => onMove((index + step + ids.length) % ids.length);
  const arrow = "press absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-2xl text-white hover:bg-white/30";
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={onClose}
      onKeyDown={(e) => {
        if (ids.length < 2) return;
        if (e.key === "ArrowLeft") move(-1);
        if (e.key === "ArrowRight") move(1);
      }}
      className="fixed inset-0 m-0 grid h-dvh max-h-none w-dvw max-w-none place-items-center bg-black/85 backdrop:bg-transparent"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/api/journal/image/${ids[index]}`}
        alt="근거 사진"
        className="max-h-[calc(100dvh-2rem)] max-w-[calc(100dvw-2rem)] object-contain"
      />
      {ids.length > 1 && (
        <>
          <button
            type="button"
            aria-label="이전 사진"
            onClick={(e) => {
              e.stopPropagation();
              move(-1);
            }}
            className={`${arrow} left-4`}
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="다음 사진"
            onClick={(e) => {
              e.stopPropagation();
              move(1);
            }}
            className={`${arrow} right-4`}
          >
            ›
          </button>
          <span className="absolute bottom-4 text-sm text-white tabular-nums">
            {index + 1} / {ids.length}
          </span>
        </>
      )}
      <button
        type="button"
        aria-label="닫기"
        className="press absolute top-4 right-4 grid size-11 place-items-center rounded-full bg-white/15 text-2xl text-white hover:bg-white/30"
      >
        ×
      </button>
    </dialog>
  );
}

/** 적어 둔 기록의 사진들. 누르면 크게 보인다 */
export function Photos({ ids }: { ids: string[] }) {
  const [open, setOpen] = useState<number | null>(null);
  if (ids.length === 0) return null;
  return (
    <>
      <ul className="flex flex-wrap gap-2">
        {ids.map((id, i) => (
          <li key={id}>
            <button type="button" onClick={() => setOpen(i)} className="press block cursor-zoom-in">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/journal/image/${id}`} alt="근거 사진 크게 보기" loading="lazy" className="h-24 rounded-sm" />
            </button>
          </li>
        ))}
      </ul>
      {open !== null && <Lightbox ids={ids} index={open} onMove={setOpen} onClose={() => setOpen(null)} />}
    </>
  );
}

/** 글 쓰는 칸과 사진 넣는 칸. 사진은 붙여넣거나(Ctrl+V) 끌어다 놓거나 골라서 넣는다 */
function Compose({
  label,
  textName,
  imagesName,
  text,
  initial,
}: {
  label: string;
  textName: string;
  imagesName: string;
  text: string;
  initial: string[];
}) {
  const id = useId();
  const [ids, setIds] = useState(initial);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const add = async (files: File[]) => {
    setError(null);
    for (const file of files) {
      setBusy((n) => n + 1);
      try {
        const body = new FormData();
        body.set("file", file);
        const res = await fetch("/api/journal/image", { method: "POST", body });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? `올리기 실패 (${res.status})`);
        setIds((prev) => [...prev, json.id]);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy((n) => n - 1);
      }
    }
  };

  return (
    <div
      onPaste={(e) => {
        const files = images(e.clipboardData.files);
        if (files.length === 0) return;
        e.preventDefault();
        add(files);
      }}
      className="col-span-2 flex flex-col gap-4 text-sm md:col-span-4"
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-dim">
          {label}
        </label>
        <textarea
          id={id}
          name={textName}
          rows={5}
          defaultValue={text}
          className="block w-full resize-y rounded-md bg-wash px-3 py-2 placeholder:text-dim"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-dim">차트 사진 {ids.length > 0 && `(${ids.length}장)`}</span>
        {ids.map((imageId) => (
          <input key={imageId} type="hidden" name={imagesName} value={imageId} />
        ))}
        <div
          tabIndex={0}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            add(images(e.dataTransfer.files));
          }}
          className="flex flex-col gap-3 rounded-md border border-dashed border-line p-3 focus-visible:border-ink"
        >
        {ids.length > 0 && (
          <ul className="flex flex-wrap gap-3">
            {ids.map((imageId, i) => (
              <li key={imageId} className="relative">
                <button type="button" onClick={() => setOpen(i)} className="press block cursor-zoom-in">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/journal/image/${imageId}`} alt="사진 크게 보기" className="h-32 rounded-sm" />
                </button>
                <button
                  type="button"
                  onClick={() => setIds((prev) => prev.filter((x) => x !== imageId))}
                  aria-label="사진 빼기"
                  className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-ink text-xs text-paper"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-dim">
          <label className={`${small} cursor-pointer text-ink focus-within:outline-2`}>
            사진 고르기
            <input
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              onChange={(e) => {
                if (e.target.files) add(images(e.target.files));
                e.target.value = "";
              }}
            />
          </label>
          <span>붙여넣기(Ctrl+V)나 끌어다 놓기도 됩니다</span>
          {busy > 0 && <span>올리는 중…</span>}
          {error && <span className="text-up">{error}</span>}
        </div>
        </div>
      </div>
      {open !== null && <Lightbox ids={ids} index={open} onMove={setOpen} onClose={() => setOpen(null)} />}
    </div>
  );
}

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="flex flex-col gap-1.5 text-sm">
    <span className="text-dim">{label}</span>
    {children}
  </label>
);

/** 셋업 태그. 쉼표로 나눠 직접 쓰거나 아래 후보를 눌러 넣고 뺀다 */
function TagInput({ initial, options }: { initial: string[]; options: string[] }) {
  const [value, setValue] = useState(initial.join(", "));
  const tags = value.split(",").map((s) => s.trim()).filter(Boolean);
  return (
    <div className="col-span-2 flex flex-col gap-1.5 text-sm">
      <label className="flex flex-col gap-1.5">
        <span className="text-dim">셋업 태그 (쉼표로 나눔)</span>
        <input name="tags" value={value} onChange={(e) => setValue(e.target.value)} className={input} />
      </label>
      <span className="flex flex-wrap gap-1.5">
        {options.map((tag) => {
          const on = tags.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              onClick={() => setValue((on ? tags.filter((t) => t !== tag) : [...tags, tag]).join(", "))}
              aria-pressed={on}
              className={`press rounded-full border px-3 py-0.5 ${
                on ? "border-ink bg-ink text-paper" : "border-line text-dim hover:bg-wash hover:text-ink"
              }`}
            >
              {tag}
            </button>
          );
        })}
      </span>
    </div>
  );
}

/** 새 매매 입력(trade 없음) 또는 기존 매매 수정. 청산한 뒤에 진입과 청산을 한꺼번에 적는다 */
export function TradeForm({ trade, tagOptions = [] }: { trade?: Trade; tagOptions?: string[] }) {
  const ref = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // 저장한 뒤 사진 칸까지 비우려고 폼을 새로 만든다
  const [round, setRound] = useState(0);

  return (
    <form
      key={round}
      ref={ref}
      id={trade ? undefined : "new-trade"}
      // action 으로 넘기면 저장에 실패했을 때도 적은 내용이 지워져서 직접 보낸다
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        setPending(true);
        const failed = await saveTrade(new FormData(e.currentTarget));
        setPending(false);
        if (failed) return setError(failed);
        if (!trade) setRound((n) => n + 1);
        ref.current?.closest("details")?.removeAttribute("open");
      }}
      className="flex flex-col gap-5 py-4"
    >
      {trade && <input type="hidden" name="id" value={trade.id} />}

      <fieldset className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-4">
        <legend className="mb-3 font-semibold">진입</legend>
        <Field label="코인">
          <input
            name="base"
            required
            list="majors"
            defaultValue={trade?.base}
            placeholder="BTC"
            className={`${input} uppercase`}
          />
          <datalist id="majors">
            <option value="BTC" />
            <option value="ETH" />
            <option value="SOL" />
          </datalist>
        </Field>
        <Field label="방향">
          <select name="side" defaultValue={trade?.side ?? "long"} className={input}>
            <option value="long">롱</option>
            <option value="short">숏</option>
          </select>
        </Field>
        <DateField label="진입일시" name="entryAt" defaultValue={toInput(trade?.entryAt ?? null)} />
        <Field label="진입가">
          <input name="entryPrice" inputMode="decimal" required defaultValue={trade?.entryPrice} className={input} />
        </Field>
        <Field label="레버리지 (배)">
          <input name="leverage" inputMode="decimal" required defaultValue={trade?.leverage} className={input} />
        </Field>
        <Field label="증거금 (USDT)">
          <input name="margin" inputMode="decimal" required defaultValue={trade?.margin} className={input} />
        </Field>
        <Field label="손절가 (정했다면)">
          <input name="stop" inputMode="decimal" defaultValue={trade?.stop ?? ""} className={input} />
        </Field>
      </fieldset>

      <fieldset className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-4">
        <legend className="mb-3 font-semibold">청산</legend>
        <DateField
          label="청산일시"
          name="exitAt"
          defaultValue={toInput(trade ? trade.exitAt : new Date().toISOString())}
        />
        <Field label="청산가">
          <input name="exitPrice" inputMode="decimal" required defaultValue={trade?.exitPrice ?? ""} className={input} />
        </Field>
        <Field label="청산 이유">
          <select name="exitReason" defaultValue={trade?.exitReason ?? ""} className={input}>
            <option value="">고르기</option>
            {EXIT_REASONS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </Field>
        <Field label="실현손익 (USDT, 손실은 -)">
          <input
            name="realized"
            inputMode="text"
            placeholder="거래소에 찍힌 값"
            defaultValue={trade?.realized ?? ""}
            className={input}
          />
        </Field>
      </fieldset>

      <fieldset className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-4">
        <legend className="mb-3 font-semibold">매매 근거</legend>
        <TagInput initial={trade?.tags ?? []} options={[...new Set([...DEFAULT_TAGS, ...tagOptions])]} />
        <div className="col-span-2 flex flex-col justify-center gap-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="keptPlan" defaultChecked={trade?.keptPlan} />
            계획한 자리에서 들어갔다
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="keptStop" defaultChecked={trade?.keptStop} />
            손절가를 지켰다 (옮기거나 무시하지 않았다)
          </label>
        </div>
        {/* 예전에 청산 메모·사진을 따로 적은 기록은 고칠 때 여기로 합친다 */}
        <Compose
          label="왜 들어갔고 왜 나왔는지"
          textName="reason"
          imagesName="entryImages"
          text={[trade?.reason, trade?.exitNote].filter(Boolean).join("\n\n")}
          initial={[...(trade?.entryImages ?? []), ...(trade?.exitImages ?? [])]}
        />
      </fieldset>

      {error && <p className="text-sm text-up">{error}</p>}
      <button disabled={pending} className={`${button} self-start disabled:opacity-50`}>
        {pending ? "저장 중…" : trade ? "고친 내용 저장" : "기록 저장"}
      </button>
    </form>
  );
}

export function DeleteButton({ id, label }: { id: string; label: string }) {
  const [pending, setPending] = useState(false);
  return (
    <button
      disabled={pending}
      onClick={async () => {
        if (!confirm(`${label} 기록을 지울까요? 사진도 함께 지워지고 되돌릴 수 없습니다.`)) return;
        setPending(true);
        try {
          await deleteTrade(id);
        } finally {
          setPending(false);
        }
      }}
      className={`${small} text-dim hover:text-up disabled:opacity-50`}
    >
      {pending ? "지우는 중…" : "기록 지우기"}
    </button>
  );
}
