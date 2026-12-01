import type { Metadata } from "next";
import "./globals.css";
import MarketStatusPill from "@/components/MarketStatusPill";
import NavLinks from "@/components/NavLinks";
import SymbolSearch from "@/components/SymbolSearch";
import ThemeToggle from "@/components/ThemeToggle";
import { ThemeProvider } from "@/components/ThemeProvider";

export const metadata: Metadata = {
  title: "DIP RADAR · 美股強勢股回調雷達",
  description:
    "掃描美股當日升幅榜，用多因子模型評分回調是否值得買入，給出明確入場價、止損與目標價。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant" data-theme="dark" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("dip-radar-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`,
          }}
        />
        <ThemeProvider>
        <header className="sticky top-0 z-40 border-b border-[var(--color-line)] bg-[var(--color-ink)] backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-3 px-3 sm:px-4">
            <a href="/" className="flex shrink-0 items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-[var(--color-up)] to-[var(--brand-2)] text-[13px] font-black text-black">
                ▲
              </span>
              <span className="whitespace-nowrap text-[15px] font-bold tracking-tight">
                DIP<span className="text-[var(--color-up)]">RADAR</span>
              </span>
            </a>
            <div className="hidden md:block">
              <NavLinks />
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <div className="hidden sm:block">
                <SymbolSearch />
              </div>
              <ThemeToggle />
              <MarketStatusPill />
            </div>
          </div>
          <div className="border-t border-[var(--color-line)] md:hidden">
            <NavLinks variant="strip" />
          </div>
        </header>
        <main className="mx-auto max-w-[1600px] px-4 pb-24 pt-5">{children}</main>
        <footer className="mx-auto max-w-[1600px] px-4 pb-10 text-[11px] leading-relaxed text-[var(--color-dim2)]">
          資料來源：TradingView（篩選器 + 5 分鐘 K 線）、Yahoo Finance（後備行情與新聞）。本系統為交易輔助與復盤工具，
          所有評分、入場價與止損位皆為量化模型輸出，不構成投資建議。日內交易風險極高，
          請自行控制倉位並嚴守止損。
          <span className="mx-1.5 opacity-40">·</span>
          <a href="/setup" className="underline-offset-2 hover:text-[var(--color-dim)] hover:underline">
            安裝設定
          </a>
        </footer>
        </ThemeProvider>
      </body>
    </html>
  );
}
