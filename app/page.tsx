import type { Metadata } from "next";
import { runScan } from "@/lib/scan";
import ScanTable from "@/components/ScanTable";
import SessionBar from "@/components/SessionBar";
import AutoRefresh from "@/components/AutoRefresh";
import { LiveTapeProvider } from "@/components/LiveTapeContext";
import { Delta } from "@/components/ui";
import { formatEt } from "@/lib/market/clock";
import { sectorLabel } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "今日掃描 · DIP RADAR",
};

function PresetTabs({
  presets,
  active,
}: {
  presets: { id: string; label: string; hint: string }[];
  active: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {presets.map((p) => (
        <a
          key={p.id}
          href={`/?preset=${p.id}`}
          className={`rounded border px-2.5 py-1 font-mono text-[11.5px] tracking-wide transition-colors ${
            p.id === active
              ? "font-medium"
              : "border-[var(--color-line)] bg-[var(--color-panel)] text-[var(--color-dim)] hover:border-[var(--color-line2)] hover:text-[var(--color-text)]"
          }`}
          style={
            p.id === active
              ? {
                  borderColor: "var(--up-line)",
                  background: "var(--accent-weak)",
                  color: "var(--color-up)",
                }
              : undefined
          }
        >
          {p.label}
        </a>
      ))}
    </div>
  );
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ preset?: string }>;
}) {
  const { preset } = await searchParams;
  let data;
  let error: string | null = null;

  try {
    data = await runScan(preset ?? "dip");
  } catch (e) {
    error = e instanceof Error ? e.message : "無法取得行情數據";
  }

  if (!data) {
    return (
      <div className="card p-8 text-center">
        <p className="text-[15px] font-semibold text-[var(--color-down)]">行情暫時無法取得</p>
        <p className="mt-2 text-[13px] text-[var(--color-dim)]">{error}</p>
        <p className="mt-1 text-[12px] text-[var(--color-dim2)]">
          TradingView 篩選器偶爾會限流，請重新載入頁面。
        </p>
      </div>
    );
  }


  // Where the money is actually rotating: sectors with 3+ names in the top 20.
  const topSectors = Object.entries(
    data.rows.slice(0, 20).reduce<Record<string, number>>((acc, r) => {
      const k = sectorLabel(r.sector);
      acc[k] = (acc[k] ?? 0) + 1;
      return acc;
    }, {}),
  )
    .filter(([, n]) => n >= 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  return (
    <div className="space-y-4">
      <section className="grid-bg card relative overflow-hidden px-5 py-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.14em] text-[var(--color-dim2)]">
              <span className="live-dot h-1.5 w-1.5 rounded-full bg-[var(--color-up)]" />
              今日掃描 · {data.clock.label}
              <span className="text-[var(--dim-trans)]">|</span>
              <span className="normal-case tracking-normal">
                最後交易日 {data.clock.sessionDate}
                {data.clock.lastTradeTime ? ` · 收市 ${formatEt(data.clock.lastTradeTime)}` : ""}
              </span>
            </div>
            <h1 className="mt-1.5 text-[21px] font-bold tracking-tight">
              當日強勢股 · 回調買入機會
            </h1>
            <p className="mt-1 max-w-[640px] text-[12.5px] leading-relaxed text-[var(--color-dim)]">
              {data.preset.hint}。評分已包含動能、結構、回調質量、催化劑、相對強弱與風險六大維度；
              點入個股可看完整入場價、止損與目標。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["SPY", data.context.spy?.changePct],
                ["QQQ", data.context.qqq?.changePct],
                ["IWM", data.context.iwm?.changePct],
              ] as [string, number | null | undefined][]
            ).map(([sym, chg]) => (
              <div
                key={sym}
                className="rounded-lg border border-[var(--color-line)] bg-[var(--panel-trans)] px-2.5 py-1.5"
              >
                <div className="text-[10px] uppercase tracking-wide text-[var(--color-dim2)]">{sym}</div>
                <Delta value={chg} />
              </div>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[var(--color-line)] pt-3 text-[12px]">
          <span className="text-[var(--color-dim2)]">
            掃描 <span className="num text-[var(--color-text)]">{data.rows.length}</span> 隻
          </span>
          <span className="text-[var(--color-dim2)]">
            深度覆核{" "}
            <span className="text-[var(--color-text)]">前 6 隻自動進行</span>
          </span>
          <span className="text-[var(--color-dim2)]">
            RVOL ≥ 3{" "}
            <span className="num text-[var(--color-text)]">
              {data.rows.filter((r) => (r.rvol ?? 0) >= 3).length}
            </span>
          </span>
          <span className="ml-auto text-[11px] text-[var(--color-dim2)]">
            資料：TradingView 篩選器 ·{" "}
            {new Date().toLocaleTimeString("zh-HK", { hour12: false })}
          </span>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-[var(--color-line)] bg-[var(--color-panel)] px-3 py-1.5 font-mono text-[10.5px] uppercase tracking-wider text-[var(--color-dim2)]">
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-up)]" />
          TV SCREENER
        </span>
        <span className="text-[var(--color-line2)]">│</span>
        <span>
          UNIVERSE <span className="text-[var(--color-text)]">{data.rows.length}</span>
        </span>
        <span className="text-[var(--color-line2)]">│</span>
        <span>
          SESSION <span className="text-[var(--color-text)]">{data.clock.label}</span>
        </span>
        <span className="text-[var(--color-line2)]">│</span>
        <span>
          PRESET <span className="text-[var(--color-text)]">{data.preset.label}</span>
        </span>
        <span className="text-[var(--color-line2)]">│</span>
        <span>
          REFRESH <span className="text-[var(--color-text)]">{data.clock.status === "open" ? "30s" : "手動"}</span>
        </span>
        <span className="ml-auto">
          <AutoRefresh enabled={data.clock.status === "open"} intervalMs={30000} />
        </span>
      </div>

      <SessionBar />

      <div className="flex flex-wrap items-center gap-3">
        <PresetTabs presets={data.presets} active={data.preset.id} />
        {topSectors.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-[var(--color-dim2)]">資金集中：</span>
            {topSectors.map(([name, n]) => (
              <span
                key={name}
                className="rounded-md border border-[var(--color-line)] bg-[var(--color-panel)] px-2 py-0.5 text-[var(--color-dim)]"
              >
                {name}
                <span className="num ml-1 text-[var(--color-up)]">{n}</span>
              </span>
            ))}
          </div>
        )}
      </div>

      <LiveTapeProvider
        symbols={data.rows.slice(0, 20).map((r) => `${r.exchange}:${r.symbol}`)}
      >
        <ScanTable
          rows={data.rows}
          mode={(data.preset.scoreMode ?? "session") as "session" | "premarket" | "pullback"}
          pumpFade={data.preset.id === "pumpfade"}
          spy={data.spyChangePct}
          session={data.clock.status}
        />
      </LiveTapeProvider>

      {data.clock.status !== "open" && (
        <p className="px-1 text-[11.5px] leading-relaxed text-[var(--color-dim2)]">
          {data.clock.status === "closed"
            ? "現在休市 — 以上為最後一個交易日的完整數據，適合盤後做功課、預先標記明天的目標。"
            : data.clock.status === "pre"
              ? "盤前時段 — 成交量仍少，RVOL 以盤前成交量估算，開盤後會急速變化。"
              : "盤後時段 — 數據已定稿，適合復盤。"}
          {data.clock.approximate
            ? "（交易時段由本機時鐘推算，未經交易所確認。）"
            : ""}
        </p>
      )}
    </div>
  );
}
