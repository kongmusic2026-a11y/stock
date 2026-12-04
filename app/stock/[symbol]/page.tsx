import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { analyzeSymbol } from "@/lib/analysis/engine";
import { getMarketContext } from "@/lib/market/tradingview";
import { getIntradayCandles } from "@/lib/market/intraday";
import { formatEt, getMarketClock } from "@/lib/market/clock";
import { buildChartPayload } from "@/lib/analysis/chart";
import PriceChart from "@/components/PriceChart";
import TickTape from "@/components/TickTape";
import ChecklistCard, { type ChecklistInput } from "@/components/ChecklistCard";
import TradePlanCard from "@/components/TradePlanCard";
import RiskPanel from "@/components/RiskPanel";
import StockActions from "@/components/StockActions";
import SessionBar from "@/components/SessionBar";
import AiInsightCard from "@/components/AiInsightCard";
import AutoRefresh from "@/components/AutoRefresh";
import { LiveProvider } from "@/components/LiveContext";
import LivePrice from "@/components/LivePrice";
import LiveStat from "@/components/LiveStat";
import { FactorRow, Stat, VerdictBadge, scoreColor } from "@/components/ui";
import { SETUP_LABEL, compact, money, num, pct, sectorLabel } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ symbol: string }>;
}): Promise<Metadata> {
  const { symbol } = await params;
  const s = symbol.toUpperCase();
  return { title: `${s} · 回調分析 · DIP RADAR` };
}

const GROUPS: { title: string; max: number; keys: string[] }[] = [
  { title: "動能質量", max: 20, keys: ["rvol", "turnover", "change"] },
  { title: "趨勢結構", max: 25, keys: ["vwap", "emastack", "hod", "structure"] },
  { title: "回調質量", max: 20, keys: ["dipdepth", "volcontract", "confluence"] },
  { title: "催化劑", max: 15, keys: ["news", "premarket", "quality"] },
  { title: "相對強度", max: 10, keys: ["vsspy", "monthly"] },
  { title: "風險與可交易性", max: 12, keys: ["risk"] },
];

function relativeTime(ts: number | null): string {
  if (!ts) return "";
  const diff = Date.now() / 1000 - ts;
  if (diff < 3600) return `${Math.max(1, Math.round(diff / 60))} 分鐘前`;
  if (diff < 86400) return `${Math.round(diff / 3600)} 小時前`;
  return `${Math.round(diff / 86400)} 天前`;
}

export default async function StockPage({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  const sym = decodeURIComponent(symbol).toUpperCase().replace(/[^A-Z0-9.\-]/g, "");
  if (!sym) notFound();

  const accountSize = Number(process.env.NEXT_PUBLIC_ACCOUNT_SIZE ?? 10000) || 10000;
  const riskPct = Number(process.env.NEXT_PUBLIC_RISK_PCT ?? 0.75) || 0.75;

  const ctx = await getMarketContext();
  const clock = await getMarketClock();

  let analysis;
  try {
    analysis = await analyzeSymbol(sym, {
      spyChangePct: ctx.spy?.changePct ?? null,
      accountSize,
      riskPct,
    });
  } catch {
    return (
      <div className="card p-8 text-center">
        <h1 className="text-[17px] font-semibold">{sym}</h1>
        <p className="mt-2 text-[13px] text-[var(--color-dim)]">
          取不到這隻股票的行情 — 請確認代號是否正確（美股代號，例：SOFI、AAPL、SPY）。
        </p>
        <a href="/" className="mt-4 inline-block text-[12.5px] text-[var(--color-info)] hover:underline">
          ← 返回掃描
        </a>
      </div>
    );
  }

  const a = analysis;
  const m = a.metrics;

  const intraday = await getIntradayCandles(sym, a.exchange);
  const chart = intraday.candles.length
    ? buildChartPayload({
        meta: { symbol: sym, gmtoffset: intraday.gmtoffset, previousClose: a.quote.prevClose ?? undefined },
        candles: intraday.candles,
      })
    : null;

  const exchangeSlug =
    a.exchange === "NASDAQ" ? "nasdaq" : a.exchange === "NYSE" ? "nyse" : "amex";
  const webullUrl = `https://www.webull.com/quote/${exchangeSlug}-${a.symbol.toLowerCase()}`;

  const guides =
    a.plan && chart
      ? [
          { price: a.plan.entryLow, kind: "entry" as const, title: "入場" },
          { price: a.plan.stop, kind: "stop" as const, title: "止損" },
          { price: a.plan.target1, kind: "target" as const, title: "T1" },
        ]
      : [];

  return (
    <LiveProvider symbol={a.symbol} exchange={a.exchange} pollWebull={clock.status !== "open"}>
    <div className="space-y-4">
      {/* ── header ─────────────────────────────────────────────── */}
      <section className="card px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="num text-[26px] font-bold leading-none tracking-tight">{a.symbol}</h1>
              <span className="rounded bg-[var(--color-panel2)] px-1.5 py-0.5 text-[10px] uppercase text-[var(--color-dim2)]">
                {a.exchange}
              </span>
              <VerdictBadge verdict={a.verdict} size="md" />
              <span className="rounded border border-[var(--color-line2)] px-1.5 py-0.5 text-[10.5px] text-[var(--color-dim)]">
                {SETUP_LABEL[a.setup] ?? a.setup}
              </span>
            </div>
            <p className="mt-1.5 max-w-[640px] truncate text-[12.5px] text-[var(--color-dim)]">
              {a.name}
              {a.sector ? <span className="text-[var(--color-dim2)]"> · {sectorLabel(a.sector)}</span> : null}
            </p>
          </div>

          <div className="flex items-end gap-6">
            <LivePrice
              initialPrice={a.price}
              initialChangePct={a.changePct}
              prevClose={a.quote.prevClose}
            />

            <div className="border-l border-[var(--color-line)] pl-6 text-right">
              <div className="text-[10.5px] uppercase tracking-wide text-[var(--color-dim2)]">
                綜合評分
              </div>
              <div className="flex items-baseline justify-end gap-1">
                <span className="num text-[30px] font-bold leading-none" style={{ color: scoreColor(a.score) }}>
                  {a.score}
                </span>
                <span className="text-[12px] text-[var(--color-dim2)]">/100</span>
              </div>
              <div className="mt-1 text-[10.5px] text-[var(--color-dim2)]">
                信心 {a.confidence === "high" ? "高" : a.confidence === "medium" ? "中" : "低"}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-[var(--color-line)] pt-3.5 sm:grid-cols-3 lg:grid-cols-6">
          <Stat
            label="RVOL"
            value={a.quote.rvol ? `${a.quote.rvol.toFixed(2)}×` : "—"}
            tone={(a.quote.rvol ?? 0) >= 2 ? "up" : "default"}
            hint="相對成交量"
          />
          <Stat label="成交量" value={compact(a.quote.volume)} hint={`10日均 ${compact(a.quote.avgVolume10d)}`} />
          <Stat
            label="流通股"
            value={compact(a.quote.floatShares ?? a.quote.totalShares)}
            hint={a.quote.floatShares ? "float" : "總股本（float 缺失）"}
            tone={a.quote.floatShares !== null && a.quote.floatShares < 1e7 ? "warn" : "default"}
          />
          <Stat label="市值" value={compact(a.quote.marketCap)} />
          <LiveStat hod={m.hod} initialPullback={m.pullbackFromHodPct} />
          <Stat
            label="VWAP"
            value={m.vwap ? money(m.vwap) : "—"}
            tone={m.aboveVwap === false ? "down" : "up"}
            hint={m.aboveVwap === null ? "無資料" : m.aboveVwap ? "價格在 VWAP 之上" : "價格在 VWAP 之下"}
          />
        </div>

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-line)] pt-3">
          <StockActions
            symbol={a.symbol}
            score={a.score}
            verdict={a.verdict}
            entry={a.plan?.entryHigh ?? null}
            stop={a.plan?.stop ?? null}
            webullUrl={webullUrl}
          />
          <span className="flex items-center gap-2 text-[10.5px] text-[var(--color-dim2)]">
            <AutoRefresh enabled={a.meta.marketStatus === "open"} intervalMs={30000} />
            {a.meta.hasIntraday
              ? `${a.meta.intradaySource === "tradingview" ? "TV" : "Yahoo"} 5分鐘 K 線 ${a.meta.intradayBars} 根 · `
              : "⚠ 無 5 分鐘 K 線 · "}
            更新 {formatEt(a.meta.generatedAt, true)}
          </span>
        </div>
      </section>

      {/* ── data quality ───────────────────────────────────────── */}
      {(!a.meta.hasIntraday || a.confidence === "low") && (
        <div className="rounded-lg border border-[var(--warn-line)] bg-[var(--color-warn)]/[0.07] px-4 py-2.5 text-[11.5px] leading-relaxed text-[var(--color-warn)]">
          行情深度不足：5 分鐘 K 線（成交量收縮、均線排列、高低點結構）暫時取不到，
          本次評分只用了報價快照。價格與升幅、VWAP、距高點仍然有效，
          但「回調質量」一項會偏保守 — 落單前請自行在 Webull 圖表確認。
        </div>
      )}

      <SessionBar compact />

      {/* ── main grid ──────────────────────────────────────────── */}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--color-line)] px-4 py-2.5">
              <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
                K 線圖 · 美東時間
              </h2>
              <div className="flex items-center gap-3 text-[10.5px] text-[var(--color-dim2)]">
                {m.hod ? <span className="num">H {money(m.hod)}</span> : null}
                {m.lod ? <span className="num">L {money(m.lod)}</span> : null}
              </div>
            </div>
            {chart ? (
              <div className="flex">
              <div className="min-w-0 flex-1">
              <PriceChart
                symbol={a.symbol}
                exchange={a.exchange}
                initial={chart}
                guides={guides}
                prevClose={a.quote.prevClose}
                height={400}
              />
              </div>
              <TickTape />
              </div>
            ) : (
              <div className="flex h-[300px] flex-col items-center justify-center gap-2 px-6 text-center">
                <p className="text-[13px] text-[var(--color-dim)]">K 線圖暫時無法載入</p>
                <p className="text-[11.5px] text-[var(--color-dim2)]">
                  上游行情源限流中。請在 Webull 開啟圖表，用下方計劃價位配合判斷。
                </p>
              </div>
            )}
          </section>

          <section className="card px-5 py-4">
            <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
              結論
            </h2>
            <p className="mt-1.5 text-[15px] font-semibold leading-snug text-[var(--color-text)]">
              {a.headline}
            </p>
            <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--color-dim)]">{a.thesis}</p>

            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                ["當日升幅", pct(a.changePct)],
                ["開盤跳空", m.gapPct !== null ? pct(m.gapPct) : "—"],
                ["日內振幅", m.dayRangePct !== null ? `${num(m.dayRangePct, 1)}%` : "—"],
                ["5分 RSI", m.rsi5m ? num(m.rsi5m, 0) : "—"],
              ].map(([k, v]) => (
                <div key={k} className="rounded-md bg-[var(--color-panel2)] px-2.5 py-2">
                  <div className="text-[10px] text-[var(--color-dim2)]">{k}</div>
                  <div className="num text-[13px] font-semibold">{v}</div>
                </div>
              ))}
            </div>
          </section>

          <AiInsightCard symbol={a.symbol} />

          <ChecklistCard
            symbol={a.symbol}
            data={{
              price: a.quote.price,
              changePct: a.quote.changePct,
              rvol: a.quote.rvol,
              vwap: a.quote.vwap,
              dayHigh: a.quote.dayHigh,
              floatShares: a.quote.floatShares,
              atrPct: a.quote.atrPct,
              premarketChangePct: a.quote.premarketChangePct,
              volume: a.quote.volume,
              avgVolume10d: a.quote.avgVolume10d,
              warnings: a.warnings,
            } satisfies ChecklistInput}
          />

          <section className="card px-5 py-4">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
                評分拆解
              </h2>
              <span className="text-[10.5px] text-[var(--color-dim2)]">
                每項都會給出具體數字與理由
              </span>
            </div>

            <div className="mt-2 divide-y divide-[var(--color-line)]">
              {GROUPS.map((g) => {
                const items = a.factors.filter((f) => g.keys.includes(f.key));
                const avail = items.filter((f) => f.available);
                const sum = avail.reduce((acc, f) => acc + f.score, 0);
                const maxAvail = avail.reduce((acc, f) => acc + f.weight, 0);
                return (
                  <div key={g.title} className="py-3">
                    <div className="flex items-baseline justify-between">
                      <h3 className="text-[12.5px] font-semibold text-[var(--color-text)]">
                        {g.title}
                        {maxAvail < g.max && (
                          <span className="ml-1.5 text-[9.5px] font-normal text-[var(--color-dim2)]">
                            （{g.max - maxAvail} 分資料不足）
                          </span>
                        )}
                      </h3>
                      <span className="num text-[11.5px] text-[var(--color-dim)]">
                        <span
                          className="font-semibold"
                          style={{ color: scoreColor(maxAvail ? (sum / maxAvail) * 100 : 0) }}
                        >
                          {sum.toFixed(1)}
                        </span>
                        <span className="text-[var(--color-dim2)]"> / {maxAvail || g.max}</span>
                      </span>
                    </div>
                    <div className="mt-1">
                      {items.map((f) => (
                        <FactorRow key={f.key} factor={f} max={f.weight} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <div className="space-y-4">
          <TradePlanCard plan={a.plan} price={a.price} accountSize={accountSize} riskPct={riskPct} />
          <RiskPanel analysis={a} />

          <section className="card p-4">
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
              關鍵價位
            </h3>
            <table className="mt-2 w-full text-[12px]">
              <tbody>
                {a.levels.map((l) => (
                  <tr key={`${l.label}-${l.price}`} className="border-b border-[var(--line-soft)] last:border-0">
                    <td className="py-1.5 text-[var(--color-dim)]">{l.label}</td>
                    <td className="num py-1.5 text-right font-medium">{money(l.price)}</td>
                    <td
                      className={`num py-1.5 pl-3 text-right ${
                        l.distancePct >= 0 ? "text-[var(--up-soft)]" : "text-[var(--down-soft)]"
                      }`}
                    >
                      {pct(l.distancePct, 2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      </div>

      {/* ── news + stats ───────────────────────────────────────── */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card px-4 py-3.5">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
              相關新聞
            </h2>
            <a
              href={`https://finance.yahoo.com/quote/${a.symbol}/news`}
              target="_blank"
              rel="noreferrer noopener"
              className="text-[11px] text-[var(--color-info)] hover:underline"
            >
              全部 ↗
            </a>
          </div>
          {a.news.length === 0 ? (
            <p className="mt-2 text-[12px] text-[var(--color-dim2)]">
              過去 48 小時沒有抓到相關新聞 — 這本身是一個訊號：沒有催化劑支撐的爆升，回落風險更高。
            </p>
          ) : (
            <ul className="mt-2 space-y-2.5">
              {a.news.slice(0, 6).map((n) => (
                <li key={n.url}>
                  <a
                    href={n.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="group block text-[12.5px] leading-snug text-[var(--color-text)] hover:text-[var(--color-info)]"
                  >
                    {n.title}
                  </a>
                  <span className="text-[10.5px] text-[var(--color-dim2)]">
                    {relativeTime(n.publishedAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card px-4 py-3.5">
          <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
            完整數據
          </h2>
          <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3">
            {[
              [
                "前收",
                money(a.quote.prevClose) +
                  (a.quote.premarketChangePct != null
                    ? `（盤前 ${a.quote.premarketChangePct > 0 ? "+" : ""}${a.quote.premarketChangePct.toFixed(1)}%${
                        a.quote.premarketVolume ? ` · ${compact(a.quote.premarketVolume)}` : ""
                      }）`
                    : ""),
              ],
              ["開盤", money(a.quote.open)],
              ["今日高", money(a.quote.dayHigh ?? m.hod)],
              ["今日低", money(a.quote.dayLow ?? m.lod)],
              ["10日均量", compact(a.quote.avgVolume10d)],
              ["20日均量", compact(a.daily.avgVolume20d)],
              ["ATR(日)", a.quote.atr ? money(a.quote.atr) : "—"],
              ["ATR%", a.quote.atrPct ? `${num(a.quote.atrPct, 1)}%` : "—"],
              ["5日表現", a.daily.perf5d !== null ? pct(a.daily.perf5d) : "—"],
              ["20日表現", a.daily.perf20d !== null ? pct(a.daily.perf20d) : "—"],
              ["一週表現", a.quote.perfWeek !== null ? pct(a.quote.perfWeek) : "—"],
              ["一個月", a.quote.perfMonth !== null ? pct(a.quote.perfMonth) : "—"],
              ["距52週高", a.quote.week52High ? pct(((a.price - a.quote.week52High) / a.quote.week52High) * 100) : "—"],
              ["Beta", a.quote.beta ? num(a.quote.beta, 2) : "—"],
              ["盤前", a.quote.premarketChangePct !== null ? pct(a.quote.premarketChangePct) : "—"],
              ["盤後", a.quote.postmarketChangePct !== null ? pct(a.quote.postmarketChangePct) : "—"],
              ["EMA9", m.ema9 ? money(m.ema9) : "—"],
              ["EMA20", m.ema20 ? money(m.ema20) : "—"],
              ["換手率", m.floatTurnover !== null ? `${num(m.floatTurnover, 2)}×` : "—"],
              ["距 HOD 時間", m.minutesSinceHod !== null ? `${num(m.minutesSinceHod, 0)} 分鐘` : "—"],
              [
                "財報日",
                a.quote.earningsDate
                  ? new Date(a.quote.earningsDate * 1000).toLocaleDateString("zh-HK", {
                      year: "2-digit",
                      month: "2-digit",
                      day: "2-digit",
                      timeZone: "America/New_York",
                    })
                  : "—",
              ],
            ].map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-2 border-b border-[var(--line-soft)] pb-1.5">
                <span className="text-[11px] text-[var(--color-dim2)]">{k}</span>
                <span className="num text-[11.5px] font-medium">{v}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[10.5px] leading-relaxed text-[var(--color-dim2)]">{a.meta.dataNote}</p>
        </section>
      </div>
    </div>
    </LiveProvider>
  );
}
