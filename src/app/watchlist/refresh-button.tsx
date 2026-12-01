"use client";

import { useTransition } from "react";
import { refreshWatchlist } from "./actions";

export function RefreshButton() {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => start(refreshWatchlist)}
      className="press rounded-md border border-line px-2.5 py-1 text-sm text-ink hover:bg-wash disabled:opacity-50"
    >
      {pending ? "갱신 중…" : "지금 갱신"}
    </button>
  );
}
