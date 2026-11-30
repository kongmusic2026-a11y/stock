import { ET } from "./clock";

/**
 * Intraday session map.
 *
 * The ratings are heuristics from well-known US equity microstructure, not a
 * backtest of this system: the open is noisy, the first trend window is the
 * cleanest place to buy a pullback, lunch is where false breakouts live, and
 * the closing hour trends but punishes late entries.
 */
export interface SessionPhase {
  key: string;
  label: string;
  /** 1 = avoid, 5 = best window for entering a dip */
  quality: number;
  advice: string;
  /** minutes from midnight, ET */
  startEt: number;
  endEt: number;
}

export const PHASES: SessionPhase[] = [
  {
    key: "pre",
    label: "盤前",
    quality: 2,
    advice: "流動性薄，價差闊。只適合掛限價單同做功課，唔好追價。",
    startEt: 4 * 60,
    endEt: 9 * 60 + 30,
  },
  {
    key: "open-chaos",
    label: "開盤亂流",
    quality: 1,
    advice: "頭 15 分鐘最多假突破同滑價。等 09:45 之後形勢清晰再落單。",
    startEt: 9 * 60 + 30,
    endEt: 9 * 60 + 45,
  },
  {
    key: "golden",
    label: "黃金窗口",
    quality: 5,
    advice: "第一波趨勢成形、成交量真實。回調買入的最佳時段。",
    startEt: 9 * 60 + 45,
    endEt: 11 * 60,
  },
  {
    key: "lunch",
    label: "午盤拉鋸",
    quality: 2,
    advice: "成交量下滑，假突破特別多。只做已有倉位的管理，避免新開倉。",
    startEt: 11 * 60,
    endEt: 13 * 60,
  },
  {
    key: "afternoon",
    label: "午後觀察",
    quality: 3,
    advice: "等 14:00 之後的方向。呢段適合觀察，唔適合追。",
    startEt: 13 * 60,
    endEt: 14 * 60,
  },
  {
    key: "power",
    label: "尾盤趨勢",
    quality: 4,
    advice: "收市前一小時趨勢最順，但只做順勢；逆勢接刀必死。",
    startEt: 14 * 60,
    endEt: 15 * 60 + 45,
  },
  {
    key: "close",
    label: "收市前",
    quality: 1,
    advice: "只平倉，唔好開新倉 —— 隔夜風險同成交價差都唔值得。",
    startEt: 15 * 60 + 45,
    endEt: 16 * 60,
  },
];

export interface SessionNow {
  phase: SessionPhase;
  /** HK wall-clock time for the same instant, e.g. "01:42" */
  hkTime: string;
  /** HK time range covered by this phase, e.g. "00:30–02:00" */
  hkRange: string;
  minutesIntoPhase: number;
  minutesLeft: number;
  /** true when the market is inside a session at all */
  live: boolean;
}

const hkFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Hong_Kong",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const etFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: ET,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function minutesOf(fmt: Intl.DateTimeFormat, ts: number): number {
  const [h, m] = fmt.format(new Date(ts * 1000)).split(":").map(Number);
  return h * 60 + m;
}

const pad = (n: number) => String(n).padStart(2, "0");
const mm = (mins: number) => {
  const v = ((mins % 1440) + 1440) % 1440;
  return `${pad(Math.floor(v / 60))}:${pad(v % 60)}`;
};

/** Offset in minutes from ET wall clock to HK wall clock, for this instant. */
export function etToHkOffset(ts: number): number {
  const et = minutesOf(etFormat, ts);
  const hk = minutesOf(hkFormat, ts);
  let d = hk - et;
  if (d < 0) d += 1440;
  return d;
}

export function sessionNow(ts: number): SessionNow {
  const et = minutesOf(etFormat, ts);
  const hk = minutesOf(hkFormat, ts);
  const offset = etToHkOffset(ts);

  const phase = PHASES.find((p) => et >= p.startEt && et < p.endEt) ?? {
    key: "closed",
    label: "休市",
    quality: 1,
    advice: "美股休市。適合做功課、篩選明日目標，唔適合落單。",
    startEt: 0,
    endEt: 0,
  };

  const live = et >= 4 * 60 && et < 20 * 60;
  const minutesIntoPhase = live ? et - phase.startEt : 0;
  const minutesLeft = live ? phase.endEt - et : 0;

  return {
    phase,
    hkTime: mm(hk),
    hkRange: `${mm(phase.startEt + offset)}–${mm(phase.endEt + offset)}`,
    minutesIntoPhase,
    minutesLeft,
    live,
  };
}

export function qualityColor(quality: number): string {
  if (quality >= 5) return "#1fd67f";
  if (quality >= 4) return "#7ee2b8";
  if (quality >= 3) return "#f5a524";
  if (quality >= 2) return "#ff9a5e";
  return "#ff4d5e";
}
