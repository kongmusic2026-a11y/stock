import { PHASES, qualityColor, sessionNow } from "@/lib/market/session";

export default function SessionBar({ compact = false }: { compact?: boolean }) {
  const now = sessionNow(Math.floor(Date.now() / 1000));
  const color = qualityColor(now.phase.quality);
  const live = now.phase.key !== "closed";

  return (
    <div className="card px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex items-center gap-1.5">
          <span
            className="live-dot h-2 w-2 rounded-full"
            style={{ background: color }}
          />
          <span className="text-[12.5px] font-semibold" style={{ color }}>
            {now.phase.label}
          </span>
        </span>
        <span className="text-[11.5px] text-[var(--color-dim2)]">
          香港時間 <span className="num text-[var(--color-text)]">{now.hkTime}</span>
          {now.live && (
            <>
              {" "}
              · 本時段 HK {now.hkRange}
            </>
          )}
        </span>
        <span
          className="ml-auto rounded px-1.5 py-0.5 text-[10px] font-semibold"
          style={{ background: `${color}1f`, color }}
        >
          交易適宜度 {now.phase.quality}/5
        </span>
      </div>

      <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--color-dim)]">
        {now.phase.advice}
      </p>

      {!compact && (
        <div className="mt-2.5">
          <div className="flex h-1.5 w-full gap-[2px] overflow-hidden rounded-full">
            {PHASES.map((p) => {
              const active = p.key === now.phase.key;
              const width = ((p.endEt - p.startEt) / (20 * 60 - 4 * 60)) * 100;
              return (
                <span
                  key={p.key}
                  title={`${p.label}（${p.quality}/5）`}
                  style={{
                    width: `${width}%`,
                    background: active ? qualityColor(p.quality) : `${qualityColor(p.quality)}40`,
                    outline: active ? `1px solid ${qualityColor(p.quality)}` : "none",
                  }}
                />
              );
            })}
          </div>
          <div className="mt-1 flex justify-between text-[9.5px] text-[var(--color-dim2)]">
            <span>04:00 盤前</span>
            <span className="hidden sm:inline">09:45 黃金窗口</span>
            <span className="hidden sm:inline">11:00 拉鋸</span>
            <span className="hidden sm:inline">14:00 尾盤</span>
            <span>16:00 收市</span>
          </div>
        </div>
      )}

      {live && now.minutesLeft > 0 && now.minutesLeft <= 20 && (
        <p className="mt-1.5 text-[11px] text-[var(--color-warn)]">
          本時段仲有 {Math.round(now.minutesLeft)} 分鐘結束 — 將切換到下一個時段。
        </p>
      )}
    </div>
  );
}
