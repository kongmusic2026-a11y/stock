import type { Analysis } from "@/lib/analysis/types";

function riskLevel(a: Analysis): { level: number; label: string; color: string } {
  let level = 1;
  const q = a.quote;
  if (q.price < 10) level += 1;
  if (q.price < 5) level += 1;
  const fl = q.floatShares ?? q.totalShares;
  if (fl !== null && fl < 2e7) level += 1;
  if (fl !== null && fl < 5e6) level += 1;
  if (q.changePct > 15) level += 1;
  if (q.changePct > 40) level += 1;
  const atrDay = q.atrPct ?? 0;
  if (atrDay > 5) level += 1;
  if (atrDay > 12) level += 1;
  if ((q.avgVolume10d ?? 0) < 1e6) level += 1;
  if (Math.abs(q.premarketChangePct ?? 0) > 20) level += 1;
  level = Math.min(5, Math.max(1, level));

  const map = {
    1: { label: "低風險", color: "var(--color-up)" },
    2: { label: "可控", color: "var(--color-up)" },
    3: { label: "中等風險", color: "var(--color-warn)" },
    4: { label: "高風險", color: "var(--down-soft)" },
    5: { label: "極高風險", color: "var(--color-down)" },
  } as const;
  const m = map[level as 1 | 2 | 3 | 4 | 5];
  return { level, label: m.label, color: m.color };
}

export default function RiskPanel({ analysis }: { analysis: Analysis }) {
  const r = riskLevel(analysis);
  const q = analysis.quote;

  const facts: { k: string; v: string; bad?: boolean }[] = [];
  if (q.floatShares !== null) {
    facts.push({
      k: "流通股",
      v: `${(q.floatShares / 1e6).toFixed(1)}M`,
      bad: q.floatShares < 1e7,
    });
  }
  if (q.avgVolume10d !== null) {
    facts.push({
      k: "10日平均成交",
      v: `${(q.avgVolume10d / 1e6).toFixed(1)}M`,
      bad: q.avgVolume10d < 1e6,
    });
  }
  if (q.atrPct !== null) {
    facts.push({ k: "日 ATR", v: `${q.atrPct.toFixed(1)}%`, bad: q.atrPct > 8 });
  }
  if (analysis.metrics.atr5mPct !== null) {
    facts.push({
      k: "5分鐘 ATR",
      v: `${analysis.metrics.atr5mPct.toFixed(1)}%`,
      bad: analysis.metrics.atr5mPct > 5,
    });
  }
  if (analysis.metrics.dayRangePct !== null) {
    facts.push({
      k: "日內振幅",
      v: `${analysis.metrics.dayRangePct.toFixed(1)}%`,
      bad: analysis.metrics.dayRangePct > 25,
    });
  }

  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
          風險評估
        </h3>
        <span className="text-[11.5px] font-semibold" style={{ color: r.color }}>
          {r.label} {r.level}/5
        </span>
      </div>

      <div className="mt-2 flex gap-1">
        {[1, 2, 3, 4, 5].map((i) => (
          <span
            key={i}
            className="h-1.5 flex-1 rounded-full"
            style={{ background: i <= r.level ? r.color : "var(--color-line)" }}
          />
        ))}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        {facts.map((f) => (
          <div key={f.k} className="rounded-md bg-[var(--color-panel2)] px-2 py-1.5">
            <div className="text-[10px] text-[var(--color-dim2)]">{f.k}</div>
            <div
              className={`num text-[12.5px] font-semibold ${
                f.bad ? "text-[var(--color-down)]" : "text-[var(--color-text)]"
              }`}
            >
              {f.v}
            </div>
          </div>
        ))}
      </div>

      {analysis.warnings.length > 0 && (
        <ul className="mt-3 space-y-2">
          {analysis.warnings.map((w, i) => (
            <li key={i} className="flex gap-2 text-[11.5px] leading-relaxed text-[var(--color-warn)]">
              <span className="mt-[2px] shrink-0">⚠</span>
              <span>{w}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 space-y-1.5 border-t border-[var(--color-line)] pt-2.5">
        <p className="text-[11px] leading-relaxed text-[var(--color-dim2)]">
          落單方式：Webull 用 <span className="text-[var(--color-dim)]">Stop-Limit</span> 掛止損，
          滑價容忍設 0.5–1%。細價股一定要用限價單，唔好用市價單。
        </p>
        <p className="text-[11px] leading-relaxed text-[var(--color-dim2)]">
          倉位上限：單一股票不超過帳戶 25%。同一日內交易總風險不超過 2%。
        </p>
      </div>
    </div>
  );
}
