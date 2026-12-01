"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser, supabaseConfigured } from "@/lib/supabase/client";
import { SETUP_SQL } from "@/lib/sql";
import { VerdictBadge, ScoreBar } from "@/components/ui";
import { money, num, compact } from "@/lib/format";

interface WatchRow {
  id: string;
  symbol: string;
  note: string | null;
  target_entry: number | null;
  stop_price: number | null;
  score: number | null;
  verdict: string | null;
  added_at: string;
}

interface LiveQuote {
  symbol: string;
  price: number;
  changePct: number;
  rvol: number | null;
  volume: number;
  quick: { score: number; verdict: string; risk: number };
}

export default function WatchlistClient() {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [rows, setRows] = useState<WatchRow[]>([]);
  const [quotes, setQuotes] = useState<Record<string, LiveQuote>>({});
  const [needsSetup, setNeedsSetup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [addSymbol, setAddSymbol] = useState("");

  const load = useCallback(async () => {
    if (!supabaseConfigured) {
      setError("Supabase 未設定（缺少 .env.local）");
      setReady(true);
      return;
    }
    const sb = supabaseBrowser();
    const { data: sessionData } = await sb.auth.getSession();
    if (!sessionData.session) {
      setSignedIn(false);
      setReady(true);
      return;
    }
    setSignedIn(true);

    const { data, error: err } = await sb
      .from("watchlist")
      .select("*")
      .order("added_at", { ascending: false });

    if (err) {
      if (err.code === "42P01") setNeedsSetup(true);
      else setError(err.message);
      setReady(true);
      return;
    }

    setRows((data ?? []) as WatchRow[]);

    const symbols = (data ?? []).map((r: WatchRow) => r.symbol);
    if (symbols.length) {
      try {
        const res = await fetch(`/api/scan?symbols=${encodeURIComponent(symbols.join(","))}`, {
          cache: "no-store",
        });
        const json = (await res.json()) as { quotes?: LiveQuote[] };
        const map: Record<string, LiveQuote> = {};
        for (const q of json.quotes ?? []) map[q.symbol] = q;
        setQuotes(map);
      } catch {
        /* live quotes are best-effort */
      }
    }
    setReady(true);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const sym = addSymbol.trim().toUpperCase();
    if (!sym) return;
    setBusy(true);
    const sb = supabaseBrowser();
    const { data } = await sb.auth.getSession();
    if (!data.session) {
      window.location.href = `/login?next=/watchlist`;
      return;
    }
    const { error: err } = await sb
      .from("watchlist")
      .upsert({ user_id: data.session.user.id, symbol: sym }, { onConflict: "user_id,symbol" });
    if (err) setError(err.message);
    setAddSymbol("");
    await load();
    setBusy(false);
  };

  const remove = async (id: string) => {
    const sb = supabaseBrowser();
    await sb.from("watchlist").delete().eq("id", id);
    setRows((r) => r.filter((x) => x.id !== id));
  };

  const stats = useMemo(() => {
    let ready = 0;
    for (const r of rows) {
      const q = quotes[r.symbol];
      if (q && q.quick.verdict !== "AVOID" && q.quick.score >= 61) ready++;
    }
    return { ready };
  }, [rows, quotes]);

  if (!ready) {
    return <div className="card p-8 text-center text-[13px] text-[var(--color-dim2)]">載入中…</div>;
  }

  if (needsSetup) {
    return (
      <div className="card p-6">
        <h2 className="text-[15px] font-semibold text-[var(--color-warn)]">資料表未建立</h2>
        <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--color-dim)]">
          請到 Supabase → SQL Editor，貼上以下 SQL 並按 Run（只需做一次）。
          完成後重新載入此頁即可。
        </p>
        <pre className="mt-3 max-h-[320px] overflow-auto rounded-md border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-[10.5px] leading-relaxed text-[var(--color-dim)]">
          {SETUP_SQL.slice(0, 1200)}…
        </pre>
        <a href="/setup" className="mt-3 inline-block text-[12.5px] text-[var(--color-info)] hover:underline">
          去 /setup 看完整 SQL 與複製按鈕 →
        </a>
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div className="card p-8 text-center">
        <p className="text-[13px] text-[var(--color-dim)]">
          觀察名單需要登入，才可以跨裝置同步。
        </p>
        <a
          href="/login?next=/watchlist"
          className="mt-3 inline-block rounded-md bg-[var(--color-up)] px-4 py-2 text-[12.5px] font-semibold text-black"
        >
          登入 / 註冊
        </a>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[19px] font-bold">觀察名單</h1>
          <p className="mt-1 text-[12px] text-[var(--color-dim)]">
            {rows.length} 隻 · 即時評分已達可買 {stats.ready} 隻
          </p>
        </div>
        <form onSubmit={add} className="flex items-center gap-2">
          <input
            value={addSymbol}
            onChange={(e) => setAddSymbol(e.target.value)}
            placeholder="加入代號"
            className="num w-28 rounded-md border border-[var(--color-line)] bg-[var(--color-panel2)] px-2.5 py-1.5 text-[12px] uppercase outline-none focus:border-[var(--color-line2)]"
          />
          <button
            disabled={busy}
            className="rounded-md border border-[var(--color-line2)] px-3 py-1.5 text-[12px] text-[var(--color-dim)] hover:text-[var(--color-text)] disabled:opacity-50"
          >
            加入
          </button>
        </form>
      </div>

      {error && (
        <p className="rounded-md bg-[var(--down-weak)] px-3 py-2 text-[12px] text-[var(--color-down)]">{error}</p>
      )}

      {rows.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="text-[13px] text-[var(--color-dim)]">觀察名單還是空的。</p>
          <a href="/" className="mt-2 inline-block text-[12.5px] text-[var(--color-info)] hover:underline">
            去掃描今日機會 →
          </a>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--color-line)] bg-[var(--color-panel2)] text-[11px] uppercase tracking-wide text-[var(--color-dim2)]">
                <th className="px-4 py-2 text-left">股票</th>
                <th className="px-2 py-2 text-right">現價</th>
                <th className="px-2 py-2 text-right">升幅</th>
                <th className="px-2 py-2 text-right">RVOL</th>
                <th className="px-2 py-2 text-left">即時評分</th>
                <th className="px-2 py-2 text-right">目標入場</th>
                <th className="px-2 py-2 text-right">止損</th>
                <th className="px-2 py-2 text-right">距入場</th>
                <th className="px-2 py-2 text-right"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const q = quotes[r.symbol];
                const dist =
                  q && r.target_entry ? ((r.target_entry - q.price) / q.price) * 100 : null;
                return (
                  <tr key={r.id} className="border-b border-[var(--line-soft)] last:border-0 hover:bg-[var(--color-panel2)]">
                    <td className="px-4 py-2.5">
                      <a href={`/stock/${r.symbol}`} className="num font-semibold hover:text-[var(--color-info)]">
                        {r.symbol}
                      </a>
                      {r.note ? (
                        <div className="max-w-[180px] truncate text-[10.5px] text-[var(--color-dim2)]">
                          {r.note}
                        </div>
                      ) : null}
                    </td>
                    <td className="num px-2 py-2.5 text-right">{q ? money(q.price) : "—"}</td>
                    <td
                      className={`num px-2 py-2.5 text-right ${
                        (q?.changePct ?? 0) >= 0 ? "text-[var(--color-up)]" : "text-[var(--color-down)]"
                      }`}
                    >
                      {q ? `${q.changePct >= 0 ? "+" : ""}${q.changePct.toFixed(2)}%` : "—"}
                    </td>
                    <td className="num px-2 py-2.5 text-right text-[var(--color-dim)]">
                      {q?.rvol ? `${q.rvol.toFixed(1)}×` : "—"}
                    </td>
                    <td className="px-2 py-2.5">
                      {q ? (
                        <div className="flex items-center gap-2">
                          <ScoreBar score={q.quick.score} width={48} />
                          <VerdictBadge verdict={q.quick.verdict as never} />
                        </div>
                      ) : (
                        <span className="text-[var(--color-dim2)]">—</span>
                      )}
                    </td>
                    <td className="num px-2 py-2.5 text-right text-[var(--color-dim)]">
                      {r.target_entry ? money(r.target_entry) : "—"}
                    </td>
                    <td className="num px-2 py-2.5 text-right text-[var(--down-soft)]">
                      {r.stop_price ? money(r.stop_price) : "—"}
                    </td>
                    <td className="num px-2 py-2.5 text-right">
                      {dist === null ? (
                        <span className="text-[var(--color-dim2)]">—</span>
                      ) : dist > 0 ? (
                        <span className="text-[var(--color-warn)]">等回調 {dist.toFixed(1)}%</span>
                      ) : (
                        <span className="text-[var(--color-up)]">已到位</span>
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <button
                        onClick={() => remove(r.id)}
                        className="text-[11px] text-[var(--color-dim2)] hover:text-[var(--color-down)]"
                      >
                        移除
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
