export interface Candle {
  /** unix seconds */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface Quote {
  symbol: string;
  exchange: string;
  name: string;
  /** "stock" | "fund" | "dr" | ... */
  type: string | null;
  price: number;
  changePct: number;
  /** derived from price and changePct */
  prevClose: number | null;
  open: number | null;
  /** day high/low from the vendor snapshot (regular hours) */
  dayHigh: number | null;
  dayLow: number | null;
  volume: number;
  avgVolume10d: number | null;
  /** volume / volume expected by this time of day */
  rvol: number | null;
  marketCap: number | null;
  floatShares: number | null;
  /** total shares outstanding — used when float is missing upstream */
  totalShares: number | null;
  atr: number | null;
  atrPct: number | null;
  premarketChangePct: number | null;
  premarketVolume: number | null;
  postmarketChangePct: number | null;
  sector: string | null;
  beta: number | null;
  perfWeek: number | null;
  perfMonth: number | null;
  week52High: number | null;
  rsi: number | null;
  /** vendor session VWAP, if provided */
  vwap: number | null;
  earningsDate: number | null;
}

export type Severity = "good" | "warn" | "bad" | "neutral";

export interface Factor {
  key: string;
  label: string;
  /** false when the upstream data needed for this factor was unavailable */
  available: boolean;
  /** max points this factor can contribute (negative for risk penalties) */
  weight: number;
  /** actual points (may be negative) */
  score: number;
  detail: string;
  severity: Severity;
}

export type Verdict = "STRONG_BUY" | "BUY" | "WAIT" | "AVOID";

export type SetupType =
  | "GAP_AND_GO"
  | "DIP_BUY"
  | "SQUEEZE"
  | "NEWS_POP"
  | "BREAKOUT"
  | "FADE"
  | "CHOP";

export type PlanQuality = "good" | "marginal" | "poor";

export interface TradePlan {
  entryLow: number;
  entryHigh: number;
  stop: number;
  target1: number;
  target2: number;
  riskPct: number;
  rewardPct: number;
  rr: number;
  shares: number;
  notional: number;
  riskUsd: number;
  /** how the reward:risk ratio should be read */
  quality: PlanQuality;
  /** conditions that must be true before clicking buy */
  triggers: string[];
  invalidations: string[];
}

export interface Level {
  label: string;
  price: number;
  kind: "support" | "resistance" | "pivot";
  distancePct: number;
}

export interface NewsItem {
  title: string;
  url: string;
  publishedAt: number | null;
  source: string;
}

export interface Metrics {
  vwap: number | null;
  ema9: number | null;
  ema20: number | null;
  ema50: number | null;
  rsi5m: number | null;
  atr5m: number | null;
  atr5mPct: number | null;
  hod: number | null;
  lod: number | null;
  hodAt: number | null;
  minutesSinceHod: number | null;
  /** % below the high of day */
  pullbackFromHodPct: number | null;
  /** where we sit inside today's range: 0 = low, 1 = high */
  rangePosition: number | null;
  dayRangePct: number | null;
  gapPct: number | null;
  /** avg volume of last 3 bars / avg volume of the 20 bars before that */
  volumeContraction: number | null;
  higherLows: number;
  lowerHighs: number;
  aboveVwap: boolean | null;
  emaStacked: boolean;
  floatTurnover: number | null;
  minutesSinceOpen: number | null;
  sessionVolume: number;
  /** lowest low of the last 8 regular bars — the nearest structural support */
  recentSwingLow: number | null;
  premarketHigh: number | null;
  premarketLow: number | null;
  premarketVolume: number | null;
  /** number of regular-session 5m bars used */
  barCount: number;
}

export interface Analysis {
  symbol: string;
  exchange: string;
  name: string;
  sector: string | null;
  price: number;
  changePct: number;
  score: number;
  verdict: Verdict;
  setup: SetupType;
  confidence: "high" | "medium" | "low";
  headline: string;
  thesis: string;
  metrics: Metrics;
  factors: Factor[];
  plan: TradePlan | null;
  levels: Level[];
  warnings: string[];
  news: NewsItem[];
  quote: Quote;
  daily: {
    perf5d: number | null;
    perf20d: number | null;
    from52wHighPct: number | null;
    avgVolume20d: number | null;
    trendUp: boolean;
  };
  meta: {
    generatedAt: number;
    marketStatus: string;
    sessionLabel: string;
    dataNote: string;
    intradayBars: number;
    hasIntraday: boolean;
    intradaySource: "tradingview" | "yahoo" | "none";
    sessionDate: string | null;
  };
}
