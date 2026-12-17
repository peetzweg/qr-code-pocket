// Imports every dummy code in test/codes/fixtures.ts through the app, headless, and fails on any miss.
//   pnpm test                    all fixtures
//   pnpm test -- --only DataBar  the ones whose name contains "DataBar"
// Needs Chrome (preinstalled on GitHub's runners). Writes test/out/codes.png, a picture of the results.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : undefined;
const server = await createServer({ logLevel: "error", server: { port: 0, host: "127.0.0.1" } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: "chrome" });
let failed = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(`${base}test/codes/${only ? `?only=${encodeURIComponent(only)}` : ""}`);
  await page.waitForFunction(() => window.__results, null, { timeout: 300_000, polling: 500 });
  const results = await page.evaluate(() => window.__results);
  for (const r of results) {
    console.log(`${r.ok ? "✓" : "✗"} ${r.name.padEnd(34)} ${r.format.padEnd(12)} ${r.variant}`);
    for (const f of r.failed) console.log(`    ✗ ${f}`);
  }
  failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} of ${results.length} passed`);
  mkdirSync("test/out", { recursive: true });
  await page.screenshot({ path: "test/out/codes.png", fullPage: true });
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
