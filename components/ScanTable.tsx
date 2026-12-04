"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ScanRow } from "@/lib/scan";
import { ScoreBar, VerdictBadge, Delta } from "@/components/ui";
import { SETUP_LABEL, compact, money, num } from "@/lib/format";
import { useLiveTape } from "@/components/LiveTapeContext";
import { useSyncExternalStore } from "react";
import {
  detectPumpFade,
  getSpark,
  getSparkVersion,
  hasSpark,
  loadSpark,
  subscribeSpark,
} from "@/lib/spark-store";
import RowSpark from "@/components/RowSpark";
import FactorMatrix from "@/components/FactorMatrix";
import WatchlistButton from "@/components/WatchlistButton";

type SortKey = "score" | "changePct" | "rvol" | "volume" | "pullback" | "risk" | "float" | "weekly";

function RiskPips({ risk }: { risk: number }) {
  const color = risk >= 4 ? "var(--color-down)" : risk === 3 ? "var(--color-warn)" : "var(--color-up)";
  return (
    <div className="flex items-center gap-1" title={`風險 ${risk}/5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          className="h-1 w-2.5 rounded-sm"
          style={{ background: i <= risk ? color : "var(--color-line)" }}
        />
      ))}
    </div>
  );
}

export default function ScanTable({
  rows,
  mode = "session",
  pumpFade = false,
  spy = null,
  session = "closed",
}: {
  rows: ScanRow[];
  mode?: "session" | "premarket" | "pullback";
  spy?: number | null;
  /** pre-market quotes: change *is* the pre-market move before the open */
  session?: "pre" | "open" | "post" | "closed";
  /** show the adjustable lookback for the 暴升回吐 screen */
  pumpFade?: boolean;
}) {
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({
    key: "score",
    dir: "desc",
  });
  const [q, setQ] = useState("");
  const [onlyBuy, setOnlyBuy] = useState(false);
  const tape = useLiveTape();
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The pump-fade screen has to know every candidate before it can filter, so
  // load the daily series for the first rows up front instead of waiting for
  // each one to scroll into view.
  useEffect(() => {
    if (!pumpFade) return;
    const PRELOAD = 20;
    rows.slice(0, PRELOAD).forEach((r) => {
      if (!hasSpark(r.symbol)) void loadSpark(r.symbol, r.exchange);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pumpFade, rows]);

  /** Streaming price wins over the snapshot for display purposes only. */
  const liveMidPrice = (r: ScanRow): number | null => {
    const t = tape[r.symbol];
    if (!t) return null;
    if (t.bid && t.ask && t.bid > 0 && t.ask > 0) return (t.bid + t.ask) / 2;
    return t.price > 0 ? t.price : null;
  };
  const livePrice = (r: ScanRow) => liveMidPrice(r) ?? tape[r.symbol]?.price ?? r.price;
  const liveChange = (r: ScanRow) => {
    const mid = liveMidPrice(r);
    // The pre-market gap is measured against the LAST REGULAR CLOSE (r.price),
    // not against r.prevClose — that one is the close before the last session,
    // so using it shows yesterday's move instead of the overnight gap.
    if (mid !== null && r.price > 0) return ((mid - r.price) / r.price) * 100;
    return tape[r.symbol]?.changePct ?? (mode === "premarket" ? (r.premarketChangePct ?? r.changePct) : r.changePct);
  };
  const livePullback = (r: ScanRow) =>
    r.dayHigh && r.dayHigh > 0 ? ((r.dayHigh - livePrice(r)) / r.dayHigh) * 100 : r.pullbackPct;

  const primaryChange = (r: ScanRow) =>
    mode === "premarket" ? (r.premarketChangePct ?? r.changePct) : r.changePct;

  /**
   * Progressive verification: the page renders instantly from the snapshot,
   * then the top few rows are re-scored with real 5-minute bars. Each check is
   * its own request, which matters because TradingView only allows one chart
   * session per serverless invocation.
   */
  const [verified, setVerified] = useState<
    Record<string, { score: number; verdict: string; setup: string }>
  >({});
  const [verifying, setVerifying] = useState<Record<string, boolean>>({});
  /** flips once the whole shortlist has been checked, triggering one re-sort */
  const [settled, setSettled] = useState(false);
  const [fadeWindow, setFadeWindow] = useState(3);
  const [minPump, setMinPump] = useState(80);
  const [onlyMatched, setOnlyMatched] = useState(false);
  const [viewMode, setViewMode] = useState<"table" | "matrix">("table");
  const sparkV = useSyncExternalStore(subscribeSpark, getSparkVersion, getSparkVersion);

  /** last regular close implied by the snapshot's own price/change pair */
  const lastRegularClose = (r: ScanRow): number | null => {
    if (!r.price || r.price <= 0 || r.changePct === null) return null;
    const base = r.price / (1 + r.changePct / 100);
    return base > 0 ? base : null;
  };

  const premarketLive = (r: ScanRow) => {
    const mid = liveMidPrice(r);
    const base = lastRegularClose(r);
    if (mid === null || base === null) return null;
    return ((mid - base) / base) * 100;
  };

  /** Gapper quality: gap size + pre-market volume + float tiering */
  const gapTier = (r: ScanRow) => {
    const g = r.premarketChangePct ?? (session === "pre" ? r.changePct : null);
    if (g === null) return null;
    const vol = r.premarketVolume;
    const fl = r.floatShares;
    if (g < -5) return { l: "倒水", c: "var(--color-down)", t: "盤前倒水超過 5% — 跳空向下，唔係我哋狩獵嘅形態" };
    if (g > 30) return { l: "追高", c: "var(--color-down)", t: "盤前已升 30%+ — 開市追入風險極高" };
    if (g >= 3 && vol !== null && vol >= 500_000 && fl !== null && fl >= 1e7 && fl <= 2e8)
      return { l: "A", c: "var(--color-up)", t: `A 級：盤前 ${g.toFixed(1)}%、量 ${compact(vol)}、流通 ${compact(fl)} — 最理想嘅 gap 形態` };
    if (g >= 3 && vol !== null && vol >= 100_000)
      return { l: "B", c: "var(--color-warn)", t: `B 級：盤前 ${g.toFixed(1)}%、量 ${compact(vol)} — 可以留意，量再放大先追` };
    return { l: "C", c: "var(--color-dim2)", t: "C 級：盤前量不足或升幅普通 — 觀望" };
  };

  const matchesFade = (r: ScanRow) =>
    Boolean(
      detectPumpFade(getSpark(r.symbol)?.daily, tape[r.symbol]?.price ?? null, fadeWindow, minPump)
        ?.matched,
    );
  const checkedCount = rows.filter((r) => hasSpark(r.symbol)).length;
  const matchedCount = rows.filter(matchesFade).length;
  const started = useRef<Set<string>>(new Set());

  useEffect(() => {
    const targets = rows
      .slice(0, 6)
      .map((r) => r.symbol)
      .filter((s) => !started.current.has(s));
    if (!targets.length) return;
    targets.forEach((s) => started.current.add(s));

    // Deliberately no cleanup: React StrictMode mounts, unmounts and remounts
    // effects in development, and cancelling here left the first request in
    // flight forever because the symbols were already marked as started.
    (async () => {
      for (const sym of targets) {
        setVerifying((v) => ({ ...v, [sym]: true }));
        try {
          const res = await fetch(`/api/analyze/${encodeURIComponent(sym)}`, { cache: "no-store" });
          if (res.ok) {
            const a = (await res.json()) as { score: number; verdict: string; setup: string };
            setVerified((v) => ({ ...v, [sym]: { score: a.score, verdict: a.verdict, setup: a.setup } }));
          }
        } catch {
          /* keep the snapshot score */
        }
        setVerifying((v) => {
          const n = { ...v };
          delete n[sym];
          return n;
        });
      }
      setSettled(true);
    })();
  }, [rows]);

  const finalScore = (r: ScanRow) => verified[r.symbol]?.score ?? r.quick.score;
  const finalVerdict = (r: ScanRow) => (verified[r.symbol]?.verdict ?? r.quick.verdict) as never;
  const finalSetup = (r: ScanRow) => verified[r.symbol]?.setup ?? r.quick.setup;
  const isVerified = (r: ScanRow) => Boolean(verified[r.symbol]);
  const isVerifying = (r: ScanRow) => Boolean(verifying[r.symbol]);

  // Still-verifying rows keep their snapshot rank; once the batch lands the
  // list re-sorts once, so the final order always matches the numbers shown.
  const basis = settled ? verified : null;

  const view = useMemo(() => {
    const filtered = rows.filter((r) => {
      const text = `${r.symbol} ${r.name}`.toLowerCase();
      if (q && !text.includes(q.toLowerCase())) return false;
      if (pumpFade && onlyMatched && !matchesFade(r)) return false;
      const v = basis?.[r.symbol]?.verdict ?? r.quick.verdict;
      if (onlyBuy && v !== "STRONG_BUY" && v !== "BUY") return false;
      return true;
    });
    const get = (r: ScanRow): number => {
      switch (sort.key) {
        case "score":
          return basis?.[r.symbol]?.score ?? r.quick.score;
        case "changePct":
          return mode === "premarket" ? (r.premarketChangePct ?? r.changePct) : r.changePct;
        case "rvol":
          return r.rvol ?? 0;
        case "volume":
          return r.volume;
        case "pullback":
          return r.pullbackPct ?? 999;
        case "risk":
          return r.quick.risk;
        case "float":
          return r.floatShares ?? r.totalShares ?? Number.MAX_SAFE_INTEGER;
        case "weekly":
          return r.perfWeek ?? 0;
      }
    };
    return [...filtered].sort((a, b) => (sort.dir === "asc" ? get(a) - get(b) : get(b) - get(a)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, q, onlyBuy, sort, mode, basis, pumpFade, onlyMatched, fadeWindow, minPump, sparkV]);

  const head = (key: SortKey, label: string, align = "right") => {
    const active = sort.key === key;
    return (
      <button
        onClick={() => setSort({ key, dir: active && sort.dir === "desc" ? "asc" : "desc" })}
        className={`group inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium uppercase tracking-wide transition-colors ${
          align === "right" ? "justify-end" : "justify-start"
        } ${active ? "text-[var(--color-text)]" : "text-[var(--color-dim2)] hover:text-[var(--color-dim)]"}`}
      >
        {label}
        <span className={`text-[9px] ${active ? "opacity-100" : "opacity-0 group-hover:opacity-50"}`}>
          {active && sort.dir === "asc" ? "▲" : "▼"}
        </span>
      </button>
    );
  };

  return (
    <div className="card overflow-hidden">
      {pumpFade && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--color-line)] bg-[var(--color-panel2)] px-3.5 py-2">
          <span className="text-[11px] text-[var(--color-dim2)]">觀察期</span>
          <div className="flex overflow-hidden rounded border border-[var(--color-line)]">
            {[3, 5, 10].map((n) => (
              <button
                key={n}
                onClick={() => setFadeWindow(n)}
                className={`px-2 py-0.5 text-[11px] ${
                  fadeWindow === n ? "bg-[var(--down-weak)] text-[var(--down-soft)]" : "text-[var(--color-dim2)] hover:text-[var(--color-dim)]"
                }`}
              >
                {n}日
              </button>
            ))}
          </div>

          <span className="text-[11px] text-[var(--color-dim2)]">最低升幅</span>
          <div className="flex overflow-hidden rounded border border-[var(--color-line)]">
            {[50, 80, 150].map((n) => (
              <button
                key={n}
                onClick={() => setMinPump(n)}
                className={`px-2 py-0.5 text-[11px] ${
                  minPump === n ? "bg-[var(--down-weak)] text-[var(--down-soft)]" : "text-[var(--color-dim2)] hover:text-[var(--color-dim)]"
                }`}
              >
                {n}%
              </button>
            ))}
          </div>

          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--color-dim)]">
            <input
              type="checkbox"
              checked={onlyMatched}
              onChange={(e) => setOnlyMatched(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--color-down)]"
            />
            只看符合
          </label>

          <span className="num text-[10.5px] text-[var(--color-dim2)]">
            已檢查 {checkedCount}/{Math.min(rows.length, 20)} · 符合{" "}
            <span className={matchedCount ? "font-semibold text-[var(--color-down)]" : ""}>
              {matchedCount}
            </span>{" "}
            隻
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--color-line)] px-3.5 py-1.5">
        <input
          ref={searchRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜尋代號或公司名…  ( / )"
          className="w-40 rounded-md border border-[var(--color-line)] bg-[var(--color-panel2)] px-2.5 py-1.5 text-[12px] text-[var(--color-text)] outline-none placeholder:text-[var(--color-dim2)] focus:border-[var(--color-line2)] sm:w-44"
        />
        <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[var(--color-dim)]">
          <input
            type="checkbox"
            checked={onlyBuy}
            onChange={(e) => setOnlyBuy(e.target.checked)}
            className="h-3.5 w-3.5 accent-[var(--color-up)]"
          />
          只看可買入
        </label>

        <div className="ml-auto flex overflow-hidden rounded border border-[var(--color-line)] font-mono text-[10.5px]">
          {(["table", "matrix"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setViewMode(v)}
              className={`px-2 py-0.5 ${
                viewMode === v
                  ? "bg-[var(--accent-weak)] text-[var(--color-up)]"
                  : "text-[var(--color-dim2)] hover:text-[var(--color-dim)]"
              }`}
            >
              {v === "table" ? "表格" : "因子矩陣"}
            </button>
          ))}
        </div>

        <span className="text-[11.5px] text-[var(--color-dim2)]">
          {view.length} / {rows.length} 隻
        </span>
      </div>

      {viewMode === "matrix" ? (
        <FactorMatrix rows={view} spy={spy} />
      ) : (
        <>
      {/* ── mobile cards ─────────────────────────────────────── */}
      <div className="divide-y divide-[var(--color-line)] md:hidden">
        {view.map((r) => (
          <a key={r.symbol} href={`/stock/${r.symbol}`} className="block px-3.5 py-3 active:bg-[var(--color-panel2)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {isVerifying(r) ? (
                  <span className="num animate-pulse text-[10.5px] text-[var(--color-info)]">核實中</span>
                ) : (
                  <ScoreBar score={finalScore(r)} width={38} />
                )}
                <span className="num text-[14px] font-semibold">{r.symbol}</span>
                <RowSpark symbol={r.symbol} exchange={r.exchange} width={52} height={18} livePrice={livePrice(r)} fadeWindow={fadeWindow} minPump={minPump} />
                <span className="rounded bg-[var(--color-panel2)] px-1 py-0.5 text-[9px] uppercase text-[var(--color-dim2)]">
                  {r.exchange === "AMEX" ? "NYSE A" : r.exchange}
                </span>
                <span className="num text-[10px] text-[var(--color-dim2)]">
                  盤前{" "}
                  <span className="text-[var(--color-text)]">
                    {r.premarketChangePct != null
                      ? `${r.premarketChangePct > 0 ? "+" : ""}${r.premarketChangePct.toFixed(1)}%`
                      : session === "pre" && r.changePct != null
                        ? `${r.changePct > 0 ? "+" : ""}${r.changePct.toFixed(1)}%`
                        : "—"}
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {isVerified(r) && (
                  <span className="rounded bg-[var(--accent-weak)] px-1 py-0.5 text-[9px] text-[var(--color-up)]" title="已用 5 分鐘 K 線驗證">
                    ✓
                  </span>
                )}
                {isVerifying(r) && (
                  <span className="animate-pulse rounded bg-[var(--info-weak)] px-1 py-0.5 text-[9px] text-[var(--color-info)]" title="正在拉 5 分鐘 K 線覆核">
                    ⋯
                  </span>
                )}
                <div className="flex items-center gap-1">
                  {isVerifying(r) ? (
                    <span className="rounded-md bg-[var(--color-panel2)] px-1.5 py-0.5 text-[10.5px] text-[var(--color-dim2)]">
                      核實中
                    </span>
                  ) : (
                    <VerdictBadge verdict={finalVerdict(r)} />
                  )}
                  <WatchlistButton symbol={r.symbol} size="md" />
                </div>
              </div>
            </div>

            <div className="mt-0.5 truncate pl-[46px] text-[11px] text-[var(--color-dim2)]">{r.name}</div>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-[46px] text-[12px]">
              <span className="num font-medium">{money(livePrice(r))}</span>
              <Delta value={liveChange(r)} />
              <span className="num text-[var(--color-dim)]">
                RVOL {r.rvol ? `${r.rvol.toFixed(1)}×` : "—"}
              </span>
              <span
                className={`num ${
                  (r.pullbackPct ?? 0) > 8 ? "text-[var(--color-down)]" : "text-[var(--color-dim)]"
                }`}
              >
                距高點 {livePullback(r) === null ? "—" : `-${(livePullback(r) as number).toFixed(1)}%`}
              </span>
              {r.perfWeek !== null && (
                <span className="num text-[var(--color-dim)]">
                  1週 {r.perfWeek >= 0 ? "+" : ""}
                  {r.perfWeek.toFixed(0)}%
                </span>
              )}
              <RiskPips risk={r.quick.risk} />
            </div>

            <div className="mt-1 pl-[46px] text-[10.5px] text-[var(--color-dim2)]">
              {SETUP_LABEL[finalSetup(r)] ?? finalSetup(r)}
              {r.quick.tags.length ? ` · ${r.quick.tags.slice(0, 2).join(" · ")}` : ""}
            </div>
          </a>
        ))}
        {view.length === 0 && (
          <div className="px-4 py-12 text-center text-[13px] text-[var(--color-dim2)]">
            {pumpFade && onlyMatched && checkedCount < Math.min(rows.length, 20)
              ? `正在檢查最波動的 ${Math.min(rows.length, 20)} 隻…（${checkedCount}/${Math.min(rows.length, 20)}）`
              : pumpFade && onlyMatched
                ? `呢批股票冇一隻符合「${fadeWindow} 日內升 ≥${minPump}% 並回吐 ≥70%」— 試下放寬到 10 日或 50%`
                : "這個條件下沒有符合的股票。"}
          </div>
        )}
      </div>

      {/* ── desktop table ────────────────────────────────────── */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="border-b border-[var(--color-line)] bg-[var(--color-panel2)]">
              <th className="px-3.5 py-2 text-left">{head("score", "評分", "left")}</th>
              <th className="px-2 py-2 text-left text-[11px] font-medium uppercase tracking-wide text-[var(--color-dim2)]">
                股票
              </th>
              <th className="px-2 py-2 text-right">
                {head("changePct", mode === "premarket" ? "盤前升幅" : "升幅")}
              </th>
              <th className="hidden px-2 py-2 text-right sm:table-cell">{head("weekly", "1週")}</th>
              <th className="px-2 py-2 text-right">{head("pullback", "距高點")}</th>
              <th className="px-2 py-2 text-right">{head("rvol", "RVOL")}</th>
              <th className="hidden px-2 py-2 text-right sm:table-cell">{head("volume", "成交量")}</th>
              <th className="hidden px-2 py-2 text-right lg:table-cell">{head("float", "流通股")}</th>
              <th className="hidden px-2 py-2 text-right lg:table-cell">ATR%</th>
              <th className="hidden px-2 py-2 text-right xl:table-cell">盤前</th>
              <th className="px-2 py-2 text-left">{head("risk", "風險", "left")}</th>
              <th className="px-3.5 py-2 text-right text-[11px] font-medium uppercase tracking-wide text-[var(--color-dim2)]">
                結論
              </th>
            </tr>
          </thead>
          <tbody>
            {view.map((r) => (
              <tr
                key={r.symbol}
                className="group border-b border-[var(--line-soft)] transition-colors last:border-0 hover:bg-[var(--color-panel2)]"
              >
                <td className="px-3.5 py-1.5">
                  <div className="flex items-center gap-1.5">
                    {isVerifying(r) ? (
                      <span className="num animate-pulse text-[11px] text-[var(--color-info)]">核實中</span>
                    ) : (
                      <>
                        <ScoreBar score={finalScore(r)} />
                        {isVerified(r) && (
                          <span
                            className="rounded bg-[var(--accent-weak)] px-1 py-0.5 text-[9px] text-[var(--color-up)]"
                            title="已用 5 分鐘 K 線深度驗證"
                          >
                            ✓
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </td>
                <td className="px-2 py-1.5">
                  <a href={`/stock/${r.symbol}`} className="block min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="num font-semibold text-[var(--color-text)] group-hover:text-[var(--color-info)]">
                        {r.symbol}
                      </span>
                      <span className="rounded bg-[var(--color-panel2)] px-1 py-0.5 text-[9px] uppercase text-[var(--color-dim2)]">
                        {r.exchange === "AMEX" ? "NYSE A" : r.exchange}
                      </span>
                      <WatchlistButton symbol={r.symbol} />
                    </div>
                    <div className="max-w-[220px] truncate text-[11px] text-[var(--color-dim2)]">
                      {r.name}
                    </div>
                  </a>
                </td>
                <td className="px-2 py-1.5 text-right">
                  <div className="num font-semibold">{money(livePrice(r))}</div>
                  {mode === "premarket" ? (
                    <>
                      <Delta value={r.premarketChangePct ?? r.changePct} />
                      <div className="num text-[10px] text-[var(--color-dim2)]">
                        前日 {(r.changePct >= 0 ? "+" : "") + r.changePct.toFixed(1)}%
                      </div>
                    </>
                  ) : (
                    <Delta value={liveChange(r)} />
                  )}
                </td>
                <td className="hidden px-2 py-1.5 text-right sm:table-cell">
                  <span
                    className={`num ${
                      (r.perfWeek ?? 0) > 15
                        ? "text-[var(--color-up)]"
                        : (r.perfWeek ?? 0) < 0
                          ? "text-[var(--down-soft)]"
                          : "text-[var(--color-dim)]"
                    }`}
                  >
                    {r.perfWeek === null ? "—" : `${r.perfWeek >= 0 ? "+" : ""}${r.perfWeek.toFixed(0)}%`}
                  </span>
                </td>
                <td className="px-2 py-1.5 text-right">
                  <span
                    className={`num ${
                      livePullback(r) === null
                        ? "text-[var(--color-dim2)]"
                        : (livePullback(r) as number) > 8
                          ? "text-[var(--color-down)]"
                          : (livePullback(r) as number) > 2
                            ? "text-[var(--color-warn)]"
                            : "text-[var(--color-dim)]"
                    }`}
                  >
                    {livePullback(r) === null ? "—" : `-${(livePullback(r) as number).toFixed(1)}%`}
                  </span>
                </td>
                <td className="px-2 py-1.5 text-right">
                  <span
                    className={`num font-medium ${
                      (r.rvol ?? 0) >= 3
                        ? "text-[var(--color-up)]"
                        : (r.rvol ?? 0) >= 1.5
                          ? "text-[var(--color-text)]"
                          : "text-[var(--color-dim2)]"
                    }`}
                  >
                    {r.rvol ? `${r.rvol.toFixed(1)}×` : "—"}
                  </span>
                </td>
                <td className="hidden px-2 py-1.5 text-right sm:table-cell">
                  <span className="num text-[var(--color-dim)]">{compact(r.volume)}</span>
                </td>
                <td className="hidden px-2 py-1.5 text-right lg:table-cell">
                  <span className="num text-[var(--color-dim)]">
                    {compact(r.floatShares ?? r.totalShares)}
                  </span>
                </td>
                <td className="hidden px-2 py-1.5 text-right lg:table-cell">
                  <span
                    className={`num ${
                      (r.atrPct ?? 0) > 10 ? "text-[var(--color-down)]" : "text-[var(--color-dim)]"
                    }`}
                  >
                    {r.atrPct ? `${num(r.atrPct, 1)}%` : "—"}
                  </span>
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right">
                  <div className="flex flex-col items-end leading-tight">
                    <Delta
                      value={
                        // live tape first — that is the only genuinely ticking
                        // number; then the vendor snapshot
                        // Trust the vendor pair: changePct is already measured
                        // against the last regular close (verified vs Yahoo).
                        r.premarketChangePct ?? (session === "pre" ? r.changePct : null)
                      }
                      dp={1}
                    />
                    <span className="flex items-center gap-1">
                      <span
                        className="num text-[9px] text-[var(--color-dim2)]"
                        title={r.premarketVolume ? "盤前成交量" : "上游未提供盤前成交量"}
                      >
                        {r.premarketVolume ? compact(r.premarketVolume) : "—"}
                      </span>
                      {session === "pre" && gapTier(r) && (
                        <span
                          className="rounded px-0.5 text-[8.5px] font-bold leading-[12px]"
                          style={{ color: gapTier(r)!.c, border: `1px solid ${gapTier(r)!.c}` }}
                          title={gapTier(r)!.t}
                        >
                          {gapTier(r)!.l}
                        </span>
                      )}
                    </span>
                  </div>
                </td>
                <td className="px-2 py-1.5">
                  <RiskPips risk={r.quick.risk} />
                </td>
                <td className="py-1.5 pl-1 pr-3">
                  {/* spark sits top-right (it describes today's price action),
                      verdict stays bottom-right where the eye lands last */}
                  <div className="flex items-start justify-end gap-2.5">
                    <RowSpark
                      symbol={r.symbol}
                      exchange={r.exchange}
                      width={52}
                      height={18}
                      livePrice={livePrice(r)}
                      fadeWindow={fadeWindow}
                      minPump={minPump}
                    />
                    <div className="flex w-[72px] shrink-0 flex-col items-end gap-0.5 pt-0.5">
                      {isVerifying(r) ? (
                        <span className="rounded bg-[var(--color-panel2)] px-1.5 py-0.5 text-[10.5px] text-[var(--color-dim2)]">
                          核實中
                        </span>
                      ) : (
                        <VerdictBadge verdict={finalVerdict(r)} />
                      )}
                      <span className="truncate text-[9.5px] text-[var(--color-dim2)]">
                        {isVerifying(r) ? "拉 K 線…" : SETUP_LABEL[finalSetup(r)] ?? finalSetup(r)}
                      </span>
                    </div>
                  </div>
                </td>
              </tr>
            ))}
            {view.length === 0 && (
              <tr>
                <td colSpan={13} className="px-4 py-12 text-center text-[13px] text-[var(--color-dim2)]">
                  這個條件下沒有符合的股票 — 試下切換上面的策略分頁。
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
        </>
      )}
    </div>
  );
}