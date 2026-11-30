export function num(n: number | null | undefined, dp = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

export function money(n: number | null | undefined, dp = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1000) return `$${num(n, 0)}`;
  if (abs >= 1) return `$${num(n, dp)}`;
  return `$${n.toFixed(4)}`;
}

export function pct(n: number | null | undefined, dp = 1, sign = true): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const s = sign && n > 0 ? "+" : "";
  return `${s}${n.toFixed(dp)}%`;
}

export function compact(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toFixed(0);
}

export function signed(n: number | null | undefined, dp = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return `${n >= 0 ? "+" : ""}${n.toFixed(dp)}`;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function verdictLabel(v: string): string {
  switch (v) {
    case "STRONG_BUY":
      return "強力回調買入";
    case "BUY":
      return "可回調買入";
    case "WAIT":
      return "觀察等觸發";
    default:
      return "避免";
  }
}

export function verdictTone(v: string): "good" | "ok" | "warn" | "bad" {
  switch (v) {
    case "STRONG_BUY":
      return "good";
    case "BUY":
      return "ok";
    case "WAIT":
      return "warn";
    default:
      return "bad";
  }
}

export const SETUP_LABEL: Record<string, string> = {
  GAP_AND_GO: "跳空續攻",
  DIP_BUY: "強勢回調",
  SQUEEZE: "低流通量擠壓",
  NEWS_POP: "消息爆量",
  BREAKOUT: "突破新高",
  FADE: "走弱派發",
  CHOP: "區間震盪",
};
