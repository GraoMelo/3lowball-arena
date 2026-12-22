// Offline baseline evidence using installed Chrome; no browser downloads.
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

if (!process.env.GLASS_EVIDENCE_DIR) throw new Error("Set GLASS_EVIDENCE_DIR outside the repository");
const out = resolve(process.env.GLASS_EVIDENCE_DIR);
await mkdir(out, { recursive: true });
const base = process.env.ARENA_TEST_URL || "http://127.0.0.1:8767/";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const requests = [];
const context = await browser.newContext();
await context.route("**/*", route => {
  const url = route.request().url();
  if (!url.startsWith(new URL(base).origin + "/")) { requests.push(url); return route.abort(); }
  return route.continue();
});
try {
  const page = await context.newPage();
  for (const [name, width, height] of [["desktop", 1440, 1000], ["phone", 390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.goto(base + "#arena", { waitUntil: "networkidle" });
    await page.screenshot({ path: resolve(out, `before-${name}.png`), fullPage: true });
  }
  await writeFile(resolve(out, "before-network.json"), JSON.stringify({ blockedExternalRequests: requests }, null, 2));
  console.log("Baseline screenshots captured; external requests:", requests.length);
} finally { await browser.close(); }
