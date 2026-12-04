"use client";

import { useLive } from "@/components/LiveContext";
import { num } from "@/lib/format";

export interface ChecklistInput {
  price: number;
  changePct: number | null;
  rvol: number | null;
  vwap: number | null;
  dayHigh: number | null;
  floatShares: number | null;
  atrPct: number | null;
  premarketChangePct: number | null;
  volume: number | null;
  avgVolume10d: number | null;
  warnings: string[];
}

interface Item {
  label: string;
  detail: string;
  ok: boolean | null;
  /** failing this alone kills the trade (halts, dilution, earnings) */
  fatal: boolean;
}

function build(input: ChecklistInput, livePrice: number | null): Item[] {
  const price = livePrice ?? input.price;
  const w = input.warnings.join(" ");
  const hasNews = w.includes("增發") || w.includes("稀釋");
  const hasEarnings = w.includes("財報");
  const hasHalts = w.includes("熔斷") || (input.changePct ?? 0) > 40;

  const vwapOk =
    input.vwap && input.vwap > 0
      ? price >= input.vwap * 0.985
      : null;

  const pullbackPct =
    input.dayHigh && input.dayHigh > 0 ? ((price - input.dayHigh) / input.dayHigh) * 100 : null;
  const dipOk = pullbackPct === null ? null : pullbackPct >= -15 && pullbackPct <= -0.3;

  return [
    {
      label: "股價區間 $1–$300",
      detail: `現價 ${num(price, 2)}`,
      ok: price >= 1 && price <= 300,
      fatal: price < 1,
    },
    {
      label: "單日升幅 < 40%",
      detail: input.changePct === null ? "—" : `${input.changePct > 0 ? "+" : ""}${num(input.changePct, 1)}%`,
      ok: input.changePct === null ? null : input.changePct < 40,
      fatal: hasHalts,
    },
    {
      label: "相對成交量 ≥ 2×",
      detail: input.rvol === null ? "—" : `${num(input.rvol, 1)}×`,
      ok: input.rvol === null ? null : input.rvol >= 2,
      fatal: false,
    },
    {
      label: "企穩 VWAP 之上",
      detail: input.vwap ? `VWAP ${num(input.vwap, 2)}` : "無 VWAP",
      ok: vwapOk,
      fatal: false,
    },
    {
      label: "回調深度 0.3–15%",
      detail: pullbackPct === null ? "距高點 —" : `距高點 ${num(pullbackPct, 1)}%`,
      ok: dipOk,
      fatal: false,
    },
    {
      label: "流通股 ≥ 10M",
      detail: input.floatShares === null ? "—" : `${num(input.floatShares / 1e6, 1)}M`,
      ok: input.floatShares === null ? null : input.floatShares >= 1e7,
      fatal: false,
    },
    {
      label: "ATR 波幅 ≤ 10%",
      detail: input.atrPct === null ? "—" : `${num(input.atrPct, 1)}%`,
      ok: input.atrPct === null ? null : input.atrPct <= 10,
      fatal: false,
    },
    {
      label: "盤前無倒水",
      detail:
        input.premarketChangePct === null
          ? "無盤前資料"
          : `${input.premarketChangePct > 0 ? "+" : ""}${num(input.premarketChangePct, 1)}%`,
      ok: input.premarketChangePct === null ? null : input.premarketChangePct >= -5,
      fatal: false,
    },
    {
      label: "新聞無增發/稀釋",
      detail: hasNews ? "偵測到增發字眼" : "未偵測",
      ok: !hasNews,
      fatal: hasNews,
    },
    {
      label: "財報真空期",
      detail: hasEarnings ? "財報臨近" : "未有財報警示",
      ok: !hasEarnings,
      fatal: hasEarnings,
    },
  ];
}

export default function ChecklistCard({
  symbol,
  data,
}: {
  symbol: string;
  data: ChecklistInput;
}) {
  const { tick } = useLive();
  const livePrice = tick?.price ?? null;
  const items = build(data, livePrice);

  const failed = items.filter((i) => i.ok === false);
  const fatalHit = failed.some((i) => i.fatal);
  const known = items.filter((i) => i.ok !== null);
  const passed = known.filter((i) => i.ok).length;
  const rate = known.length ? passed / known.length : 0;

  const verdict =
    fatalHit
      ? { text: "不宜入場", cls: "text-[var(--color-down)]", bg: "bg-[var(--down-weak)]" }
      : rate >= 0.8 && passed >= 7
        ? { text: "條件齊備", cls: "text-[var(--color-up)]", bg: "bg-[var(--accent-weak)]" }
        : { text: "條件不足", cls: "text-[var(--color-warn)]", bg: "bg-[var(--warn-weak)]" };

  return (
    <section className="card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-[var(--color-text)]">入場清單</h2>
        <span className={`num rounded px-2 py-0.5 text-[11px] font-semibold ${verdict.cls} ${verdict.bg}`}>
          {verdict.text} · {passed}/{known.length}
        </span>
      </div>

      <p className="mt-1 text-[10.5px] text-[var(--color-dim2)]">
        {symbol} · 清單跟隨即時價更新，唔係靜態快照
      </p>

      <ul className="mt-3 grid grid-cols-1 gap-1 sm:grid-cols-2">
        {items.map((it) => (
          <li
            key={it.label}
            className={`flex items-center justify-between gap-2 rounded border px-2 py-1.5 text-[11.5px] ${
              it.ok === false
                ? it.fatal
                  ? "border-[var(--down-line)] bg-[var(--down-weak)]"
                  : "border-[var(--line)] bg-[var(--color-panel2)]"
                : "border-[var(--line-soft)]"
            }`}
          >
            <span
              className={
                it.ok === false
                  ? it.fatal
                    ? "font-medium text-[var(--color-down)]"
                    : "text-[var(--color-dim)]"
                  : it.ok === true
                    ? "text-[var(--color-text)]"
                    : "text-[var(--color-dim2)]"
              }
            >
              {it.ok === false ? "✗" : it.ok === true ? "✓" : "—"} {it.label}
              {it.fatal && it.ok === false && (
                <span className="ml-1 text-[9px] font-semibold text-[var(--color-down)]">致命</span>
              )}
            </span>
            <span className="num shrink-0 text-[10.5px] text-[var(--color-dim2)]">{it.detail}</span>
          </li>
        ))}
      </ul>

      <p className="mt-2.5 text-[10px] leading-relaxed text-[var(--color-dim2)]">
        綠 ✓ = 通過；紅 ✗ = 唔通過；— = 冇資料。標「致命」嘅項目（熔斷風險、增發、財報臨近）任何一項唔通過，
        系統建議直接放棄 —— 即使分數再高。其餘項目計通過率，≥80% 先顯示「條件齊備」。
      </p>
    </section>
  );
}
