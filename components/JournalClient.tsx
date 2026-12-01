"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser, supabaseConfigured } from "@/lib/supabase/client";
import { SETUP_SQL } from "@/lib/sql";
import { money, num } from "@/lib/format";

interface Trade {
  id: string;
  symbol: string;
  side: "long" | "short";
  setup: string | null;
  entry_price: number;
  exit_price: number | null;
  shares: number;
  stop_price: number | null;
  target_price: number | null;
  opened_at: string;
  closed_at: string | null;
  fees: number;
  score_at_entry: number | null;
  verdict_at_entry: string | null;
  note: string | null;
}

export interface JournalPrefill {
  symbol?: string;
  entry?: string;
  stop?: string;
  score?: string;
  verdict?: string;
}

const localInput = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function pnlOf(t: Trade): number | null {
  if (t.exit_price == null) return null;
  const gross = (t.exit_price - t.entry_price) * t.shares * (t.side === "short" ? -1 : 1);
  return gross - (t.fees ?? 0);
}

function rOf(t: Trade): number | null {
  if (t.exit_price == null || !t.stop_price) return null;
  const risk = Math.abs(t.entry_price - t.stop_price);
  if (risk <= 0) return null;
  const reward = (t.exit_price - t.entry_price) * (t.side === "short" ? -1 : 1);
  return reward / risk;
}

export default function JournalClient({
  prefill,
  accountSize = 10000,
  riskPct = 0.75,
}: {
  prefill: JournalPrefill;
  accountSize?: number;
  riskPct?: number;
}) {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    symbol: prefill.symbol ?? "",
    entry_price: prefill.entry ?? "",
    shares: "",
    stop_price: prefill.stop ?? "",
    target_price: "",
    opened_at: localInput(new Date()),
    note: "",
  });

  const [closing, setClosing] = useState<{ id: string; price: string } | null>(null);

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
      .from("trades")
      .select("*")
      .order("opened_at", { ascending: false })
      .limit(300);
    if (err) {
      if (err.code === "42P01") setNeedsSetup(true);
      else setError(err.message);
      setReady(true);
      return;
    }
    setTrades((data ?? []) as Trade[]);
    setReady(true);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const sb = supabaseBrowser();
    const { data } = await sb.auth.getSession();
    if (!data.session) {
      window.location.href = "/login?next=/journal";
      return;
    }
    const { error: err } = await sb.from("trades").insert({
      user_id: data.session.user.id,
      symbol: form.symbol.trim().toUpperCase(),
      side: "long",
      entry_price: Number(form.entry_price),
      shares: Number(form.shares),
      stop_price: form.stop_price ? Number(form.stop_price) : null,
      target_price: form.target_price ? Number(form.target_price) : null,
      opened_at: new Date(form.opened_at).toISOString(),
      score_at_entry: prefill.score ? Number(prefill.score) : null,
      verdict_at_entry: prefill.verdict ?? null,
      note: form.note || null,
    });
    if (err) setError(err.message);
    else {
      setForm((f) => ({ ...f, symbol: "", entry_price: "", shares: "", stop_price: "", target_price: "", note: "" }));
      await load();
    }
    setBusy(false);
  };

  const close = async () => {
    if (!closing) return;
    setBusy(true);
    const sb = supabaseBrowser();
    const { error: err } = await sb
      .from("trades")
      .update({ exit_price: Number(closing.price), closed_at: new Date().toISOString() })
      .eq("id", closing.id);
    if (err) setError(err.message);
    setClosing(null);
    await load();
    setBusy(false);
  };

  const remove = async (id: string) => {
    const sb = supabaseBrowser();
    await sb.from("trades").delete().eq("id", id);
    setTrades((t) => t.filter((x) => x.id !== id));
  };

  const budget = useMemo(() => {
    const riskBudget = (accountSize * riskPct) / 100;
    const openRisk = trades
      .filter((t) => t.exit_price == null)
      .reduce((acc, t) => {
        const stop = t.stop_price ?? t.entry_price * 0.98;
        return acc + Math.abs(t.entry_price - stop) * t.shares;
      }, 0);
    const today = new Date().toDateString();
    const realizedToday = trades
      .filter((t) => t.closed_at && new Date(t.closed_at).toDateString() === today)
      .reduce((acc, t) => acc + (pnlOf(t) ?? 0), 0);
    const openCount = trades.filter((t) => t.exit_price == null).length;
    const pct = riskBudget > 0 ? (openRisk / riskBudget) * 100 : 0;
    return { riskBudget, openRisk, realizedToday, openCount, pct };
  }, [trades, accountSize, riskPct]);

  const stats = useMemo(() => {
    const closed = trades.filter((t) => t.exit_price != null);
    const rows = closed.map((t) => ({ t, pnl: pnlOf(t) ?? 0, r: rOf(t) }));
    const wins = rows.filter((r) => r.pnl > 0);
    const losses = rows.filter((r) => r.pnl <= 0);
    const total = rows.reduce((a, r) => a + r.pnl, 0);
    const grossWin = wins.reduce((a, r) => a + r.pnl, 0);
    const grossLoss = Math.abs(losses.reduce((a, r) => a + r.pnl, 0));
    const rs = rows.map((r) => r.r).filter((r): r is number => r !== null);
    const avgR = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null;

    const buckets = [
      { label: "評分 ≥ 72", test: (r: (typeof rows)[number]) => (r.t.score_at_entry ?? 0) >= 72 },
      { label: "61 – 71", test: (r: (typeof rows)[number]) => {
          const s = r.t.score_at_entry ?? 0;
          return s >= 61 && s < 72;
        } },
      { label: "50 – 60", test: (r: (typeof rows)[number]) => {
          const s = r.t.score_at_entry ?? 0;
          return s >= 50 && s < 61;
        } },
      { label: "< 50 或無紀錄", test: (r: (typeof rows)[number]) => (r.t.score_at_entry ?? 0) < 50 },
    ].map((b) => {
      const set = rows.filter(b.test);
      const w = set.filter((r) => r.pnl > 0).length;
      const rr = set.map((r) => r.r).filter((r): r is number => r !== null);
      return {
        label: b.label,
        n: set.length,
        winRate: set.length ? (w / set.length) * 100 : null,
        avgR: rr.length ? rr.reduce((a, x) => a + x, 0) / rr.length : null,
      };
    });

    return {
      count: rows.length,
      total,
      winRate: rows.length ? (wins.length / rows.length) * 100 : null,
      avgR,
      profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
      expectancy: rows.length ? total / rows.length : null,
      buckets,
    };
  }, [trades]);

  if (!ready) {
    return <div className="card p-8 text-center text-[13px] text-[var(--color-dim2)]">載入中…</div>;
  }

  if (needsSetup) {
    return (
      <div className="card p-6">
        <h2 className="text-[15px] font-semibold text-[var(--color-warn)]">資料表未建立</h2>
        <p className="mt-2 text-[12.5px] text-[var(--color-dim)]">
          到 Supabase → SQL Editor 貼上 /setup 頁的 SQL 並執行一次即可。
        </p>
        <pre className="mt-3 max-h-[220px] overflow-auto rounded-md border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-[10.5px] text-[var(--color-dim)]">
          {SETUP_SQL.slice(0, 600)}…
        </pre>
        <a href="/setup" className="mt-3 inline-block text-[12.5px] text-[var(--color-info)] hover:underline">
          去 /setup →
        </a>
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div className="card p-8 text-center">
        <p className="text-[13px] text-[var(--color-dim)]">交易紀錄需要登入。</p>
        <a
          href="/login?next=/journal"
          className="mt-3 inline-block rounded-md bg-[var(--color-up)] px-4 py-2 text-[12.5px] font-semibold text-black"
        >
          登入 / 註冊
        </a>
      </div>
    );
  }

  const open = trades.filter((t) => t.exit_price == null);
  const closedTrades = trades.filter((t) => t.exit_price != null);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[19px] font-bold">交易紀錄</h1>
        <p className="mt-1 text-[12px] text-[var(--color-dim)]">
          記錄每一筆，系統會用你自己的結果告訴你：高評分的交易到底值不值得做。
        </p>
      </div>

      {error && (
        <p className="rounded-md bg-[var(--down-weak)] px-3 py-2 text-[12px] text-[var(--color-down)]">{error}</p>
      )}

      {/* today's risk budget */}
      <div className="card px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
            當日風險額度
          </h2>
          <span className="num text-[12px] text-[var(--color-dim)]">
            ${budget.openRisk.toFixed(0)}{" "}
            <span className="text-[var(--color-dim2)]">
              / ${budget.riskBudget.toFixed(0)}（{accountSize.toLocaleString()} × {riskPct}%）
            </span>
          </span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--color-panel2)]">
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${Math.min(100, budget.pct)}%`,
              background: budget.pct > 90 ? "var(--color-down)" : budget.pct > 50 ? "var(--color-warn)" : "var(--color-up)",
            }}
          />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11.5px]">
          <span className="text-[var(--color-dim2)]">
            持倉 <span className="num text-[var(--color-text)]">{budget.openCount}</span> 筆
          </span>
          <span className="text-[var(--color-dim2)]">
            若全部止損{" "}
            <span className="num text-[var(--color-down)]">-${budget.openRisk.toFixed(0)}</span>
          </span>
          <span className="text-[var(--color-dim2)]">
            今日已實現{" "}
            <span
              className={`num ${
                budget.realizedToday >= 0 ? "text-[var(--color-up)]" : "text-[var(--color-down)]"
              }`}
            >
              {budget.realizedToday >= 0 ? "+" : ""}
              {budget.realizedToday.toFixed(0)}
            </span>
          </span>
          {budget.pct > 90 && (
            <span className="text-[var(--color-down)]">已用盡額度 — 唔好再開新倉</span>
          )}
        </div>
        <p className="mt-2 text-[10.5px] leading-relaxed text-[var(--color-dim2)]">
          額度用「入場價與止損距離 × 股數」計。如果你冇填止損，會以入場價 −2% 估算。
        </p>
      </div>

      {/* stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { k: "已平倉", v: String(stats.count) },
          {
            k: "勝率",
            v: stats.winRate !== null ? `${stats.winRate.toFixed(0)}%` : "—",
            tone: (stats.winRate ?? 0) >= 50 ? "up" : "down",
          },
          {
            k: "平均 R",
            v: stats.avgR !== null ? `${stats.avgR.toFixed(2)}R` : "—",
            tone: (stats.avgR ?? 0) >= 0.5 ? "up" : "warn",
          },
          {
            k: "盈虧比",
            v: stats.profitFactor !== null ? num(stats.profitFactor, 2) : "—",
            tone: (stats.profitFactor ?? 0) >= 1.5 ? "up" : "warn",
          },
          {
            k: "總盈虧",
            v: money(stats.total, 2),
            tone: stats.total >= 0 ? "up" : "down",
          },
        ].map((s) => (
          <div key={s.k} className="card px-3.5 py-3">
            <div className="text-[10.5px] text-[var(--color-dim2)]">{s.k}</div>
            <div
              className={`num mt-0.5 text-[17px] font-bold ${
                s.tone === "up"
                  ? "text-[var(--color-up)]"
                  : s.tone === "down"
                    ? "text-[var(--color-down)]"
                    : s.tone === "warn"
                      ? "text-[var(--color-warn)]"
                      : ""
              }`}
            >
              {s.v}
            </div>
          </div>
        ))}
      </div>

      {stats.count > 0 && (
        <div className="card px-4 py-3">
          <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
            評分 vs 實際表現
          </h2>
          <table className="mt-2 w-full text-[12px]">
            <thead>
              <tr className="text-[10.5px] uppercase tracking-wide text-[var(--color-dim2)]">
                <th className="py-1 text-left font-medium">入場評分</th>
                <th className="py-1 text-right font-medium">筆數</th>
                <th className="py-1 text-right font-medium">勝率</th>
                <th className="py-1 text-right font-medium">平均 R</th>
              </tr>
            </thead>
            <tbody>
              {stats.buckets.map((b) => (
                <tr key={b.label} className="border-t border-[var(--line-soft)]">
                  <td className="py-1.5 text-[var(--color-dim)]">{b.label}</td>
                  <td className="num py-1.5 text-right">{b.n}</td>
                  <td className="num py-1.5 text-right">
                    {b.winRate === null ? "—" : `${b.winRate.toFixed(0)}%`}
                  </td>
                  <td
                    className={`num py-1.5 text-right ${
                      (b.avgR ?? 0) >= 0.5 ? "text-[var(--color-up)]" : "text-[var(--color-warn)]"
                    }`}
                  >
                    {b.avgR === null ? "—" : `${b.avgR.toFixed(2)}R`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[10.5px] leading-relaxed text-[var(--color-dim2)]">
            如果高評分區間的勝率與平均 R 明顯高於低評分區間，代表模型對你有效；相反就要調整參數。
          </p>
        </div>
      )}

      {/* new trade */}
      <form onSubmit={submit} className="card px-4 py-3.5">
        <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
          新增交易
        </h2>
        <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
          {[
            { k: "symbol", label: "代號", type: "text", ph: "SOFI" },
            { k: "entry_price", label: "入場價", type: "number", ph: "0.00" },
            { k: "shares", label: "股數", type: "number", ph: "100" },
            { k: "stop_price", label: "止損", type: "number", ph: "0.00" },
            { k: "target_price", label: "目標", type: "number", ph: "0.00" },
            { k: "opened_at", label: "入場時間", type: "datetime-local", ph: "" },
          ].map((f) => (
            <label key={f.k} className="block">
              <span className="text-[10.5px] text-[var(--color-dim2)]">{f.label}</span>
              <input
                required={f.k === "symbol" || f.k === "entry_price" || f.k === "shares"}
                type={f.type}
                step="any"
                placeholder={f.ph}
                value={form[f.k as keyof typeof form] as string}
                onChange={(e) => setForm({ ...form, [f.k]: e.target.value })}
                className="num mt-0.5 w-full rounded-md border border-[var(--color-line)] bg-[var(--color-panel2)] px-2 py-1.5 text-[12px] outline-none focus:border-[var(--color-line2)]"
              />
            </label>
          ))}
          <button
            disabled={busy}
            className="mt-auto rounded-md bg-[var(--color-up)] py-1.5 text-[12px] font-semibold text-black disabled:opacity-50"
          >
            {busy ? "…" : "新增"}
          </button>
        </div>
      </form>

      {/* open positions */}
      {open.length > 0 && (
        <div className="card overflow-x-auto">
          <h2 className="border-b border-[var(--color-line)] px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
            持倉中 ({open.length})
          </h2>
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-[10.5px] uppercase tracking-wide text-[var(--color-dim2)]">
                <th className="px-4 py-1.5 text-left font-medium">代號</th>
                <th className="px-2 py-1.5 text-right font-medium">入場</th>
                <th className="px-2 py-1.5 text-right font-medium">股數</th>
                <th className="px-2 py-1.5 text-right font-medium">止損</th>
                <th className="px-2 py-1.5 text-right font-medium">時間</th>
                <th className="px-2 py-1.5 text-right font-medium">平倉</th>
              </tr>
            </thead>
            <tbody>
              {open.map((t) => (
                <tr key={t.id} className="border-t border-[var(--line-soft)]">
                  <td className="px-4 py-2">
                    <a href={`/stock/${t.symbol}`} className="num font-semibold hover:text-[var(--color-info)]">
                      {t.symbol}
                    </a>
                    {t.score_at_entry != null && (
                      <span className="ml-1.5 text-[10px] text-[var(--color-dim2)]">
                        評分 {t.score_at_entry}
                      </span>
                    )}
                  </td>
                  <td className="num px-2 py-2 text-right">{money(t.entry_price)}</td>
                  <td className="num px-2 py-2 text-right">{t.shares}</td>
                  <td className="num px-2 py-2 text-right text-[var(--down-soft)]">
                    {t.stop_price ? money(t.stop_price) : "—"}
                  </td>
                  <td className="num px-2 py-2 text-right text-[var(--color-dim2)]">
                    {new Date(t.opened_at).toLocaleString("zh-HK", {
                      month: "2-digit",
                      day: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </td>
                  <td className="px-2 py-2 text-right">
                    {closing?.id === t.id ? (
                      <span className="flex items-center justify-end gap-1">
                        <input
                          autoFocus
                          value={closing.price}
                          onChange={(e) => setClosing({ id: t.id, price: e.target.value })}
                          className="num w-20 rounded border border-[var(--color-line2)] bg-[var(--color-panel2)] px-1.5 py-0.5 text-[11px] outline-none"
                          placeholder="平倉價"
                        />
                        <button onClick={close} className="text-[11px] text-[var(--color-up)]">
                          確認
                        </button>
                      </span>
                    ) : (
                      <button
                        onClick={() => setClosing({ id: t.id, price: "" })}
                        className="text-[11px] text-[var(--color-dim)] hover:text-[var(--color-text)]"
                      >
                        平倉
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* closed */}
      <div className="card overflow-x-auto">
        <h2 className="border-b border-[var(--color-line)] px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
          已平倉 ({closedTrades.length})
        </h2>
        {closedTrades.length === 0 ? (
          <p className="px-4 py-8 text-center text-[12px] text-[var(--color-dim2)]">還沒有已平倉的交易。</p>
        ) : (
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-[10.5px] uppercase tracking-wide text-[var(--color-dim2)]">
                <th className="px-4 py-1.5 text-left font-medium">代號</th>
                <th className="px-2 py-1.5 text-right font-medium">入場</th>
                <th className="px-2 py-1.5 text-right font-medium">出場</th>
                <th className="px-2 py-1.5 text-right font-medium">股數</th>
                <th className="px-2 py-1.5 text-right font-medium">R</th>
                <th className="px-2 py-1.5 text-right font-medium">盈虧</th>
                <th className="px-2 py-1.5 text-right font-medium">評分</th>
                <th className="px-2 py-1.5 text-right font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {closedTrades.map((t) => {
                const pnl = pnlOf(t) ?? 0;
                const r = rOf(t);
                return (
                  <tr key={t.id} className="border-t border-[var(--line-soft)]">
                    <td className="px-4 py-2">
                      <a href={`/stock/${t.symbol}`} className="num font-semibold hover:text-[var(--color-info)]">
                        {t.symbol}
                      </a>
                    </td>
                    <td className="num px-2 py-2 text-right">{money(t.entry_price)}</td>
                    <td className="num px-2 py-2 text-right">{money(t.exit_price)}</td>
                    <td className="num px-2 py-2 text-right text-[var(--color-dim)]">{t.shares}</td>
                    <td
                      className={`num px-2 py-2 text-right ${
                        (r ?? 0) >= 0 ? "text-[var(--color-up)]" : "text-[var(--color-down)]"
                      }`}
                    >
                      {r === null ? "—" : `${r.toFixed(2)}R`}
                    </td>
                    <td className={`num px-2 py-2 text-right ${pnl >= 0 ? "text-[var(--color-up)]" : "text-[var(--color-down)]"}`}>
                      {pnl >= 0 ? "+" : ""}
                      {money(pnl, 2)}
                    </td>
                    <td className="num px-2 py-2 text-right text-[var(--color-dim2)]">
                      {t.score_at_entry ?? "—"}
                    </td>
                    <td className="px-2 py-2 text-right">
                      <button
                        onClick={() => remove(t.id)}
                        className="text-[11px] text-[var(--color-dim2)] hover:text-[var(--color-down)]"
                      >
                        刪除
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
