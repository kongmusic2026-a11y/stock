export const ET = "America/New_York";

export interface MarketClock {
  status: "pre" | "open" | "post" | "closed";
  label: string;
  /** date (ET) of the most recent or current regular session */
  sessionDate: string;
  regularStart: number | null;
  regularEnd: number | null;
  /** set when the vendor told us a last-trade time */
  lastTradeTime: number | null;
  now: number;
  /** true when the calendar could not confirm the session (holiday table miss) */
  approximate: boolean;
  isHalfDay: boolean;
}

/* ───────────────────── ET wall clock helpers ───────────────────── */

const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: ET,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  weekday: "short",
  hour12: false,
});

export function etParts(ts: number) {
  const map: Record<string, string> = {};
  for (const p of fmt.formatToParts(new Date(ts * 1000))) map[p.type] = p.value;
  const hour = map.hour === "24" ? "00" : map.hour;
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${hour}:${map.minute}`,
    weekday: map.weekday ?? "",
    minutes: Number(hour) * 60 + Number(map.minute),
    hour: Number(hour),
    minute: Number(map.minute),
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
  };
}

export function formatEt(ts: number, withDate = false) {
  const p = etParts(ts);
  return withDate ? `${p.date} ${p.time} ET` : `${p.time} ET`;
}

/** UTC offset of exchange time for a given instant, in seconds (-18000 or -14400). */
export function etOffsetSeconds(ts: number): number {
  const p = etParts(ts);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) / 1000;
  return asUtc - Math.floor(ts / 60) * 60;
}

/** Epoch seconds for a wall-clock ET time on a given ET date. */
function etTimestamp(date: string, minutesOfDay: number): number {
  const [y, m, d] = date.split("-").map(Number);
  const hh = Math.floor(minutesOfDay / 60);
  const mm = minutesOfDay % 60;
  const naive = Date.UTC(y, m - 1, d, hh, mm) / 1000;
  // Two passes settle the DST boundary.
  let guess = naive - etOffsetSeconds(naive);
  guess = naive - etOffsetSeconds(guess);
  return guess;
}

/* ───────────────────── exchange calendar ───────────────────── */

/**
 * Full NYSE/Nasdaq closures. Update once a year — the exchange publishes the
 * next year's calendar every December. Half-days close at 13:00 ET.
 */
const HOLIDAYS = new Set([
  // 2026
  "2026-01-01", // New Year
  "2026-01-19", // MLK
  "2026-02-16", // Presidents
  "2026-04-03", // Good Friday
  "2026-05-25", // Memorial
  "2026-06-19", // Juneteenth
  "2026-07-03", // Independence (observed)
  "2026-09-07", // Labor
  "2026-11-26", // Thanksgiving
  "2026-12-25", // Christmas
  // 2027
  "2027-01-01",
  "2027-01-18",
  "2027-02-15",
  "2027-03-26", // Good Friday
  "2027-05-31",
  "2027-06-18", // Juneteenth (observed, 6/19 is a Saturday)
  "2027-07-05", // Independence (observed, 7/4 is a Sunday)
  "2027-09-06",
  "2027-11-25",
  "2027-12-24", // Christmas (observed, 12/25 is a Saturday)
]);

/** 13:00 ET closes. */
const HALF_DAYS = new Set([
  "2026-07-02",
  "2026-11-27", // day after Thanksgiving — today's session
  "2026-12-24",
  "2027-11-26",
]);

const OPEN_MIN = 9 * 60 + 30;
const PRE_OPEN_MIN = 4 * 60;
const POST_CLOSE_MIN = 20 * 60;
const CLOSE_MIN = 16 * 60;
const HALF_CLOSE_MIN = 13 * 60;

function dayBefore(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d) - 86_400_000;
  const nd = new Date(t);
  return `${nd.getUTCFullYear()}-${String(nd.getUTCMonth() + 1).padStart(2, "0")}-${String(
    nd.getUTCDate(),
  ).padStart(2, "0")}`;
}

function weekdayOf(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "short",
    timeZone: "UTC",
  });
}

export function isTradingDay(date: string): boolean {
  const wd = weekdayOf(date);
  if (wd === "Sat" || wd === "Sun") return false;
  return !HOLIDAYS.has(date);
}

export function previousTradingDay(date: string): string {
  let d = dayBefore(date);
  for (let i = 0; i < 12; i++) {
    if (isTradingDay(d)) return d;
    d = dayBefore(d);
  }
  return d;
}

/* ───────────────────── clock ───────────────────── */

export async function getMarketClock(atSeconds?: number): Promise<MarketClock> {
  const now = atSeconds ?? Math.floor(Date.now() / 1000);
  const p = etParts(now);
  const trading = isTradingDay(p.date);
  const half = HALF_DAYS.has(p.date);
  const closeMin = half ? HALF_CLOSE_MIN : CLOSE_MIN;

  let status: MarketClock["status"] = "closed";
  if (trading) {
    if (p.minutes >= PRE_OPEN_MIN && p.minutes < OPEN_MIN) status = "pre";
    else if (p.minutes >= OPEN_MIN && p.minutes < closeMin) status = "open";
    else if (p.minutes >= closeMin && p.minutes < POST_CLOSE_MIN) status = "post";
  }

  // Before the bell the snapshot still belongs to the previous session, so that
  // is the date the numbers on screen describe.
  const sessionDate =
    status === "pre" || (trading && p.minutes < PRE_OPEN_MIN)
      ? previousTradingDay(p.date)
      : p.date;
  const sessionHalf = HALF_DAYS.has(sessionDate);
  const sessionClose = sessionHalf ? HALF_CLOSE_MIN : CLOSE_MIN;

  const label =
    status === "open" ? "交易中" : status === "pre" ? "盤前" : status === "post" ? "盤後" : "休市";

  return {
    status,
    label,
    sessionDate,
    regularStart: etTimestamp(sessionDate, OPEN_MIN),
    regularEnd: etTimestamp(sessionDate, sessionClose),
    lastTradeTime: null,
    now,
    approximate: false,
    isHalfDay: sessionHalf,
  };
}
