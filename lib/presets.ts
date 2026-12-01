import type { ScanOptions } from "@/lib/market/tradingview";

export interface Preset {
  id: string;
  label: string;
  hint: string;
  options: ScanOptions;
  /** rank on today's pre-market gap instead of the last session's move */
  scoreMode?: "session" | "premarket" | "pullback";
}

export const PRESETS: Preset[] = [
  {
    id: "premarket",
    label: "盤前異動",
    hint: "盤前跳空 + 有成交量 — 開市前先標記今日的目標",
    scoreMode: "premarket",
    options: {
      minPremarketChange: 3,
      minPremarketVolume: 100_000,
      minVolume: 200_000,
      minPrice: 1,
      sortBy: "premarket_change",
      limit: 120,
    },
  },
  {
    id: "dip",
    label: "回調機會",
    hint: "升幅 3%+、成交活躍、有回調空間 — 你嘅主要狩獵場",
    options: {
      minChangePct: 3,
      minVolume: 1_000_000,
      minPrice: 2,
      minVolatility: 2.5,
      sortBy: "change",
      limit: 120,
    },
  },
  {
    id: "strong5d",
    label: "5日強勢",
    hint: "一週升 12% 以上、成交活躍 — 多日趨勢確立，回調才有得接",
    options: {
      minPerfWeek: 12,
      minVolume: 1_000_000,
      minPrice: 3,
      minVolatility: 3,
      sortBy: "Perf.W",
      limit: 120,
    },
  },
  {
    id: "dip5d",
    label: "強勢回調",
    hint: "一週強勢但今日回落 — 你嘅核心策略：上升趨勢中的洗盤，而不是破位",
    scoreMode: "pullback",
    options: {
      minPerfWeek: 8,
      maxPerfWeek: 120,
      maxChangePct: 1,
      minVolume: 700_000,
      minPrice: 3,
      minVolatility: 2.5,
      sortBy: "Perf.W",
      limit: 120,
    },
  },
  {
    id: "news",
    label: "炒消息",
    hint: "成交異動 + 日內急升，多數係消息／數據驅動 — 點入去即見新聞同催化劑",
    scoreMode: "session",
    options: {
      minChangePct: 6,
      minVolume: 2_000_000,
      minVolatility: 5,
      minPrice: 1,
      sortBy: "volume",
      limit: 120,
    },
  },
  {
    id: "pumpfade",
    label: "暴升回吐",
    hint: "本週極高波動、曾單日暴升但已回吐 — 專門捉「升 100% 然後返原點」的陷阱",
    options: {
      minVolatility: 14,
      maxChangePct: 5,
      minVolume: 1_000_000,
      minPrice: 1,
      sortBy: "Volatility.W",
      limit: 120,
    },
  },
  {
    id: "gainers",
    label: "升幅榜",
    hint: "當日升幅最大，包含爆炒細價股",
    options: {
      minChangePct: 8,
      minVolume: 500_000,
      minPrice: 1,
      sortBy: "change",
      limit: 120,
    },
  },
  {
    id: "rvol",
    label: "量能暴增",
    hint: "相對成交量 3 倍以上 — 有大資金或消息",
    options: {
      minChangePct: 3,
      minVolume: 1_000_000,
      minPrice: 2,
      minRvol: 3,
      sortBy: "change",
      limit: 120,
    },
  },
  {
    id: "squeeze",
    label: "低流通量擠壓",
    hint: "流通股 < 2000 萬 + 大升 — 波幅最大、風險最高",
    options: {
      minChangePct: 10,
      minVolume: 1_000_000,
      minPrice: 1,
      maxFloat: 20_000_000,
      sortBy: "change",
      limit: 120,
    },
  },
  {
    id: "volume",
    label: "成交額榜",
    hint: "按成交量排序的活躍股，適合大注",
    options: {
      minChangePct: 2,
      minVolume: 5_000_000,
      minPrice: 5,
      sortBy: "volume",
      limit: 120,
    },
  },
];

export function getPreset(id: string | null | undefined): Preset {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[0];
}
