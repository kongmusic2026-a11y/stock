import type { TradePlan } from "@/lib/analysis/types";
import { money, num } from "@/lib/format";

export default function TradePlanCard({
  plan,
  price,
  accountSize,
  riskPct,
}: {
  plan: TradePlan | null;
  price: number;
  accountSize: number;
  riskPct: number;
}) {
  if (!plan) {
    return (
      <div className="card p-4">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
          交易計劃
        </h3>
        <p className="mt-2 text-[13px] leading-relaxed text-[var(--color-down)]">
          不提供入場計劃。這隻股票目前的風險回報不對稱 — 寧願錯過，唔好做錯。
        </p>
      </div>
    );
  }

  const atEntry = price >= plan.entryLow && price <= plan.entryHigh;
  const distToEntry = ((plan.entryLow - price) / price) * 100;

  const rows: { label: string; value: string; tone?: string }[] = [
    {
      label: "入場區間",
      value: `$${num(plan.entryLow)} – $${num(plan.entryHigh)}`,
      tone: "text-[var(--color-info)]",
    },
    { label: "止損", value: `$${num(plan.stop)}`, tone: "text-[var(--color-down)]" },
    { label: "目標 1", value: `$${num(plan.target1)}`, tone: "text-[var(--color-up)]" },
    { label: "目標 2", value: `$${num(plan.target2)}`, tone: "text-[var(--color-up)]" },
  ];

  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--color-line)] px-4 py-2.5">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
          交易計劃
        </h3>
        <span
          className={`rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${
            plan.quality === "good"
              ? "bg-[var(--accent-weak)] text-[var(--color-up)]"
              : plan.quality === "marginal"
                ? "bg-[var(--warn-weak)] text-[var(--color-warn)]"
                : "bg-[var(--down-weak)] text-[var(--color-down)]"
          }`}
        >
          R:R {plan.rr}:1
        </span>
      </div>

      {plan.quality === "poor" && (
        <div className="border-b border-[var(--down-line)] bg-[var(--down-weak)] px-4 py-2 text-[11.5px] leading-relaxed text-[var(--down-soft)]">
          風報比只有 {plan.rr}:1 — 低於 1.4:1 的交易長期做落去會輸。建議直接跳過，或等價格回到更深支撐再重新評分。
        </div>
      )}
      {plan.quality === "marginal" && (
        <div className="border-b border-[var(--warn-line)] bg-[var(--warn-weak)] px-4 py-2 text-[11.5px] leading-relaxed text-[var(--color-warn)]">
          風報比 {plan.rr}:1 只屬勉強可以。要麼等更好嘅入場價，要麼將目標改到目標 2。
        </div>
      )}

      <div className="space-y-2 px-4 py-3">
        {rows.map((r) => (
          <div key={r.label} className="flex items-baseline justify-between gap-2">
            <span className="text-[12px] text-[var(--color-dim)]">{r.label}</span>
            <span className={`num text-[14px] font-semibold ${r.tone ?? ""}`}>{r.value}</span>
          </div>
        ))}

        <div className="!mt-3 grid grid-cols-2 gap-2 border-t border-[var(--color-line)] pt-3 text-[11px]">
          <div>
            <div className="text-[var(--color-dim2)]">建議股數</div>
            <div className="num text-[13px] font-semibold">{plan.shares.toLocaleString()}</div>
          </div>
          <div>
            <div className="text-[var(--color-dim2)]">名義金額</div>
            <div className="num text-[13px] font-semibold">{money(plan.notional, 0)}</div>
          </div>
          <div>
            <div className="text-[var(--color-dim2)]">單筆風險</div>
            <div className="num text-[13px] font-semibold text-[var(--color-down)]">
              {money(plan.riskUsd, 2)}
            </div>
          </div>
          <div>
            <div className="text-[var(--color-dim2)]">股價風險</div>
            <div className="num text-[13px] font-semibold">{plan.riskPct}%</div>
          </div>
        </div>

        <p className="!mt-2.5 rounded-md bg-[var(--color-panel2)] px-2.5 py-2 text-[11px] leading-relaxed text-[var(--color-dim2)]">
          以 ${accountSize.toLocaleString()} 帳戶、每筆風險 {riskPct}% 計算。
          {atEntry
            ? " 現價已在入場區間內 — 等 5 分鐘 K 收陽燭再落單。"
            : ` 現價距入場區間仍差 ${Math.abs(distToEntry).toFixed(2)}%，唔好追。`}
        </p>
      </div>

      <div className="border-t border-[var(--color-line)] px-4 py-3">
        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
          入場前必須全部符合
        </h4>
        <ul className="mt-1.5 space-y-1.5">
          {plan.triggers.map((t, i) => (
            <li key={i} className="flex gap-2 text-[11.5px] leading-relaxed text-[var(--color-dim)]">
              <span className="mt-[3px] h-2.5 w-2.5 shrink-0 rounded-[3px] border border-[var(--color-line2)]" />
              <span>{t}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="border-t border-[var(--color-line)] px-4 py-3">
        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
          立即取消條件
        </h4>
        <ul className="mt-1.5 space-y-1">
          {plan.invalidations.map((t, i) => (
            <li key={i} className="flex gap-2 text-[11.5px] leading-relaxed text-[var(--down-soft)]">
              <span className="mt-[3px] shrink-0 text-[10px]">✕</span>
              <span>{t}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
