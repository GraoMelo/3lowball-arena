// Real-browser smoke of the staged public artifact. No outbound requests allowed.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";
import { fileURLToPath } from "node:url";

const stage = resolve(process.argv[2] || "");
if (!process.argv[2] || !process.env.GLASS_EVIDENCE_DIR) throw new Error("Usage: GLASS_EVIDENCE_DIR=... node smoke.mjs STAGED_PUBLIC_DIRECTORY");
const out = resolve(process.env.GLASS_EVIDENCE_DIR);
await mkdir(out, { recursive: true });
const mime = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    const path = resolve(stage, `.${pathname === "/" ? "/index.html" : pathname}`);
    if (!path.startsWith(stage + sep)) throw new Error("Outside stage");
    const data = await readFile(path);
    res.writeHead(200, { "Content-Type": mime[extname(path)] || "application/octet-stream" });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
const evidence = { checks: [], externalRequests: [], pageErrors: [], consoleErrors: [], screenshots: [], browser: null };
const check = name => { evidence.checks.push(name); console.log(`PASS ${name}`); };
async function ready(page, mode = "auto") {
  await page.waitForFunction(mode => document.documentElement.dataset.liquidGlass === "ready" && document.documentElement.dataset.glassMode === mode, mode);
  if (mode !== "solid") await page.waitForFunction(() => document.querySelectorAll(".lq-mounted .liqui-glass").length > 0);
}
async function screenshot(page, name) {
  await page.screenshot({ path: resolve(out, name), fullPage: true });
  evidence.screenshots.push(name);
}
async function context(options = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...options });
  await ctx.route("**/*", route => {
    const url = route.request().url();
    if (!url.startsWith(base + "/")) { evidence.externalRequests.push(url); return route.abort(); }
    return route.continue();
  });
  ctx.on("page", page => {
    page.on("pageerror", error => evidence.pageErrors.push(error.message));
    page.on("console", msg => { if (msg.type() === "error") evidence.consoleErrors.push(msg.text()); });
  });
  return ctx;
}
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  evidence.browser = browser.version();
  for (const [name, width, height] of [["desktop", 1440, 1000], ["phone", 390, 844]]) {
    const ctx = await context({ viewport: { width, height } });
    const page = await ctx.newPage();
    await page.goto(base + "/", { waitUntil: "networkidle" });
    await ready(page);
    assert.equal(await page.getAttribute("html", "data-liqui-version"), "0.8.0");
    assert.ok(await page.locator(".submit-card.lq-mounted").count());
    check(`${name}: actual Liqui surface in submission form`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name} horizontal overflow`);
    await screenshot(page, `after-${name}.png`);
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains("skip-link")), true,
      `First keyboard target: ${await page.evaluate(() => document.activeElement.outerHTML)}`);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.id), "pick-files");
    check(`${name}: keyboard skip link reaches native file control`);
    if (name === "phone") {
      await page.locator("#nav-toggle").click();
      assert.equal(await page.getAttribute("#nav-toggle", "aria-expanded"), "true");
      await page.locator("#site-nav a[href='#history']").click();
      await page.locator("#page-history").waitFor({ state: "visible" });
      assert.equal(await page.getAttribute("#nav-toggle", "aria-expanded"), "false");
      check("phone: mobile menu opens, navigates and closes");
    }

    for (const route of ["history", "catalog", "about", "docs", "issue-exporter", "arena"]) {
      await page.goto(base + "/#" + route);
      await ready(page);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name} overflow on ${route}`);
      check(`${name}: route ${route}`);
    }
    for (const mode of ["solid", "frost", "auto"]) {
      await page.locator("#glass-quality").selectOption(mode);
      await ready(page, mode);
      if (mode === "solid") await page.waitForFunction(() => !document.querySelector(".lq-mounted"));
      check(`${name}: material ${mode}`);
    }
    await page.reload({ waitUntil: "networkidle" });
    await ready(page);
    check(`${name}: preference survives reload`);

    // Original harmless source fixture is analyzed as text, never executed.
    await page.locator("#input-files").setInputFiles({ name: "glass_fixture.py", mimeType: "text/x-python", buffer: Buffer.from('import json\n\ndef describe(value):\n    return json.dumps({"value": value})\n') });
    await page.locator("#submit-project").click();
    await page.locator("#results-section").waitFor({ state: "visible", timeout: 30000 });
    const reportPromise = page.waitForEvent("download");
    await page.locator("#download-report").click();
    const report = await reportPromise;
    await report.saveAs(resolve(out, `${name}-report.json`));
    assert.ok((await readFile(resolve(out, `${name}-report.json`))).length > 100);
    check(`${name}: local analysis and report download`);

    await page.goto(base + "/#issue-exporter");
    const fixture = fileURLToPath(new URL("../../fixtures/share-v1.json", import.meta.url));
    await page.locator("#issue-file-input").setInputFiles(fixture);
    await page.locator("#issue-summary").waitFor({ state: "visible" });
    await page.locator("#issue-dest-input").fill("OWNER/REPO");
    await page.locator("#issue-dest-apply").click();
    await page.locator(".select-topic:not(:disabled)").first().click();
    await page.locator("#issue-preview-panel").waitFor({ state: "visible" });
    assert.ok((await page.locator("#issue-body-out").textContent()).length > 100);
    const downloadPromise = page.waitForEvent("download");
    await page.locator("#issue-download-json").click();
    const download = await downloadPromise;
    const jsonPath = resolve(out, `${name}-share.json`);
    await download.saveAs(jsonPath);
    const share = JSON.parse(await readFile(jsonPath, "utf8"));
    assert.equal(share.origin, null);
    check(`${name}: share import, destination, preview, local export with origin omitted`);
    await screenshot(page, `exporter-${name}.png`);
    await ctx.close();
  }

  for (const [name, options, mode, init] of [
    ["reduced-motion", { reducedMotion: "reduce" }, "frost"],
    ["forced-colors", { forcedColors: "active" }, "solid"],
    ["reduced-transparency", {}, "solid", () => {
      const original = window.matchMedia.bind(window);
      window.matchMedia = query => query === "(prefers-reduced-transparency: reduce)" ? { matches: true, addEventListener() {} } : original(query);
    }],
  ]) {
    const ctx = await context(options);
    if (init) await ctx.addInitScript(init);
    const page = await ctx.newPage();
    await page.goto(base + "/#arena");
    await ready(page, mode);
    check(`${name}: ${mode}${init ? " (simulated media signal)" : ""}`);
    await ctx.close();
  }
  for (const [name, init, state] of [
    ["suspended animation frames", () => { window.requestAnimationFrame = () => 1; }, "ready"],
    ["missing observer", () => { window.IntersectionObserver = undefined; }, "fallback"],
  ]) {
    const ctx = await context();
    await ctx.addInitScript(init);
    const page = await ctx.newPage();
    await page.goto(base + "/#arena");
    await page.waitForFunction(state => document.documentElement.dataset.liquidGlass === state, state);
    assert.ok(!/Loading/.test(await page.locator("#glass-runtime-status").textContent()));
    await page.locator("#pick-files").waitFor({ state: "visible" });
    check(`startup: ${name} (injected capability scenario)`);
    await ctx.close();
  }
  assert.deepEqual(evidence.externalRequests, [], "no outbound requests");
  assert.deepEqual(evidence.pageErrors, [], "no uncaught runtime errors");
  assert.deepEqual(evidence.consoleErrors, [], "no console/CSP errors");
  check("zero external requests, runtime errors and console errors");
  evidence.result = "PASS";
} catch (error) {
  evidence.result = "FAIL";
  evidence.failure = error.stack;
  throw error;
} finally {
  await writeFile(resolve(out, "smoke.json"), JSON.stringify(evidence, null, 2) + "\n");
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
