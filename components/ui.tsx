import type { Factor, Verdict } from "@/lib/analysis/types";

const VERDICT_STYLE: Record<Verdict, { bg: string; text: string; ring: string; label: string }> = {
  STRONG_BUY: { bg: "bg-[var(--color-up)]", text: "text-black", ring: "ring-[var(--color-up)]/40", label: "強力買入" },
  BUY: { bg: "bg-[var(--accent-weak)]", text: "text-[var(--color-up)]", ring: "ring-[var(--color-up)]/30", label: "可買入" },
  WAIT: { bg: "bg-[var(--warn-weak)]", text: "text-[var(--color-warn)]", ring: "ring-[var(--color-warn)]/30", label: "觀察" },
  AVOID: { bg: "bg-[var(--down-weak)]", text: "text-[var(--color-down)]", ring: "ring-[var(--color-down)]/30", label: "避免" },
};

export function VerdictBadge({
  verdict,
  size = "sm",
}: {
  verdict: Verdict;
  size?: "sm" | "md";
}) {
  const s = VERDICT_STYLE[verdict];
  return (
    <span
      className={`inline-flex items-center rounded-md font-semibold ring-1 ${s.bg} ${s.text} ${s.ring} ${
        size === "md" ? "px-2.5 py-1 text-[12.5px]" : "px-1.5 py-0.5 text-[11px]"
      }`}
    >
      {s.label}
    </span>
  );
}

export function scoreColor(score: number): string {
  if (score >= 72) return "var(--color-up)";
  if (score >= 61) return "var(--up-soft)";
  if (score >= 50) return "var(--color-warn)";
  return "var(--color-down)";
}

export function ScoreBar({ score, width = 56 }: { score: number; width?: number }) {
  return (
    <div className="flex items-center gap-2">
      <div
        className="h-1.5 overflow-hidden rounded-full bg-[var(--color-line)]"
        style={{ width }}
      >
        <div
          className="h-full rounded-full"
          style={{ width: `${Math.max(3, score)}%`, background: scoreColor(score) }}
        />
      </div>
      <span className="num text-[12.5px] font-semibold" style={{ color: scoreColor(score) }}>
        {score}
      </span>
    </div>
  );
}

export function Delta({ value, dp = 2 }: { value: number | null | undefined; dp?: number }) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span className="num text-[var(--color-dim2)]">—</span>;
  }
  const up = value >= 0;
  return (
    <span className={`num ${up ? "text-[var(--color-up)]" : "text-[var(--color-down)]"}`}>
      {up ? "+" : ""}
      {value.toFixed(dp)}%
    </span>
  );
}

export function FactorRow({ factor, max }: { factor: Factor; max: number }) {
  if (!factor.available) {
    return (
      <div className="py-2.5 opacity-60">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[12.5px] text-[var(--color-dim)]">{factor.label}</span>
          <span className="rounded bg-[var(--color-panel2)] px-1.5 py-0.5 text-[9.5px] text-[var(--color-dim2)]">
            資料不足
          </span>
        </div>
        <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--color-dim2)]">{factor.detail}</p>
      </div>
    );
  }
  const pct = max <= 0 ? 0 : Math.max(0, Math.min(1, factor.score / max));
  const color =
    factor.severity === "good"
      ? "var(--color-up)"
      : factor.severity === "warn"
        ? "var(--color-warn)"
        : factor.severity === "bad"
          ? "var(--color-down)"
          : "var(--color-dim)";
  return (
    <div className="py-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[12.5px] text-[var(--color-text)]">{factor.label}</span>
        <span className="num shrink-0 text-[11.5px] text-[var(--color-dim)]">
          <span style={{ color }} className="font-semibold">
            {factor.score > 0 ? "+" : ""}
            {factor.score}
          </span>
          <span className="text-[var(--color-dim2)]"> / {max}</span>
        </span>
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[var(--color-panel2)]">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${Math.max(2, pct * 100)}%`, background: color }}
        />
      </div>
      <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--color-dim)]">{factor.detail}</p>
    </div>
  );
}

export function Stat({
  label,
  value,
  tone = "default",
  hint,
}: {
  label: string;
  value: React.ReactNode;
  tone?: "default" | "up" | "down" | "warn";
  hint?: string;
}) {
  const toneClass =
    tone === "up"
      ? "text-[var(--color-up)]"
      : tone === "down"
        ? "text-[var(--color-down)]"
        : tone === "warn"
          ? "text-[var(--color-warn)]"
          : "text-[var(--color-text)]";
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-[var(--color-dim2)]">{label}</div>
      <div className={`num mt-0.5 truncate text-[14px] font-semibold ${toneClass}`}>{value}</div>
      {hint ? <div className="mt-0.5 truncate text-[10.5px] text-[var(--color-dim2)]">{hint}</div> : null}
    </div>
  );
}
