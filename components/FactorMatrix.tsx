"use client";

import { useMemo, useState } from "react";
import type { ScanRow } from "@/lib/scan";
import { Delta } from "@/components/ui";
import { num } from "@/lib/format";
import { useLiveTape } from "@/components/LiveTapeContext";

interface Factor {
  key: string;
  label: string;
  /** raw value; direction already applied so higher is always better */
  value: (r: ScanRow, spy: number | null) => number | null;
  format: (v: number) => string;
}

const FACTORS: Factor[] = [
  {
    key: "momentum",
    label: "動能",
    value: (r) => r.changePct,
    format: (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`,
  },
  {
    key: "relative",
    label: "相對大盤",
    value: (r, spy) => (spy === null ? null : r.changePct - spy),
    format: (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`,
  },
  {
    key: "flow",
    label: "量能",
    value: (r) => r.rvol,
    format: (v) => `${v.toFixed(1)}×`,
  },
  {
    key: "position",
    label: "VWAP 位置",
    value: (r) => (r.vwap && r.vwap > 0 ? ((r.price - r.vwap) / r.vwap) * 100 : null),
    format: (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`,
  },
  {
    key: "pullback",
    label: "回調深度",
    value: (r) => (r.pullbackPct === null ? null : -r.pullbackPct),
    format: (v) => `${v.toFixed(1)}%`,
  },
  {
    key: "risk",
    label: "風險",
    value: (r) => 6 - r.quick.risk,
    format: (v) => `${(6 - v).toFixed(0)}/5`,
  },
];

/** percentile rank of each value inside the current view — the basis for the heat */
function rank(values: (number | null)[]): number[] {
  const idx = values
    .map((v, i) => ({ v, i }))
    .filter((x) => x.v !== null && Number.isFinite(x.v as number)) as { v: number; i: number }[];
  const out = new Array(values.length).fill(0.5);
  if (!idx.length) return out;
  idx.sort((a, b) => a.v - b.v);
  idx.forEach((x, rankPos) => {
    out[x.i] = idx.length === 1 ? 0.5 : rankPos / (idx.length - 1);
  });
  return out;
}

const heat = (t: number) => {
  const pct = Math.round((0.08 + Math.abs(t - 0.5) * 1.6 * 0.42) * 100);
  return {
    background: `color-mix(in srgb, var(${t >= 0.5 ? "--color-up" : "--color-down"}) ${pct}%, transparent)`,
  };
};

export default function FactorMatrix({ rows, spy }: { rows: ScanRow[]; spy: number | null }) {
  const tape = useLiveTape();
  const [sortKey, setSortKey] = useState<string>("score");

  const cols = useMemo(
    () => FACTORS.map((f) => ({ f, ranks: rank(rows.map((r) => f.value(r, spy))) })),
    [rows, spy],
  );

  const composite = useMemo(
    () => rows.map((r) => r.quick.score),
    [rows],
  );

  const order = useMemo(() => {
    const idx = rows.map((_, i) => i);
    if (sortKey === "score") {
      idx.sort((a, b) => composite[b] - composite[a]);
      return idx;
    }
    const ci = FACTORS.findIndex((f) => f.key === sortKey);
    if (ci < 0) return idx;
    idx.sort((a, b) => cols[ci].ranks[b] - cols[ci].ranks[a]);
    return idx;
  }, [rows, sortKey, composite, cols]);

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-[11px]">
        <thead>
          <tr className="border-b border-[var(--color-line)]">
            <th className="sticky left-0 z-10 bg-[var(--color-panel)] px-3 py-2 text-left text-[10px] font-medium uppercase tracking-wider text-[var(--color-dim2)]">
              Symbol
            </th>
            <th
              onClick={() => setSortKey("score")}
              className={`cursor-pointer px-2 py-2 text-right text-[10px] font-medium uppercase tracking-wider ${
                sortKey === "score" ? "text-[var(--color-up)]" : "text-[var(--color-dim2)]"
              }`}
            >
              綜合
            </th>
            {FACTORS.map((f) => (
              <th
                key={f.key}
                onClick={() => setSortKey(f.key)}
                title={`按${f.label}排序`}
                className={`cursor-pointer whitespace-nowrap px-2 py-2 text-right text-[10px] font-medium uppercase tracking-wider ${
                  sortKey === f.key ? "text-[var(--color-up)]" : "text-[var(--color-dim2)]"
                }`}
              >
                {f.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {order.map((i) => {
            const r = rows[i];
            const live = tape[r.symbol]?.price;
            const price = live ?? r.price;
            return (
              <tr key={r.symbol} className="border-b border-[var(--line-soft)] even:bg-[var(--row-alt)]">
                <td className="sticky left-0 z-10 bg-[var(--color-panel)] px-3 py-1.5">
                  <a href={`/stock/${r.symbol}`} className="group flex items-baseline gap-1.5">
                    <span className="num font-semibold text-[var(--color-text)] group-hover:text-[var(--color-up)]">
                      {r.symbol}
                    </span>
                    <span className="num text-[10px] text-[var(--color-dim2)]">{price.toFixed(2)}</span>
                  </a>
                </td>
                <td className="px-2 py-1.5 text-right">
                  <span
                    className={`num rounded px-1.5 py-0.5 font-semibold ${
                      composite[i] >= 72
                        ? "bg-[var(--accent-weak)] text-[var(--color-up)]"
                        : composite[i] >= 50
                          ? "text-[var(--color-warn)]"
                          : "text-[var(--color-down)]"
                    }`}
                  >
                    {Math.round(composite[i])}
                  </span>
                </td>
                {FACTORS.map((f, fi) => {
                  const v = f.value(r, spy);
                  const t = cols[fi].ranks[i];
                  return (
                    <td key={f.key} className="px-0.5 py-0.5 text-right">
                      <div
                        className="num rounded px-1.5 py-1 font-medium"
                        style={v === null ? undefined : heat(t)}
                        title={`${f.label} ${v === null ? "—" : f.format(v)}（百分位 ${(t * 100).toFixed(0)}）`}
                      >
                        {v === null ? "—" : f.format(v)}
                      </div>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="px-3 py-2 text-[10px] text-[var(--color-dim2)]">
        顏色 = 同一畫面內的百分位（綠強紅弱），唔係絕對值。點欄頭可換排序。
      </p>
    </div>
  );
}

export function MatrixLegend({ spy }: { spy: number | null }) {
  return (
    <span className="num text-[10px] text-[var(--color-dim2)]">
      相對大盤基準 SPY {spy === null ? "—" : <Delta value={spy} dp={2} />}
      {" · "}
      {num(spy ?? 0, 2)}%
    </span>
  );
}
