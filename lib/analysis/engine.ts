import { atr, avg, clamp, ema, percentChange, rsi, swingStructure, vwap } from "./indicators";
import type {
  Analysis,
  Candle,
  Factor,
  Level,
  Metrics,
  NewsItem,
  Quote,
  SetupType,
  TradePlan,
  Verdict,
} from "./types";
import { regularSessionBars, type BarsResult, type DailyStats } from "@/lib/market/yahoo";
import { getIntradayCandles } from "@/lib/market/intraday";
import { formatEt, getMarketClock, type MarketClock } from "@/lib/market/clock";
import { getQuote, getMarketContext } from "@/lib/market/tradingview";
import { analyzeNews, getNews, type NewsSignals } from "@/lib/market/news";
import { compact, money, num, pct } from "@/lib/format";

export const TUNING = {
  verdict: { strong: 72, buy: 61, wait: 50 },
  minPrice: 1,
  minVolume: 300_000,
  /** healthy pullback window, % below high of day */
  dip: { shallow: 0.5, sweetTop: 5, okTop: 8, maxTop: 12, broken: 15 },
};

const round = (n: number, dp = 2) => Number(n.toFixed(dp));

/* ──────────────────────────── metrics ──────────────────────────── */

export function buildMetrics(
  q: Quote,
  bars: BarsResult | null,
  daily: DailyStats,
  clock: MarketClock,
): Metrics {
  const reg = bars ? regularSessionBars(bars) : [];
  const barsArr = reg.length ? reg : (bars?.candles ?? []);
  const closes = barsArr.map((b) => b.c);
  const price = q.price || closes[closes.length - 1] || 0;

  const highs = barsArr.map((b) => b.h);
  const lows = barsArr.map((b) => b.l);
  // Without intraday bars we still get a usable high/low from the snapshot.
  const hod = highs.length ? Math.max(...highs) : (q.dayHigh ?? null);
  const lod = lows.length ? Math.min(...lows) : (q.dayLow ?? null);
  const hodIdx = hod !== null ? highs.lastIndexOf(hod) : -1;
  const hodAt = hodIdx >= 0 ? barsArr[hodIdx].t : null;
  const lastT = barsArr.length ? barsArr[barsArr.length - 1].t : null;
  const minutesSinceHod = hodAt && lastT ? Math.max(0, (lastT - hodAt) / 60) : null;

  const pre = bars?.meta.currentTradingPeriod?.pre;
  const regPeriod = bars?.meta.currentTradingPeriod?.regular;
  const preBars =
    pre && bars
      ? bars.candles.filter((c) => c.t >= pre.start && c.t < (regPeriod?.start ?? Infinity))
      : [];
  const premarketHigh = preBars.length ? Math.max(...preBars.map((b) => b.h)) : null;
  const premarketLow = preBars.length ? Math.min(...preBars.map((b) => b.l)) : null;

  const sessionVolume = barsArr.length ? barsArr.reduce((a, b) => a + b.v, 0) : q.volume;
  const volWindow = barsArr.slice(-20).map((b) => b.v).filter((v) => v > 0);
  const recentVol = barsArr.slice(-3).map((b) => b.v);
  const contractionBase = volWindow.length ? avg(volWindow) : null;
  const volumeContraction =
    contractionBase && contractionBase > 0 ? avg(recentVol) / contractionBase : null;

  const vw = vwap(barsArr) ?? q.vwap ?? null;
  const ema9 = ema(closes, 9);
  const ema20 = ema(closes, 20);
  const ema50 = ema(closes, 50);
  const atr5 = atr(barsArr, 14);
  const structure = swingStructure(barsArr, 40);

  const prevClose = bars?.meta.previousClose ?? bars?.meta.chartPreviousClose ?? q.prevClose;
  const open = barsArr.length ? barsArr[0].o : q.open;
  const gapPct = prevClose && open ? percentChange(prevClose, open) : null;

  const minutesSinceOpen =
    clock.regularStart && (clock.status === "open" || clock.status === "post")
      ? clamp((clock.now - clock.regularStart) / 60, 0, 600)
      : null;

  return {
    vwap: vw,
    ema9,
    ema20,
    ema50,
    rsi5m: barsArr.length >= 15 ? rsi(closes, 14) : q.rsi,
    atr5m: atr5,
    atr5mPct: atr5 && price > 0 ? (atr5 / price) * 100 : q.atrPct,
    hod,
    lod,
    hodAt,
    minutesSinceHod,
    pullbackFromHodPct: hod && price ? ((hod - price) / hod) * 100 : null,
    rangePosition: hod !== null && lod !== null && hod > lod ? (price - lod) / (hod - lod) : null,
    dayRangePct: hod !== null && lod !== null && lod > 0 ? ((hod - lod) / lod) * 100 : null,
    gapPct,
    volumeContraction,
    higherLows: structure.higherLows,
    lowerHighs: structure.lowerHighs,
    aboveVwap: vw !== null ? price >= vw : null,
    emaStacked: !!(ema9 && ema20 && ema50 && price > ema9 && ema9 > ema20 && ema20 > ema50),
    floatTurnover:
      (q.floatShares ?? q.totalShares) && sessionVolume
        ? sessionVolume / ((q.floatShares ?? q.totalShares) as number)
        : null,
    minutesSinceOpen,
    sessionVolume,
    recentSwingLow: barsArr.length >= 4 ? Math.min(...barsArr.slice(-8).map((b) => b.l)) : null,
    premarketHigh,
    premarketLow,
    premarketVolume: q.premarketVolume,
    barCount: barsArr.length,
  };
}

/* ──────────────────────────── scoring ──────────────────────────── */

function makeFactor(
  key: string,
  label: string,
  weight: number,
  score: number,
  detail: string,
  available = true,
): Factor {
  const ratio = weight === 0 ? 0 : score / weight;
  const severity: Factor["severity"] =
    ratio >= 0.72 ? "good" : ratio >= 0.42 ? "warn" : "bad";
  return {
    key,
    label,
    available,
    weight,
    score: available ? round(score, 2) : 0,
    detail,
    severity: available ? severity : "neutral",
  };
}

function momentumFactors(q: Quote, m: Metrics): Factor[] {
  const rvol = q.rvol;
  let rvolScore = 0;
  if (rvol !== null) {
    if (rvol >= 5) rvolScore = 8;
    else if (rvol >= 3) rvolScore = 6.5;
    else if (rvol >= 2) rvolScore = 5;
    else if (rvol >= 1.5) rvolScore = 3.5;
    else if (rvol >= 1.2) rvolScore = 2;
    else rvolScore = 0;
  }
  const rvolDetail =
    rvol === null
      ? "相對成交量資料缺失，無法確認資金是否真流入"
      : `相對成交量 ${rvol.toFixed(2)}× 10日平均${rvol >= 2 ? " — 有真實資金參與，不是死水" : " — 成交量平平，回調接刀風險高"}`;

  const turnover = m.floatTurnover;
  let turnScore = 0;
  let turnDetail = "流通股資料缺失";
  if (turnover !== null) {
    if (turnover >= 2) { turnScore = 5; turnDetail = `換手率 ${turnover.toFixed(2)}× 流通股 — 籌碼大量易手，波動足夠`; }
    else if (turnover >= 1) { turnScore = 4; turnDetail = `換手率 ${turnover.toFixed(2)}× 流通股 — 活躍`; }
    else if (turnover >= 0.5) { turnScore = 2.5; turnDetail = `換手率 ${turnover.toFixed(2)}× 流通股 — 一般`; }
    else if (turnover >= 0.2) { turnScore = 1; turnDetail = `換手率 ${turnover.toFixed(2)}× 流通股 — 偏低，注意流動性`; }
    else { turnScore = 0.5; turnDetail = `換手率 ${turnover.toFixed(2)}× 流通股 — 極低，滑價風險`; }
  }

  let chgScore = 0;
  let chgDetail = "";
  const c = q.changePct;
  if (c < 3) { chgScore = 1; chgDetail = `升幅 ${pct(c)} — 動能不足，不值得做當日強勢股`; }
  else if (c < 8) { chgScore = 4; chgDetail = `升幅 ${pct(c)} — 溫和，通常還有延續空間`; }
  else if (c <= 30) { chgScore = 7; chgDetail = `升幅 ${pct(c)} — 強勢而仍未失控，最理想的日內區間`; }
  else if (c <= 60) { chgScore = 5.5; chgDetail = `升幅 ${pct(c)} — 已偏離，回調幅度會很大`; }
  else { chgScore = 3.5; chgDetail = `升幅 ${pct(c)} — 已進入爆炒區，隨時 LULD 熔斷`; }

  return [
    makeFactor("rvol", "相對成交量 (RVOL)", 8, rvolScore, rvolDetail),
    makeFactor("turnover", "流通股換手率", 5, turnScore, turnDetail),
    makeFactor("change", "當日升幅質量", 7, chgScore, chgDetail),
  ];
}

function trendFactors(m: Metrics, q: Quote): Factor[] {
  const price = q.price;
  const vw = m.vwap;
  let vwapScore = 0;
  let vwapDetail = "VWAP 不可用";
  if (vw && price) {
    const dist = ((price - vw) / vw) * 100;
    if (dist >= 0 && dist <= 3) { vwapScore = 8; vwapDetail = `價格在 VWAP $${num(vw)} 上方 ${dist.toFixed(2)}% — 買方仍控制場面`; }
    else if (dist > 3) { vwapScore = 6; vwapDetail = `價格高於 VWAP ${dist.toFixed(2)}% — 仍強但已偏離，回調空間大`; }
    else if (dist > -0.5) { vwapScore = 4; vwapDetail = `貼住 VWAP $${num(vw)} — 正處於多空分界線`; }
    else { vwapScore = 0; vwapDetail = `價格低於 VWAP ${Math.abs(dist).toFixed(2)}% — 當日買家已虧損，反彈會有解套賣壓`; }
  }

  let stackScore = 0;
  let stackDetail = "";
  const { ema9, ema20, ema50 } = m;
  if (!ema9 || !ema20) {
    stackScore = 0;
    stackDetail = "5 分鐘 K 線不足，無法計算均線（上游行情暫時不可用）";
  } else if (ema9 && ema20 && ema50 && price > ema9 && ema9 > ema20 && ema20 > ema50) {
    stackScore = 8;
    stackDetail = "EMA9 > EMA20 > EMA50 多頭排列，趨勢結構完整";
  } else if (ema9 && ema20 && price > ema9 && ema9 > ema20) {
    stackScore = 6;
    stackDetail = "短均線仍多頭 (價格 > EMA9 > EMA20)，惟長均線未確認";
  } else if (ema20 && price > ema20) {
    stackScore = 3;
    stackDetail = "僅守住 EMA20，短線動能已轉弱";
  } else {
    stackScore = 0;
    stackDetail = "價格失守 EMA20，日內上升結構破壞";
  }
  const stackAvailable = !!(m.ema9 && m.ema20);

  const depth = m.pullbackFromHodPct;
  let hodScore = 0;
  let hodDetail = "";
  if (depth === null) { hodScore = 2.5; hodDetail = "無法計算距高點距離"; }
  else if (depth <= 1) { hodScore = 5; hodDetail = `距今日高點僅 ${depth.toFixed(2)}% — 強勢貼頂`; }
  else if (depth <= 2.5) { hodScore = 4; hodDetail = `回調 ${depth.toFixed(2)}%，仍屬淺回調`; }
  else if (depth <= 5) { hodScore = 2.5; hodDetail = `回調 ${depth.toFixed(2)}%，進入可接受區間`; }
  else if (depth <= 8) { hodScore = 1; hodDetail = `回調 ${depth.toFixed(2)}%，偏深，需要更強確認`; }
  else { hodScore = 0; hodDetail = `回調 ${depth.toFixed(2)}% — 已屬破位，不是健康回調`; }

  let structScore = 0;
  let structDetail = "";
  if (m.higherLows >= 2 && m.lowerHighs <= 1) { structScore = 4; structDetail = `出現 ${m.higherLows} 個更高低點 — 買盤層層承接`; }
  else if (m.higherLows >= 1 && m.lowerHighs <= 2) { structScore = 2.5; structDetail = `有 ${m.higherLows} 個更高低點，但亦有 ${m.lowerHighs} 個更低高點 — 結構未確認`; }
  else if (m.lowerHighs >= 2) { structScore = 0; structDetail = `已出現 ${m.lowerHighs} 個更低高點 — 典型派發形態`; }
  else { structScore = 1.5; structDetail = "結構中性，未有明確高低點序列"; }

  return [
    makeFactor("vwap", "VWAP 位置", 8, vwapScore, vwapDetail, !!m.vwap),
    makeFactor("emastack", "均線結構", 8, stackScore, stackDetail, stackAvailable),
    makeFactor("hod", "距今日高點", 5, hodScore, hodDetail),
    makeFactor(
      "structure",
      "高低點結構",
      4,
      structScore,
      m.barCount >= 20 ? structDetail : "5 分鐘 K 線不足，無法辨認擺動高低點",
      m.barCount >= 20,
    ),
  ];
}

function pullbackFactors(m: Metrics, levels: Level[]): Factor[] {
  const depth = m.pullbackFromHodPct;
  let depthScore = 0;
  let depthDetail = "";
  if (depth === null) { depthScore = 3; depthDetail = "無法計算回調深度"; }
  else if (depth < 0.5) { depthScore = 4; depthDetail = "價格仍在高位，未出現回調 — 現價追入是追高，不是回調買入"; }
  else if (depth < 2) { depthScore = 7; depthDetail = `回調 ${depth.toFixed(2)}% — 淺回調，可小注試探`; }
  else if (depth <= 5) { depthScore = 10; depthDetail = `回調 ${depth.toFixed(2)}% — 落在 2–5% 黃金回調區，風報比最佳`; }
  else if (depth <= 8) { depthScore = 7; depthDetail = `回調 ${depth.toFixed(2)}% — 略深但仍可交易，止損要放寬`; }
  else if (depth <= 12) { depthScore = 3; depthDetail = `回調 ${depth.toFixed(2)}% — 已深，只宜等待反轉確認而非直接接刀`; }
  else { depthScore = 0; depthDetail = `回調 ${depth.toFixed(2)}% — 超過 12%，動能已死，不要接`; }

  const vc = m.volumeContraction;
  let vcScore = 0;
  let vcDetail = "";
  if (vc === null) { vcScore = 3; vcDetail = "無法計算回調成交量"; }
  else if (vc < 0.6) { vcScore = 6; vcDetail = `回調段成交量只有前 20 根平均的 ${(vc * 100).toFixed(0)}% — 縮量回調，健康`; }
  else if (vc < 0.85) { vcScore = 4.5; vcDetail = `回調成交量 ${(vc * 100).toFixed(0)}%，略為收縮 — 尚可`; }
  else if (vc < 1.1) { vcScore = 2.5; vcDetail = `回調成交量 ${(vc * 100).toFixed(0)}%，與平均相若 — 未見恐慌亦未見承接`; }
  else if (vc < 1.5) { vcScore = 1; vcDetail = `回調成交量 ${(vc * 100).toFixed(0)}% 放大 — 有人在沽貨`; }
  else { vcScore = 0; vcDetail = `回調成交量放大至 ${(vc * 100).toFixed(0)}% — 放量下跌，屬派發`; }

  let confScore = 1;
  let confDetail = "附近沒有明確支撐，止損位要靠 ATR 推算";
  const price = m.vwap ?? 0;
  const supports = levels.filter((l) => l.kind === "support" && l.distancePct >= -0.2);
  if (supports.length) {
    const nearest = supports.reduce((a, b) => (Math.abs(a.distancePct) < Math.abs(b.distancePct) ? a : b));
    const d = Math.abs(nearest.distancePct);
    if (d < 0.4) { confScore = 4; confDetail = `現價正貼住${nearest.label} $${num(nearest.price)} — 支撐匯合，止損位清晰`; }
    else if (d < 1) { confScore = 2.5; confDetail = `${nearest.label} $${num(nearest.price)} 在 ${d.toFixed(2)}% 之內，可作為止損參考`; }
    else if (d < 2.5) { confScore = 1; confDetail = `最近支撐 ${nearest.label} $${num(nearest.price)} 距 ${d.toFixed(2)}%`; }
    else { confScore = 0.5; confDetail = `最近支撐在 ${d.toFixed(2)}% 之下，距離太遠`; }
  }

  return [
    makeFactor("dipdepth", "回調深度", 10, depthScore, depthDetail, depth !== null),
    makeFactor(
      "volcontract",
      "回調量能收縮",
      6,
      vcScore,
      m.volumeContraction !== null ? vcDetail : "缺少 5 分鐘成交量，無法判斷回調是否縮量",
      m.volumeContraction !== null,
    ),
    makeFactor("confluence", "支撐匯合", 4, confScore, confDetail),
  ];
}

function catalystFactors(q: Quote, sig: NewsSignals): Factor[] {
  let newsScore = 4;
  let newsDetail = "過去 48 小時沒有相關新聞 — 純技術走勢；冇催化劑亦冇稀釋風險，中性處理";
  if (sig.hasNews) {
    const h = sig.freshHours;
    if (h !== null && h <= 12) { newsScore = 8; newsDetail = `有 ${h.toFixed(1)} 小時內的新消息 — 催化劑新鮮，日內仍會發酵`; }
    else if (h !== null && h <= 48) { newsScore = 5; newsDetail = `有 ${h.toFixed(0)} 小時內的消息 — 仍在有效期`; }
    else { newsScore = 3; newsDetail = "有相關新聞但已超過 48 小時 — 新鮮度不足"; }
  }

  let quality = 1.5;
  let qualityDetail = "消息屬性中性";
  if (sig.offering || sig.dilution) { quality = -3; qualityDetail = "新聞關鍵字出現增發 / 稀釋 / 反向拆股 — 這是散戶接貨的最大陷阱"; }
  else if (sig.regulatory && sig.contract) { quality = 3; qualityDetail = "監管批准 + 商業合約類型消息 — 屬基本面催化"; }
  else if (sig.regulatory) { quality = 2.5; qualityDetail = "FDA / 臨床 / 專利類消息 — 這類催化通常有多日延續"; }
  else if (sig.contract) { quality = 2; qualityDetail = "合約 / 訂單 / 合作類消息 — 有實際商業內容"; }
  else if (sig.upgrade) { quality = 1; qualityDetail = "分析師上調目標價 — 屬情緒催化，力度較弱"; }
  else if (sig.earnings) { quality = 1.5; qualityDetail = "業績相關 — 已公布則屬已消化消息"; }

  const pre = q.premarketChangePct;
  let preScore = 1.5;
  let preDetail = "無盤前數據";
  if (pre !== null) {
    if (pre > 10) { preScore = 4; preDetail = `盤前升 ${pct(pre)} — 開盤前已被搶高，注意開盤獲利盤`; }
    else if (pre > 3) { preScore = 3.5; preDetail = `盤前升 ${pct(pre)} — 有資金提前部署`; }
    else if (pre > 0) { preScore = 2.5; preDetail = `盤前微升 ${pct(pre)}`; }
    else { preScore = 1; preDetail = `盤前跌 ${pct(pre)} — 開盤前已見壓力`; }
  }

  return [
    makeFactor("news", "新聞催化劑", 8, newsScore, newsDetail),
    makeFactor("premarket", "盤前表現", 4, preScore, preDetail),
    makeFactor("quality", "消息質量", 3, quality, qualityDetail),
  ];
}

function relativeStrengthFactors(q: Quote, spyChange: number | null): Factor[] {
  const rel = spyChange !== null ? q.changePct - spyChange : null;
  let rsScore = 0;
  let rsDetail = "無法取得大市比較";
  if (rel !== null) {
    if (rel > 15) { rsScore = 6; rsDetail = `跑贏 SPY ${rel.toFixed(1)} 個百分點 — 絕對領漲，資金焦點`; }
    else if (rel > 6) { rsScore = 5; rsDetail = `跑贏 SPY ${rel.toFixed(1)} 個百分點 — 明顯強於大市`; }
    else if (rel > 0) { rsScore = 3.5; rsDetail = `跑贏 SPY ${rel.toFixed(1)} 個百分點 — 略強`; }
    else { rsScore = 0; rsDetail = `跑輸 SPY ${Math.abs(rel).toFixed(1)} 個百分點 — 升幅只是跟大市，不值得冒個股風險`; }
  }

  const pm = q.perfMonth;
  let trendScore = 0;
  let trendDetail = "無一個月表現數據";
  if (pm !== null) {
    if (pm > 30) { trendScore = 4; trendDetail = `一個月 ${pct(pm)} — 處於上升趨勢中段`; }
    else if (pm > 0) { trendScore = 3; trendDetail = `一個月 ${pct(pm)} — 中期趨勢向好`; }
    else if (pm > -20) { trendScore = 1.5; trendDetail = `一個月 ${pct(pm)} — 中期偏弱，今日屬逆勢反彈`; }
    else { trendScore = 0; trendDetail = `一個月 ${pct(pm)} — 中期下跌趨勢，反彈多為死貓彈`; }
  }

  return [
    makeFactor("vsspy", "相對大市強度", 6, rsScore, rsDetail),
    makeFactor("monthly", "中期趨勢", 4, trendScore, trendDetail),
  ];
}

function riskFactors(q: Quote, m: Metrics, sig: NewsSignals): Factor[] {
  let score = 12;
  const notes: string[] = [];
  const details: string[] = [];

  const fl = q.floatShares ?? q.totalShares;
  if (fl !== null) {
    if (fl < 5e6) { score -= 6; details.push(`流通股僅 ${compact(fl)} — 極低流通量，日內可以無故急跌 20%，熔斷風險高`); }
    else if (fl < 1e7) { score -= 4; details.push(`流通股 ${compact(fl)} — 低流通量，波動劇烈`); }
    else if (fl < 2.5e7) { score -= 2; details.push(`流通股 ${compact(fl)} — 偏細，波幅大`); }
    else if (fl < 1e8) { details.push(`流通股 ${compact(fl)} — 中等流通量，可接受`); }
    else { score += 2; details.push(`流通股 ${compact(fl)} — 流通量充足，滑價低`); }
  } else {
    details.push("流通股資料缺失 — 無法評估熔斷風險");
  }

  const p = q.price;
  if (p < 2) { score -= 5; details.push(`股價 $${num(p)} 低於 $2 — 屬細價股，造價與滑價風險極高`); }
  else if (p < 5) { score -= 2.5; details.push(`股價 $${num(p)} 低於 $5 — 細價股，止損容易被掃`); }
  else if (p < 10) { score -= 1; details.push(`股價 $${num(p)} — 偏低，注意跳動價差`); }

  const av = q.avgVolume10d;
  if (av !== null) {
    if (av < 5e5) { score -= 5; details.push(`10日平均成交僅 ${compact(av)} 股 — 流動性不足，難以出入`); }
    else if (av < 1e6) { score -= 3; details.push(`10日平均成交 ${compact(av)} 股 — 流動性偏弱`); }
    else if (av < 3e6) { score -= 1; details.push(`10日平均成交 ${compact(av)} 股 — 一般`); }
  }

  if (q.changePct > 80) { score -= 4; details.push(`已升 ${pct(q.changePct)} — 爆炒階段，隨時單邊回落`); }
  else if (q.changePct > 50) { score -= 2.5; details.push(`已升 ${pct(q.changePct)} — 波動極大，倉位要減半`); }

  const atrPct = m.atr5mPct ?? q.atrPct;
  if (atrPct !== null) {
    if (atrPct > 18) { score -= 3; details.push(`5分鐘 ATR 達 ${atrPct.toFixed(1)}% — 一根 K 就掃穿止損`); }
    else if (atrPct > 12) { score -= 1.5; details.push(`5分鐘 ATR ${atrPct.toFixed(1)}% — 波幅大，止損要放寬`); }
    else if (atrPct < 1.2) { score -= 2; details.push(`5分鐘 ATR 僅 ${atrPct.toFixed(1)}% — 太靜，日內不夠空間獲利`); }
  }

  if (sig.offering || sig.dilution) { score -= 4; details.push("消息面出現增發 / 稀釋字眼 — 反彈會被新股供應壓住"); }
  if (q.marketCap !== null && q.marketCap < 3e8 && m.floatTurnover !== null && m.floatTurnover > 2) {
    score -= 3;
    details.push(`市值僅 ${compact(q.marketCap)} 而換手 >2× — 典型炒味，高位派發風險`);
  }

  if (!details.length) details.push("未發現明顯流動性或結構性風險");
  notes.push(...details);

  return [makeFactor("risk", "風險與可交易性", 12, clamp(score, -18, 14), notes.join("；"))];
}

/* ──────────────────────────── setup ──────────────────────────── */

export function deriveSetup(q: Quote, m: Metrics, sig: NewsSignals): SetupType {
  const depth = m.pullbackFromHodPct;
  const fl = q.floatShares;
  const lowFloat = fl !== null && fl < 2e7;
  const fresh = sig.freshHours !== null && sig.freshHours < 24;

  const vwapBroken = m.vwap !== null && q.price < m.vwap * 0.995;
  if (vwapBroken && (m.lowerHighs >= 2 || (m.emaStacked === false && depth !== null && depth > 8))) {
    return "FADE";
  }
  if (lowFloat && (q.rvol ?? 0) > 3 && q.changePct > 15) return "SQUEEZE";
  if (fresh && q.changePct > 15 && (m.gapPct ?? 0) > 3) return "NEWS_POP";
  if (depth !== null && depth < 1 && q.changePct > 5 && m.emaStacked) return "BREAKOUT";
  if (depth !== null && depth >= TUNING.dip.shallow && depth <= TUNING.dip.okTop && m.aboveVwap !== false) {
    return "DIP_BUY";
  }
  if ((m.gapPct ?? 0) > 4 && m.aboveVwap === true) return "GAP_AND_GO";
  return "CHOP";
}

/* ──────────────────────────── levels ──────────────────────────── */

export function buildLevels(q: Quote, m: Metrics): Level[] {
  const price = q.price;
  const out: Level[] = [];
  const push = (label: string, v: number | null, kind: Level["kind"]) => {
    if (v === null || !Number.isFinite(v) || v <= 0) return;
    // Skip levels so far from spot that they cannot guide an intraday stop —
    // usually a split artefact or a multi-year high.
    if (v > price * 6 || v < price * 0.35) return;
    out.push({ label, price: round(v, 4), kind, distancePct: round(((v - price) / price) * 100, 2) });
  };

  push("VWAP", m.vwap, "pivot");
  push("EMA9 (5m)", m.ema9, "support");
  push("EMA20 (5m)", m.ema20, "support");
  push("今日高點", m.hod, "resistance");
  push("今日低點", m.lod, "support");
  if (m.premarketHigh && (!m.hod || m.premarketHigh > m.hod)) push("盤前高點", m.premarketHigh, "resistance");
  if (q.week52High && q.week52High > price) push("52週高", q.week52High, "resistance");

  return out.sort((a, b) => b.price - a.price);
}

/* ──────────────────────────── plan ──────────────────────────── */

export function buildPlan(
  q: Quote,
  m: Metrics,
  verdict: Verdict,
  accountSize: number,
  riskPctOfAccount: number,
): TradePlan | null {
  if (verdict === "AVOID") return null;

  const price = q.price;
  if (!price || price <= 0) return null;

  // ── where to buy ────────────────────────────────────────────────
  // The nearest structure below price: VWAP, the two EMAs, or the swing low.
  const candidates = [m.vwap, m.ema9, m.ema20, m.recentSwingLow].filter(
    (v): v is number => v !== null && v > 0 && v <= price * 1.002,
  );
  let support = candidates.length ? Math.max(...candidates) : price * 0.985;

  // Never stage an entry a mile below the action — past ~3.5% the setup has
  // usually broken down already, so cap it and let the triggers carry the rest.
  const supportDistPct = ((price - support) / price) * 100;
  if (supportDistPct > 3.5) support = price * 0.965;

  const atSupport = (price - support) / price <= 0.005;
  const entryLow = round(atSupport ? price * 0.998 : support * 0.9975, 4);
  const entryHigh = round(atSupport ? price * 1.002 : support * 1.0025, 4);
  const entryMid = (entryLow + entryHigh) / 2;

  // ── risk unit ───────────────────────────────────────────────────
  // One ATR of the 5m chart, floored at 1% and capped at 4.5% of price. The
  // cap is what keeps a wide-stop name from turning into a 1:0.7 trade.
  const atr5 = m.atr5m && m.atr5m > 0 ? m.atr5m : price * 0.012;
  const riskUnit = clamp(atr5 * 1.1, price * 0.01, price * 0.045);

  let stop = entryLow - riskUnit;
  // Give the stop room under the last swing low, but never widen past 5.5%:
  // an intraday stop that far away turns every winner into a coin flip.
  if (m.recentSwingLow !== null && m.recentSwingLow * 0.997 < stop) {
    stop = m.recentSwingLow * 0.997;
  }
  if (entryLow - stop > price * 0.055) stop = entryLow - price * 0.055;
  const finalStop = round(stop, 4);

  // ── targets ─────────────────────────────────────────────────────
  const riskPerShare = Math.max(entryMid - finalStop, 0.001);
  const hod = m.hod ?? price * 1.03;

  // Target 1 is the old high (the first place sellers are waiting). If the high
  // sits closer than 1.2R it is not worth the risk, so stretch the target just
  // past it — that is also the continuation trigger. Cap at 6R for sanity.
  const minT1 = entryMid + riskPerShare * 1.2;
  const target1 = round(Math.min(Math.max(hod, minT1), entryMid + riskPerShare * 6), 4);
  const target2 = round(target1 + (target1 - entryMid) * 0.8, 4);

  const rewardPerShare = target1 - entryMid;
  const rr = rewardPerShare / riskPerShare;
  const quality: TradePlan["quality"] = rr >= 2 ? "good" : rr >= 1.4 ? "marginal" : "poor";

  const riskBudget = (accountSize * riskPctOfAccount) / 100;
  const rawShares = Math.floor(riskBudget / riskPerShare);
  const maxByNotional = Math.floor(accountSize / Math.max(entryMid, 0.0001));
  const shares = Math.max(0, Math.min(rawShares, maxByNotional));

  // ── instructions ────────────────────────────────────────────────
  const triggers: string[] = [];
  if (atSupport) {
    triggers.push(
      `現價已在支撐附近，等 5 分鐘 K 收陽燭（收市價高於開市價）再入，唔好搶反彈`,
    );
  } else {
    triggers.push(`掛限價單在 $${num(entryLow)}–$${num(entryHigh)}，唔好現價追入`);
  }
  if (m.vwap) triggers.push(`回調必須守住 VWAP $${num(m.vwap)}；失守即取消`);
  if (m.ema9) triggers.push(`價格要重回 EMA9 $${num(m.ema9)} 之上確認買盤回來`);
  triggers.push("回調段成交量要低於前 20 根平均（縮量），放量下跌唔好入");
  triggers.push("見到更高低點 (higher low) 才落單");
  triggers.push("美東 15:45 後不再新開倉，預留時間平倉");
  if (quality === "poor") {
    triggers.push(`⚠ 目前風報比只有 ${rr.toFixed(2)}:1，唔建議落單 — 等回調更深或突破新高再重新評估`);
  }

  const invalidations: string[] = [`跌穿止損 $${num(finalStop)} 立即離場，唔好加注`];
  if (m.vwap) invalidations.push(`跌穿 VWAP $${num(m.vwap)} 且 15 分鐘內收唔返 — 當日買家全部虧損，取消計劃`);
  if (m.lod) invalidations.push(`跌穿今日低點 $${num(m.lod)} — 趨勢反轉`);
  invalidations.push("出現增發、稀釋、反向拆股新聞 — 立即取消");

  return {
    entryLow,
    entryHigh,
    stop: finalStop,
    target1,
    target2,
    riskPct: round((riskPerShare / entryMid) * 100, 2),
    rewardPct: round((rewardPerShare / entryMid) * 100, 2),
    rr: round(rr, 2),
    shares,
    notional: round(shares * entryMid, 2),
    riskUsd: round(shares * riskPerShare, 2),
    quality,
    triggers,
    invalidations,
  };
}

/* ──────────────────────────── narrative ──────────────────────────── */

function buildNarrative(
  verdict: Verdict,
  setup: SetupType,
  q: Quote,
  m: Metrics,
  plan: TradePlan | null,
): { headline: string; thesis: string } {
  const depth = m.pullbackFromHodPct;
  const hodTxt = m.hod ? money(m.hod) : "—";
  const depthTxt = depth !== null ? `${depth.toFixed(2)}%` : "—";
  const vwapTxt = m.vwap ? money(m.vwap) : "—";

  if (verdict === "STRONG_BUY" || verdict === "BUY") {
    const headline =
      verdict === "STRONG_BUY"
        ? "值得回調買入：動能、結構、量能三者同時配合"
        : "可回調買入，但要等確認訊號";
    const thesis = [
      `${q.symbol} 今日升 ${pct(q.changePct)}，相對成交量 ${q.rvol ? q.rvol.toFixed(2) + "×" : "未知"}，屬當日真強勢股。`,
      `股價由高位 ${hodTxt} 回調 ${depthTxt}，${depth !== null && depth <= 5 ? "仍屬健康回調範圍" : "回調偏深，需要更嚴格確認"}。`,
      m.vwap
        ? m.aboveVwap
          ? `現價仍站在 VWAP ${vwapTxt} 之上，日內買方未虧錢，回調屬獲利盤消化而非反轉。`
          : `現價貼近／略低於 VWAP ${vwapTxt}，屬多空分界，要見買盤才可入。`
        : "",
      plan
        ? `計劃：$ ${num(plan.entryLow)}–$${num(plan.entryHigh)} 分段買入，止損 $${num(plan.stop)}（風險 ${plan.riskPct}%），第一目標 $${num(plan.target1)}，風報比約 ${plan.rr}:1。`
        : "",
    ]
      .filter(Boolean)
      .join(" ");
    return { headline, thesis };
  }

  if (verdict === "WAIT") {
    return {
      headline: "值得放入觀察名單，但未到可買的位置",
      thesis: [
        `${q.symbol} 升 ${pct(q.changePct)}，${setup === "FADE" ? "但走勢已見派發特徵" : "動能存在但結構未確認"}。`,
        `距高位回調 ${depthTxt}，VWAP 在 ${vwapTxt}。`,
        "現階段入場等於賭反彈，不是賭趨勢延續。等價格回到支撐並出現縮量 + 更高低點，再重新評分。",
      ].join(" "),
    };
  }

  return {
    headline: "不值得買 — 這是接刀，不是回調",
    thesis: [
      `${q.symbol} 雖然升 ${pct(q.changePct)}，但`,
      m.aboveVwap === false ? `已跌穿 VWAP ${vwapTxt}，當日買家全部虧損；` : "",
      depth !== null && depth > 12 ? `由高位回調 ${depthTxt}，動能已死；` : "",
      m.lowerHighs >= 2 ? `圖表出現 ${m.lowerHighs} 個更低高點，屬派發形態；` : "",
      "在這個位置買入是接下跌中的刀，風報比不對稱，跳過。",
    ]
      .filter(Boolean)
      .join(""),
  };
}

function buildWarnings(
  q: Quote,
  m: Metrics,
  sig: NewsSignals,
  clock: MarketClock,
  hasIntradayBars: boolean,
): string[] {
  const w: string[] = [];
  if (m.premarketHigh && m.hod && m.premarketHigh > m.hod) {
    w.push(`盤前高點 ${money(m.premarketHigh)} 高於開盤後高點 ${money(m.hod)} — 上方有套牢盤，反彈會遇阻`);
  }
  if (q.changePct > 40) w.push(`單日已升 ${pct(q.changePct)} — LULD 熔斷風險，成交可能被暫停`);
  if (q.floatShares !== null && q.floatShares < 1e7) {
    w.push(`流通股僅 ${compact(q.floatShares)} — 極低流通量，走勢可被少量資金操控`);
  }
  if (q.price < 5) w.push(`股價 ${money(q.price)} 屬細價股 — 買賣價差與滑價會吃掉利潤`);
  if (sig.offering || sig.dilution) w.push("新聞出現增發／稀釋字眼 — 反彈極可能被新股供應壓死");
  if (q.earningsDate) {
    const days = (q.earningsDate - Date.now() / 1000) / 86_400;
    if (days >= -1 && days <= 3) {
      const d = new Date(q.earningsDate * 1000).toLocaleDateString("zh-HK", {
        month: "2-digit",
        day: "2-digit",
        timeZone: "America/New_York",
      });
      w.push(
        `財報將於 ${d} 公布（${Math.max(0, days).toFixed(0)} 日內）— 這類股票當日波幅極大，容易跳空，倉位要減半`,
      );
    }
  }
  if (!hasIntradayBars) {
    w.push("5 分鐘 K 線暫時無法取得（上游限流或休市資料未更新）— 本頁評分只基於報價快照，請勿單憑分數落單");
  }
  if (clock.status === "open" && m.minutesSinceOpen !== null && m.minutesSinceOpen > 330) {
    w.push("已接近收市 — 流動性下降、趨勢可能被平倉盤扭曲，不宜新開倉");
  }
  if (m.hod && m.vwap && q.price > m.vwap * 1.05) {
    w.push(`現價高出 VWAP ${(((q.price - m.vwap) / m.vwap) * 100).toFixed(1)}% — 追高，回調空間大`);
  }
  if (clock.regularEnd && clock.regularStart && clock.regularEnd - clock.regularStart < 5.5 * 3600) {
    w.push("今日為半日市（提早收市）— 波幅會集中在開盤，午後流動性急速轉差");
  }
  return w;
}

/* ──────────────────────── derived RVOL ──────────────────────── */

/**
 * TradingView's `relative_volume_10d_calc` column is unreliable (it routinely
 * returns 4-digit values). We derive RVOL ourselves from session volume and
 * the 10-day average, prorated by how much of the session has elapsed.
 */
export function computeRvol(q: Quote, clock: MarketClock): number | null {
  const avg = q.avgVolume10d;
  if (!avg || avg <= 0) return null;

  // Pre-market: the vendor's `volume` is the last completed session (that is
  // the number a pre-market planner actually needs), so compare it directly
  // against the 10-day average. Dividing pre-market volume by an arbitrary
  // "expected share" made every stock look dead before the bell.
  if (clock.status === "pre" || clock.status === "closed") {
    return q.volume > 0 ? q.volume / avg : null;
  }

  const vol = q.volume;
  if (!vol || vol <= 0) return null;

  let frac = 1;
  if (
    clock.status === "open" &&
    clock.regularStart &&
    clock.regularEnd &&
    clock.regularEnd > clock.regularStart
  ) {
    frac = clamp((clock.now - clock.regularStart) / (clock.regularEnd - clock.regularStart), 0.06, 1);
  }
  return vol / avg / frac;
}

export function withDerivedRvol(q: Quote, clock: MarketClock): Quote {
  return { ...q, rvol: computeRvol(q, clock) };
}

/* ──────────────────────────── main ──────────────────────────── */

export interface AnalyzeOptions {
  news?: boolean;
  spyChangePct?: number | null;
  accountSize?: number;
  riskPct?: number;
  /** reuse an already-fetched snapshot (saves a screener round-trip per symbol) */
  quote?: Quote;
}

export async function analyzeSymbol(
  symbol: string,
  opts: AnalyzeOptions = {},
): Promise<Analysis> {
  const sym = symbol.toUpperCase();

  const [fetched, clock] = await Promise.all([
    opts.quote ? Promise.resolve(opts.quote) : getQuote(sym),
    getMarketClock(),
  ]);
  const quoteRaw = fetched;
  if (!quoteRaw) throw new Error(`找不到 ${sym} 的報價（可能已下市或代號有誤）`);

  const intraday = await getIntradayCandles(sym, quoteRaw.exchange);
  const bars: BarsResult | null = intraday.candles.length
    ? {
        meta: {
          symbol: sym,
          previousClose: quoteRaw.prevClose ?? undefined,
          gmtoffset: intraday.gmtoffset,
        },
        candles: intraday.candles,
      }
    : null;

  const quote = withDerivedRvol(quoteRaw, clock);
  // Daily context comes from the screener snapshot now — one fewer upstream
  // dependency, and it works even when the chart feed is down.
  const daily: DailyStats = {
    perf5d: null,
    perf20d: quote.perfMonth,
    from52wHighPct:
      quote.week52High && quote.week52High > 0
        ? ((quote.price - quote.week52High) / quote.week52High) * 100
        : null,
    avgVolume20d: quote.avgVolume10d,
    trendUp: (quote.perfMonth ?? 0) > 0,
    closes: [],
  };

  const news = opts.news === false ? [] : await getNews(sym, 8, quoteRaw.name);
  const sig = analyzeNews(news);
  const metrics = buildMetrics(quote, bars, daily, clock);
  const levels = buildLevels(quote, metrics);
  const setup = deriveSetup(quote, metrics, sig);

  const factors: Factor[] = [
    ...momentumFactors(quote, metrics),
    ...trendFactors(metrics, quote),
    ...pullbackFactors(metrics, levels),
    ...catalystFactors(quote, sig),
    ...relativeStrengthFactors(quote, opts.spyChangePct ?? null),
    ...riskFactors(quote, metrics, sig),
  ];

  // Normalise by the weight that could actually be evaluated. Missing data
  // must not silently become a zero score — that would punish a stock for the
  // vendor being rate-limited, which is exactly the wrong incentive.
  const availableFactors = factors.filter((f) => f.available);
  const availableWeight = availableFactors.reduce((a, f) => a + f.weight, 0) || 1;
  const rawScore = availableFactors.reduce((a, f) => a + f.score, 0);
  const raw = clamp((rawScore / availableWeight) * 100, 0, 100);

  // Hard gates: a stock can have great momentum and still be untradeable.
  const gates: { cap: number; reason: string }[] = [];
  if (quote.price < TUNING.minPrice) gates.push({ cap: 20, reason: "股價低於 $1" });
  if (quote.volume < TUNING.minVolume) gates.push({ cap: 30, reason: "成交量過低" });
  if (quote.changePct < 3) gates.push({ cap: 45, reason: "動能不足" });
  if (quote.rvol !== null && quote.rvol < 1.2) gates.push({ cap: 52, reason: "RVOL < 1.2" });
  const vwapBroken =
    metrics.vwap !== null && quote.price < metrics.vwap * 0.995; // >0.5% below VWAP
  if (vwapBroken && !metrics.emaStacked) gates.push({ cap: 48, reason: "明顯失守 VWAP 且均線走弱" });
  if (metrics.pullbackFromHodPct !== null && metrics.pullbackFromHodPct > TUNING.dip.broken) {
    gates.push({ cap: 40, reason: "回調超過 15%" });
  }
  if (sig.offering || sig.dilution) gates.push({ cap: 55, reason: "增發／稀釋風險" });

  const score = Math.round(Math.min(raw, ...gates.map((g) => g.cap)));

  let verdict: Verdict = "AVOID";
  if (score >= TUNING.verdict.strong) verdict = "STRONG_BUY";
  else if (score >= TUNING.verdict.buy) verdict = "BUY";
  else if (score >= TUNING.verdict.wait) verdict = "WAIT";

  if (gates.some((g) => g.cap <= 30)) verdict = "AVOID";

  // Without intraday bars the pullback itself was never verified. Hold the bar
  // higher: a snapshot-only read can support "actionable" but never "strong".
  if (!bars) {
    if (verdict === "STRONG_BUY") verdict = "BUY";
    if (score < TUNING.verdict.strong && verdict === "BUY") verdict = "WAIT";
  }

  const confidence: Analysis["confidence"] =
    metrics.barCount >= 30 && quote.rvol !== null
      ? "high"
      : metrics.barCount >= 10
        ? "medium"
        : "low";

  const plan = buildPlan(quote, metrics, verdict, opts.accountSize ?? 10_000, opts.riskPct ?? 0.75);
  const { headline, thesis } = buildNarrative(verdict, setup, quote, metrics, plan);

  const sessionLabel = clock.regularStart ? formatEt(clock.regularStart) + " 開市" : "—";
  const sourceLabel =
    intraday.source === "tradingview"
      ? "TradingView 5 分鐘 K 線"
      : intraday.source === "yahoo"
        ? "Yahoo Finance 5 分鐘 K 線（後備源）"
        : "無 K 線（僅報價快照）";
  const dataNote =
    `行情：TradingView 篩選器 + ${sourceLabel}。` +
    `K 線交易日 ${intraday.sessionDate ?? clock.sessionDate}，交易時段 ${clock.label}。` +
    `延遲／即時視乎市況，復盤用途，非投資建議。`;

  return {
    symbol: quote.symbol,
    exchange: quote.exchange,
    name: quote.name,
    sector: quote.sector,
    price: quote.price,
    changePct: quote.changePct,
    score,
    verdict,
    setup,
    confidence,
    headline,
    thesis,
    metrics,
    factors,
    plan,
    levels,
    warnings: buildWarnings(quote, metrics, sig, clock, !!bars),
    news,
    quote,
    daily: {
      perf5d: daily.perf5d,
      perf20d: daily.perf20d,
      from52wHighPct: daily.from52wHighPct,
      avgVolume20d: daily.avgVolume20d,
      trendUp: daily.trendUp,
    },
    meta: {
      generatedAt: Math.floor(Date.now() / 1000),
      marketStatus: clock.status,
      sessionLabel,
      dataNote,
      intradayBars: metrics.barCount,
      hasIntraday: metrics.barCount > 0,
      intradaySource: intraday.source,
      sessionDate: intraday.sessionDate,
    },
  };
}

/* ──────────────────────── quick score (list view) ──────────────────────── */

export interface QuickScore {
  score: number;
  verdict: Verdict;
  setup: SetupType;
  tags: string[];
  /** 1 = 溫和, 5 = 極高風險（熔斷／細價股／低流通） */
  risk: number;
}

/**
 * Cheap 0–100 ranking for the scan table using only screener fields.
 * Deliberately mirrors the weights of the deep engine so the two agree.
 */
export function quickScore(
  q: Quote,
  spyChangePct: number | null = null,
  mode: "session" | "premarket" | "pullback" = "session",
  preferPremarket = false,
): QuickScore {
  const tags: string[] = [];
  let s = 0;

  // Weights sum to exactly 100 so the score shares its thresholds with the
  // deep engine. (It used to max out at 76, which made "STRONG_BUY" unreachable.)
  const today =
    mode === "premarket"
      ? (q.premarketChangePct ?? q.changePct)
      : mode === "pullback" && preferPremarket && q.premarketChangePct !== null
        ? q.premarketChangePct
        : q.changePct;

  // ① relative volume — 20
  // On a breakout screen you want volume expansion. On a pullback screen the
  // opposite: a healthy pullback is a QUIET one, so the curve peaks near 1x.
  const rvol = q.rvol ?? 1;
  if (mode === "pullback") {
    if (rvol >= 0.8 && rvol <= 1.6) s += 18;
    else if (rvol > 1.6 && rvol <= 3) s += 13;
    else if (rvol > 3) s += 7; // heavy volume on a red day can be distribution
    else if (rvol >= 0.4) s += 11;
    else s += 4;
  } else {
    s += clamp(((rvol - 0.8) / 4.2) * 20, 0, 20);
    if (rvol >= 3) tags.push(`RVOL ${rvol.toFixed(1)}×`);
  }

  // ② today's move — 16 (a red day is GOOD in a pullback screen)
  if (mode === "pullback") {
    if (today > 8) s += 4;
    else if (today > 0) s += 8;
    else if (today >= -3) s += 16;
    else if (today >= -7) s += 12;
    else s += 4;
  } else {
    if (today < 3) s += 3;
    else if (today < 8) s += 9;
    else if (today <= 30) s += 16;
    else if (today <= 60) s += 11;
    else s += 6;
  }

  // ③ tradability — 12
  let liq = 12;
  if (q.price < 2) liq -= 8;
  else if (q.price < 5) liq -= 4;
  else if (q.price < 10) liq -= 2;
  if ((q.avgVolume10d ?? 0) < 5e5) liq -= 6;
  else if ((q.avgVolume10d ?? 0) < 2e6) liq -= 2;
  const floatEarly = q.floatShares ?? q.totalShares;
  if (floatEarly !== null && floatEarly < 1e7) liq -= 4;
  s += clamp(liq, 0, 12);

  // ④ pre-market — 6
  const pre = q.premarketChangePct;
  s += pre === null ? 3 : pre > 5 ? 6 : pre > 0 ? 4.5 : pre > -3 ? 2 : 0.5;

  // ⑤ relative strength vs SPY — 10
  const rel = spyChangePct !== null ? q.changePct - spyChangePct : null;
  s += rel === null ? 5 : clamp(rel * 0.65, -5, 10);

  // ⑥ multi-day trend — 10
  const pw = q.perfWeek;
  s +=
    pw === null ? 5 : pw > 40 ? 10 : pw > 25 ? 8.5 : pw > 15 ? 7 : pw > 5 ? 5 : pw > 0 ? 3 : pw > -10 ? 1 : 0;

  // ⑦ how far below the session high — 14
  const pullback =
    q.dayHigh && q.dayHigh > 0 ? ((q.dayHigh - q.price) / q.dayHigh) * 100 : null;
  if (pullback === null) s += 7;
  else if (pullback > 20) s += 0;
  else if (pullback > 12) s += 3;
  else if (pullback > 8) s += 7;
  else if (pullback > 5) s += 11;
  else if (pullback >= 1.5) s += 14;
  else s += 10;

  // ⑧ VWAP position — 12
  // This is the single best snapshot proxy for "did today's buyers keep control",
  // and it is what makes the list agree with the deep engine's fade call.
  const vw = q.vwap;
  if (vw && vw > 0) {
    const dist = ((q.price - vw) / vw) * 100;
    if (dist >= 0 && dist <= 3) s += 12;
    else if (dist > 3) s += 9;
    else if (dist > -0.6) s += 5;
    else if (dist > -2) s += 2;
    else s += 0;
    if (dist < -1) tags.push("跌穿 VWAP");
  } else {
    s += 6;
  }

  if (floatEarly !== null && floatEarly < 2e7) tags.push("低流通");
  if (q.price < 5) tags.push("細價股");
  if (today > 40) tags.push("爆炒");
  if (q.marketCap !== null && q.marketCap > 1e10) tags.push("大市值");
  if (pre !== null && pre > 5) tags.push("盤前強");
  if (pw !== null && pw > 15) tags.push(`1週 +${pw.toFixed(0)}%`);
  if (pullback !== null && pullback > 12) tags.push(`距高 -${pullback.toFixed(0)}%`);

  let score = Math.round(clamp(s, 0, 100));

  // Hard gates — same vetoes as the deep engine.
  const caps: number[] = [];
  if (q.price < 1) { caps.push(20); tags.push("股價 <$1"); }
  if (q.volume < 300_000) caps.push(30);
  if (q.price < 3 && today > 30) caps.push(50);
  if (today > 60) caps.push(55);
  if (floatEarly !== null && floatEarly < 5e6) caps.push(58);
  if (q.floatShares === null && q.totalShares === null) caps.push(65);
  if (q.avgVolume10d !== null && q.avgVolume10d < 3e5) caps.push(45);
  if (pullback !== null && pullback > TUNING.dip.broken) caps.push(40);
  else if (pullback !== null && pullback > TUNING.dip.okTop) caps.push(55);
  if (vw && q.price < vw * 0.98) caps.push(48); // clearly under VWAP
  score = Math.min(score, ...caps);


  const verdict: Verdict =
    score >= TUNING.verdict.strong
      ? "STRONG_BUY"
      : score >= TUNING.verdict.buy
        ? "BUY"
        : score >= TUNING.verdict.wait
          ? "WAIT"
          : "AVOID";

  const float = floatEarly;
  const setup: SetupType =
    pullback !== null && pullback > TUNING.dip.broken
      ? "FADE"
      : float !== null && float < 2e7 && (q.rvol ?? 0) > 3 && q.changePct > 15
        ? "SQUEEZE"
        : mode === "pullback" && today <= 0
          ? "DIP_BUY"
          : today > 20 && (q.premarketChangePct ?? 0) > 3
            ? "NEWS_POP"
            : today > 8
              ? "DIP_BUY"
              : "GAP_AND_GO";

  // Risk is deliberately separate from opportunity: a trade can be a great
  // setup and still be a 5/5 on the "could gap against me" scale.
  let risk = 1;
  if (q.price < 10) risk += 1;
  if (q.price < 5) risk += 1;
  if (q.price < 2) risk += 1;
  if (float !== null && float < 2e7) risk += 1;
  if (float !== null && float < 5e6) risk += 1;
  // A stock that already moved 18% is not "low risk" just because it is liquid.
  if (q.changePct > 15) risk += 1;
  if (q.changePct > 40) risk += 1;
  const atrDay = q.atrPct ?? 0;
  if (atrDay > 5) risk += 1;
  if (atrDay > 12) risk += 1;
  if ((q.avgVolume10d ?? 0) < 1e6) risk += 1;
  if (Math.abs(q.premarketChangePct ?? 0) > 20) risk += 1;
  risk = Math.round(clamp(risk, 1, 5));

  return { score, verdict, setup, tags, risk };
}
