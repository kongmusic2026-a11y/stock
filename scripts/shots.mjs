/**
 * Visual QA: capture the main screens at desktop + mobile widths.
 *   node scripts/shots.mjs [baseUrl] [outDir]
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.argv[2] ?? "http://localhost:3210";
const OUT = process.argv[3] ?? "/tmp/shots";
mkdirSync(OUT, { recursive: true });

const PAGES = [
  { path: "/", name: "home", full: true },
  { path: "/stock/SOFI", name: "stock", full: true },
  { path: "/?preset=squeeze", name: "preset-squeeze", full: false },
  { path: "/setup", name: "setup", full: false },
  { path: "/watchlist", name: "watchlist", full: false },
  { path: "/journal", name: "journal", full: false },
  { path: "/login", name: "login", full: false },
];

const browser = await chromium.launch();

for (const vp of [
  { name: "desktop", width: 1440, height: 1000 },
  { name: "mobile", width: 390, height: 844 },
]) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
    locale: "zh-HK",
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));

  for (const p of PAGES) {
    if (vp.name === "mobile" && !["/", "/stock/SOFI"].includes(p.path)) continue;
    try {
      await page.goto(BASE + p.path, { waitUntil: "domcontentloaded", timeout: 90_000 });
      await page.waitForTimeout(1200);
      const file = `${OUT}/${p.name}-${vp.name}.png`;
      await page.screenshot({ path: file, fullPage: p.full });
      console.log("shot", file);
    } catch (e) {
      console.log("FAIL", p.path, String(e).slice(0, 200));
    }
  }

  if (errors.length) {
    console.log(`--- console errors (${vp.name}) ---`);
    for (const e of [...new Set(errors)].slice(0, 12)) console.log("  ", e.slice(0, 220));
  }
  await ctx.close();
}

await browser.close();
