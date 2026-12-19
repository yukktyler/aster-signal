import { chromium } from "playwright";

const base = (process.env.ASTER_BASE_URL || "https://aster-signal.astersignal.workers.dev").replace(/\/+$/, "");
const failures = [];
const pass = (name, detail = "") => console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
const fail = (name, error) => { failures.push({ name, error: String(error) }); console.error(`FAIL  ${name} — ${error}`); };

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  page.on("pageerror", error => fail("Browser JavaScript", error.message));
  page.on("console", msg => { if (msg.type() === "error") fail("Browser console", msg.text()); });

  const response = await page.goto(base + "/", { waitUntil: "networkidle", timeout: 30000 });
  if (!response || !response.ok()) throw new Error("Homepage HTTP " + (response?.status() ?? "no response"));
  if (!(await page.title()).includes("ASTER SIGNAL")) throw new Error("Unexpected page title: " + await page.title());
  await page.locator("#auth").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#username").waitFor({ state: "visible" });
  await page.locator("#password").waitFor({ state: "visible" });
  pass("Production homepage + username/password login UI", "HTTP " + response.status());
  await page.screenshot({ path: "artifacts/desktop-home.png", fullPage: true });

  const duplicateIds = await page.locator("[id]").evaluateAll(nodes => {
    const ids = nodes.map(node => node.id);
    return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  });
  if (duplicateIds.length) throw new Error("Duplicate DOM IDs: " + duplicateIds.join(", "));
  pass("DOM IDs are unique");

  for (const path of ["/manifest.webmanifest", "/sw.js", "/aster-mark.svg", "/aster-mask.svg", "/aster-icon-192.png", "/aster-icon-512.png", "/apple-touch-icon.png"]) {
    const asset = await page.request.get(base + path);
    if (!asset.ok()) throw new Error(path + " returned HTTP " + asset.status());
    pass("PWA asset " + path, "HTTP " + asset.status());
  }

  for (const path of ["/api/health", "/api/markets"]) {
    const api = await page.request.get(base + path);
    if (!api.ok()) throw new Error(path + " returned HTTP " + api.status());
    const data = await api.json();
    if (path === "/api/health" && data.status && data.status !== "online") throw new Error("Worker health status: " + data.status);
    if (path === "/api/markets" && !Array.isArray(data.markets)) throw new Error("markets array missing");
    pass("Public API " + path, "HTTP " + api.status());
  }

  const protectedApi = await page.request.get(base + "/api/admin/delivery");
  if (protectedApi.status() !== 401) throw new Error("Expected anonymous admin API to return 401, got " + protectedApi.status());
  pass("Admin API access control", "anonymous request rejected with 401");

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mobileResponse = await mobile.goto(base + "/", { waitUntil: "networkidle", timeout: 30000 });
  if (!mobileResponse?.ok()) throw new Error("Mobile homepage failed");
  await mobile.locator("#username").waitFor({ state: "visible" });
  const dimensions = await mobile.evaluate(() => ({ width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }));
  if (dimensions.scrollWidth > dimensions.width + 2) throw new Error("Horizontal overflow: " + JSON.stringify(dimensions));
  pass("iPhone-sized layout", "390px viewport; no horizontal overflow");
  await mobile.screenshot({ path: "artifacts/mobile-home.png", fullPage: true });

  console.log("\nASTER SIGNAL browser check: all public production checks passed.");
} catch (error) {
  fail("Production browser suite", error.stack || error.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
if (failures.length) {
  console.error("\n" + failures.length + " browser check(s) failed.");
  process.exitCode = 1;
}
