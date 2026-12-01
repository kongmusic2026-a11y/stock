# DIP RADAR · 美股強勢股回調雷達

給**即日波段交易者**（5–15 分鐘 K、持倉數小時、收市前平倉）的選股與決策系統。

你已經知道邊隻股票今日升得最勁 —— 呢個系統幫你答下一條問題：
**「呢個回調，值唔值得買？幾錢買？止蝕擺邊？上方目標幾多？」**

> 核心立場：**寧願錯過，唔好做錯。**
> 大部分當日大升股的回調都唔應該買 —— 系統會直接講「避免」，並解釋原因。

---

## 目錄

- [核心功能](#核心功能)
- [評分模型](#評分模型)
- [交易計劃是怎樣算出來的](#交易計劃是怎樣算出來的)
- [資料來源](#資料來源)
- [本機啟動](#本機啟動)
- [Supabase 設定](#supabase-設定)
- [部署到 Vercel](#部署到-vercel)
- [專案結構](#專案結構)
- [調參指南](#調參指南)
- [風險聲明](#風險聲明)

---

## 核心功能

| 功能 | 說明 |
| --- | --- |
| **今日掃描** | 8 個預設策略，每次掃描整個美股市場 |
| **5日強勢** | 一週升 12%+、成交活躍 —— 多日趨勢確立，回調才有得接 |
| **強勢回調** | 一週強勢但今日回落 —— 核心策略：上升趨勢中的洗盤，唔係破位 |
| **盤前優先** | 美股盤前時段自動切換到「盤前異動」並改用跳空幅度評分，因為盤前睇昨日升幅冇意義 |
| **雙源 K 線** | TradingView WebSocket 為主（200ms）、Yahoo 為副；兩者皆失效才降級為報價快照 |
| **漸進式覆核** | 列表先用快照分數即時顯示（0.7 秒），再由瀏覽器逐隻為前 6 名拉 5 分鐘 K 線覆核，通過的顯示 ✓ |
| **交易時段優勢** | 按美東時段分段（開盤亂流／黃金窗口／午盤拉鋸／尾盤趨勢），並換算成香港時間 —— HK 22:45–00:00 係黃金窗口 |
| **即時新聞** | Google News RSS + Yahoo RSS 合併去重，自動過濾期權鏈與持股申報噪音，用來解釋「為什麼今天在漲」 |
| **AI 解讀** | DeepInfra 上的 DeepSeek，把量化快照＋新聞標題變成 3–4 句人話判斷（可選，需 API key） |
| **自動更新** | 開市中每 60 秒刷新掃描、每 30 秒刷新個股 |
| **每秒報價** | 用 SSE 串流 TradingView 的 tick：個股 header 即時跳價、正在形成的 K 線逐秒更新、掃描榜前 8 隻即時跳價 |
| **多時間框架** | 1秒／5秒／15秒／1分／5分／15分／1時／日／週／月，即場切換 |
| **十字讀數** | 游標指到任何一根 K 線，左上角顯示開高低收、該根自身升跌%、MA5/MA10/MA20/VWAP 數值 |
| **富途式版面** | 價格與成交量分成上下兩個窗格、MA5/10/20 均線、左上角緊湊讀數 |
| **多因子評分** | 六大維度 0–100 分，逐項列出得分理由與具體數字，唔係黑盒 |
| **風險燈號** | 獨立於評分的 1–5 風險等級（細價股、低流通、熔斷、稀釋風險） |
| **交易計劃** | 入場區間、止蝕、目標 1／2、股數、名義金額、單筆風險金額、R:R 品質 |
| **軟性觸發條件** | 落單前要滿足咩條件（縮量、更高低點、守住 VWAP），唔係一句「買入」 |
| **5 分鐘 K 線圖** | VWAP／EMA9／EMA20 疊加，入場／止蝕／目標畫成價格線 |
| **觀察名單** | 儲存目標價與止蝕，即時追蹤距入場價還差幾多 |
| **交易日誌** | 記錄每筆交易，自動計勝率、平均 R、盈虧比，**並按入場評分分組統計** |
| **優雅降級** | 上游行情限流時仍然出報告；缺失的因子按「可用權重」重新正規化，唔會當成 0 分拖低評分 |

### 點解交易紀錄要按評分分組？

呢個係整個系統的回饋迴路：如果「評分 ≥ 72」的交易勝率同平均 R 都明顯高過「< 50」，
代表模型對你有效；相反就係時候調參數。冇呢個數據，所有評分都只係感覺。

---

## 評分模型

總分 0–100，由六個維度相加，再用**硬性上限**壓制：

| 維度 | 權重 | 睇咩 |
| --- | --- | --- |
| 動能質量 | 20 | RVOL、流通股換手率、當日升幅是否落在可交易區間 |
| 趨勢結構 | 25 | VWAP 位置、EMA9/20/50 排列、距今日高點、高低點序列 |
| 回調質量 | 20 | **回調深度（2–5% 最佳）**、回調時成交量是否收縮、支撐匯合 |
| 催化劑 | 15 | 新聞新鮮度與類型（FDA／合約 vs 增發／稀釋）、盤前表現 |
| 相對強度 | 10 | 相對 SPY 超額升幅、一個月趨勢 |
| 風險與可交易性 | ±12 | 流通股、股價、流動性、ATR%、稀釋風險（可扣分） |

### 硬性上限（比加分更重要）

一隻股票就算動能爆燈，只要觸犯以下任何一項，分數就會被壓低：

| 條件 | 上限 | 原因 |
| --- | --- | --- |
| 股價 < $1 | 20 | 仙股 |
| 成交量 < 30 萬股 | 30 | 出唔到貨 |
| **回調超過高位 15%** | 40 | 動能已死，係接刀唔係回調 |
| 當日升幅 < 3% | 45 | 根本唔夠強 |
| 失守 VWAP 且均線走弱 | 48 | 當日買家全部虧損 |
| RVOL < 1.2 | 52 | 冇資金參與 |
| 出現增發／稀釋新聞 | 55 | 反彈會被新股供應壓死 |

### 結論門檻

評分權重總和為 100（RVOL 22／當日幅度 18／可交易性 14／盤前 8／相對大市 14／多日趨勢 10／距高點 14），
同深度分析共用同一組門檻。注意「強勢回調」模式下 RVOL 評分係**倒轉**的：縮量回調才健康，
放量下跌反而扣分。

| 分數 | 結論 | 意思 |
| --- | --- | --- |
| ≥ 72 | 強力回調買入 | 動能、結構、量能同時配合 |
| 61–71 | 可回調買入 | 有條件，但要等確認訊號 |
| 50–60 | 觀察等觸發 | 放入名單，未到可買位置 |
| < 50 | 避免 | 風報比不對稱 |

---

### 兩層評分：快照 vs 深度

| | 快照分數 | 深度分數（✓） |
| --- | --- | --- |
| 資料 | 篩選器報價 + VWAP + 日高／日低 + 1 週表現 | 加 42 根 5 分鐘 K 線 |
| 速度 | 0.5–0.8 秒（全市場） | 每隻約 0.4–1 秒 |
| 睇得到 | RVOL、升幅、換手、VWAP 位置、距高點、多日趨勢 | 再加 EMA 排列、回調量能收縮、高低點結構 |
| 用途 | 快速排序 100 隻 | 決定頭幾隻值唔值得落單 |

列表頭 6 名會自動升級為深度分數並顯示 **✓**，其餘保留快照分數 — 所以排名會喺載入後幾秒內微調，屬正常。

## 交易計劃是怎樣算出來的

```
支撐 = max(VWAP, EMA9, EMA20, 最近 8 根 K 的最低點)   ← 只取低於現價者
若支撐距現價 > 3.5% → 支撐 = 現價 × 0.965            ← 唔會叫你在天花板等

入場區間 = 支撐 × [0.9975, 1.0025]
風險單位 R = clamp(1.1 × ATR(5m), 1% × 價, 4.5% × 價)  ← 關鍵：設上限
止蝕 = 入場低 − R，並容許放到最近擺動低點之下，但總寬度上限 5.5%
目標 1 = clamp(今日高點, 入場 + 1.2R, 入場 + 6R)
目標 2 = 目標 1 + 0.8 × (目標 1 − 入場)
股數 = min(帳戶 × 風險% ÷ 每股風險, 帳戶 ÷ 入場價)
```

**R:R 品質**：
- `≥ 2.0` 良好
- `1.4–1.9` 勉強（會出黃色警示）
- `< 1.4` 唔建議（會出紅色警示，叫你跳過或等更好價位）

止蝕寬度上限 5.5% 係刻意設計：日內交易止蝕放到 8–10% 嘅話，每筆贏都變成擲毫。

---

## 資料來源

| 用途 | 來源 | 備註 |
| --- | --- | --- |
| 全市場篩選、報價、流通股、盤前、VWAP、日高／日低、日 ATR | **TradingView 篩選器** | 免 key，一次請求拿全市場 |
| **5 分鐘 K 線（主要）** | **TradingView chart WebSocket** | 免 key，實測 200ms 拿到 300 根，含成交量 |
| 5 分鐘 K 線（後備） | Yahoo Finance chart API | 有盤前盤後，但對數據中心 IP 極易 429 |
| 新聞 | Yahoo Finance RSS | 免 key，用關鍵字分類催化劑 |
| 交易時段／假期 | **本地交易所曆** | 內建 2026–2027 NYSE 假期與半日市，唔靠網絡 |

### 點解 RVOL 要自己算？

TradingView 的 `relative_volume_10d_calc` 欄位經常回傳四位數的荒謬值（實測見過 1553×）。
本系統用 `成交量 ÷ 10 日平均量 ÷ 當日已過時段比例` 自行計算，結果與直覺一致。

### 時間框架：為什麼秒線是「累積」出來的

TradingView 的 WebSocket 對未付費 session 只准 1 分以上的解析度，請求 `1S/5S/15S` 會回
`seconds_not_entitled`。所以秒線不是歷史數據，而是由每秒的即時 tick 在瀏覽器端砌出來：
切到「1秒」之後開始累積，等幾秒就會一根一根長出來。1 分／15 分／1 時／日／週／月
則是向 `/api/bars` 取 TradingView 的歷史 K 線（日以上沒有 VWAP，只畫 EMA9/EMA20）。

### 每秒報價是怎樣做到的

瀏覽器無法直接連 TradingView 的報價 socket（握手綁定 `Origin: tradingview.com`），而「每秒開一次 HTTP」
等於每秒開一條 WebSocket，會即刻被限流。所以：

```
瀏覽器 ──EventSource──▶ /api/stream/[symbol] ──WebSocket──▶ data.tradingview.com
                          （一條連線，推播所有 tick）
```

- `quote_create_session` + `quote_fast_symbols` 之後，TradingView 每 1–2 秒推一次 `qsd`/`qsf`
- 後端把 tick 轉成 SSE 的 `event: tick`，前端 `LiveProvider` 用一個連線共享給 header、圖表、統計
- Vercel function 有壽命上限，所以串流 50 秒後主動關閉，`EventSource` 會自動重連
- 掃描榜用 `?symbols=` 一次訂閱前 8 隻，仍然只有一條連線

### 為咩 K 線用 TradingView WebSocket

開發時發現一個致命問題：**Yahoo 的 chart API 對數據中心 IP（Vercel、CI、雲主機）幾乎永久 429**，
連部署在 Vercel 上都是 0 根 K 線 —— 而「回調質量」正是整個評分最核心的部分。

而 TradingView 的篩選器一直穩定，所以改用同一個 chart WebSocket 協議取 5 分鐘 K 線：

- 實測連線 41ms、拿 300 根 K 線 197ms，比 Yahoo 更快
- 免 key、免登入（`unauthorized_user_token`）
- 只回傳正常交易時段（09:30–16:00 ET），唔會有盤前雜訊干擾指標

雙源設計：TradingView 為主，Yahoo 為備（Yahoo 有盤前盤後，但會 429）。
兩者都失敗時才降級為純報價快照，並在畫面明確標示。

Yahoo 那邊仍然有完整保護：單通道排隊（900ms 間隔）、主機輪換、429 熔斷 25 秒、負快取 45 秒。
如需走自建代理可用環境變數 `YAHOO_BASE`。

---

## 本機啟動

需要 Node.js ≥ 20。

```bash
git clone https://github.com/kongmusic2026-a11y/stock.git
cd stock
pnpm install          # 或 npm install
cp .env.local.example .env.local
# 填入 Supabase URL 與 anon key（見下一節）
pnpm dev              # http://localhost:3000
```

> **分析功能唔需要 Supabase。** 冇填 env 都開得，只係觀察名單／日誌會停用。

### macOS 常見問題

如果 `next dev` 報 `Failed to load SWC binary`，係 Node 二進位的 hardened runtime 擋住未簽名的 `.node`：

```bash
find node_modules -name "*.node" -type f -exec codesign --force --sign - {} \;
```

---

## Supabase 設定

1. 開 Supabase Dashboard → **SQL Editor** → New query
2. 貼上 `supabase/migrations/0001_init.sql`（或開 `/setup` 頁按「複製 SQL」）
3. 按 **Run**（可重複執行）
4. （建議）Authentication → Providers → Email → 關掉 **Confirm email**，
   否則註冊後要先去信箱點確認連結
5. 複製 Project URL 與 anon key 到 `.env.local`

### 資料表

| 表 | 用途 | RLS |
| --- | --- | --- |
| `profiles` | 帳戶偏好、預設帳戶大小與風險% | 只可讀寫自己 |
| `watchlist` | 觀察名單 | 只可讀寫自己 |
| `trades` | 交易紀錄 | 只可讀寫自己 |
| `analysis_snapshots` | 每日分析快照（復盤用） | 公開讀，只可由 service role 寫 |

`analysis_snapshots` 需要 `SUPABASE_SERVICE_ROLE_KEY` 才會寫入。**此 key 只可放伺服器端，絕不可加 `NEXT_PUBLIC_` 前綴。**

---

## 部署到 Vercel

1. Vercel → **Add New Project** → Import 呢個 repo
2. Framework 會自動偵測為 Next.js，唔使改 build command
3. 加環境變數：

| 變數 | 必要 | 說明 |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | `https://xxxx.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✅ | `sb_publishable_...` |
| `SUPABASE_SERVICE_ROLE_KEY` | 選填 | 開啟快照功能 |
| `DEEPINFRA_API_KEY` | 選填 | 開啟 AI 解讀（deepinfra.com 免費額度） |
| `DEEPINFRA_MODEL` | 選填 | 預設 `deepseek-ai/DeepSeek-V4.1-Flash` |
| `NEXT_PUBLIC_ACCOUNT_SIZE` | 選填 | 預設 10000 |
| `NEXT_PUBLIC_RISK_PCT` | 選填 | 預設 0.75 |

4. Deploy

> 掃描頁是 `force-dynamic`，每次請求都會拉最新行情。Vercel 免費方案每次 function 執行
> 有 10 秒限制 —— 掃描通常 0.5–2 秒，個股深度分析 1–4 秒，正常唔會超時。
> 如果你改到跑幾十隻股票的批次分析，記得升級或加分頁。

### 部署後檢查清單

- [ ] 首頁見到「掃描 N 隻」而唔係錯誤訊息
- [ ] 點入任何一隻股票，見到 5 分鐘 K 線圖
- [ ] `/setup` 可以複製 SQL
- [ ] 註冊／登入成功
- [ ] 加入觀察名單後重新載入仍然在

---

## 專案結構

```
app/
  page.tsx                 今日掃描（伺服器端渲染）
  stock/[symbol]/page.tsx  個股深度分析
  watchlist/  journal/  login/  setup/
  api/scan     全市場掃描
  api/analyze  單股分析
  api/clock    交易時段
components/
  ScanTable  CandleChart  TradePlanCard  RiskPanel  JournalClient  …
lib/
  analysis/engine.ts   ← 評分＋交易計劃（核心）
  analysis/indicators.ts  EMA / RSI / ATR / VWAP / 擺動結構
  analysis/chart.ts       圖表資料轉換
  market/tradingview.ts   篩選器
  market/yahoo.ts         K 線（含限流控制）
  market/clock.ts         交易所曆
  market/news.ts          新聞＋催化劑分類
supabase/migrations/0001_init.sql
scripts/mock-yahoo.mjs    本機開發用的 Yahoo 模擬服務
scripts/shots.mjs         Playwright 視覺檢查
```

---

## 調參指南

全部集中在 `lib/analysis/engine.ts` 的 `TUNING`：

```ts
export const TUNING = {
  verdict: { strong: 72, buy: 61, wait: 50 },  // 結論門檻
  minPrice: 1,                                  // 最低股價
  minVolume: 300_000,                           // 最低成交量
  dip: { shallow: 0.5, sweetTop: 5, okTop: 8, maxTop: 12, broken: 15 },
};
```

想更保守 → 門檻調高（例如 78 / 66 / 55）、`minVolume` 調到 1,000,000、`broken` 調到 10。

想更進取 → 門檻調低，但**唔建議**調低 `minVolume` 同 `minPrice`，滑價會食掉所有優勢。

改完之後用交易日誌的「評分 vs 實際表現」表驗證，唔好靠感覺。

---

## 風險聲明

本系統是**交易輔助與復盤工具**，不是投資建議，也不保證盈利。

- 所有評分、入場價、止蝕位都是量化模型的輸出，模型會出錯
- 日內交易風險極高，細價股與低流通股可以單日腰斬
- 資料可能延遲、中斷或錯誤（尤其上游限流時，畫面會明確標示）
- 落單前請自行在券商（Webull）圖表二次確認
- 嚴守止蝕、控制倉位、單日最大虧損上限

**如果你連續幾日都違反系統給出的止蝕位，問題唔在模型，在執行。**
