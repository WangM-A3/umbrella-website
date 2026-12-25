import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const projectRoot = resolve(import.meta.dirname, "..");
const outRoot = join(projectRoot, "out");
const playwrightEntry = join(
  process.env.APPDATA || "",
  "npm",
  "node_modules",
  "playwright",
  "index.mjs",
);
const { chromium } = await import(pathToFileURL(playwrightEntry).href);

function findChromiumExecutable() {
  const root = join(process.env.LOCALAPPDATA || "", "ms-playwright");
  if (!existsSync(root)) return undefined;
  for (const directory of readdirSync(root).sort().reverse()) {
    if (!directory.startsWith("chromium-")) continue;
    const candidate = join(root, directory, "chrome-win64", "chrome.exe");
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".woff2": "font/woff2",
};

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url || "/", "http://127.0.0.1");
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith("/")) pathname += "index.html";
    let target = normalize(join(outRoot, pathname));
    if (!target.startsWith(outRoot)) {
      response.statusCode = 403;
      response.end("Forbidden");
      return;
    }
    if (!existsSync(target) && existsSync(join(target, "index.html"))) {
      target = join(target, "index.html");
    }
    const content = await readFile(target);
    response.statusCode = 200;
    response.setHeader(
      "content-type",
      contentTypes[extname(target).toLowerCase()] || "application/octet-stream",
    );
    response.end(content);
  } catch {
    response.statusCode = 404;
    response.end("Not found");
  }
});

await new Promise((resolveListen, rejectListen) => {
  server.once("error", rejectListen);
  server.listen(0, "127.0.0.1", resolveListen);
});
const baseUrl = `http://127.0.0.1:${server.address().port}`;
const outputDir = join(projectRoot, "output");
await mkdir(outputDir, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: findChromiumExecutable(),
});
const reports = [];

try {
  for (const viewport of [
    { name: "desktop", width: 1440, height: 960 },
    { name: "mobile", width: 390, height: 844 },
  ]) {
    const page = await browser.newPage({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: 1,
    });
    const consoleErrors = [];
    const httpErrors = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("response", (response) => {
      if (response.status() >= 400) {
        httpErrors.push(`${response.status()} ${response.url()}`);
      }
    });

    await page.goto(`${baseUrl}/mge-browser/`, { waitUntil: "networkidle" });
    const landing = await page.evaluate(() => ({
      title: document.title,
      statusBar: document.querySelector(".notice")?.textContent?.trim() || "",
      heading: document.querySelector("h1")?.textContent?.trim() || "",
      imageLoaded: (() => {
        const image = document.querySelector(".hero-visual img");
        return Boolean(image && image.complete && image.naturalWidth > 0);
      })(),
      oldDisclaimerAbsent: !(document.body.innerText || "").includes(
        "流程演示版 / 样例数据 / 不构成交易要约",
      ),
      downloadLink: [...document.querySelectorAll("a")].some(
        (link) =>
          link.href.includes(
            "github.com/WangM-A3/umbrella-website/releases/download",
          ) &&
          link.href.includes("mge-browser-v0.3.0-poc.20") &&
          link.textContent.includes("下载 Windows 客户版"),
      ),
      externalSiteLink: [...document.querySelectorAll("a")].some(
        (link) =>
          link.href === "https://select.silicon-army.cn/global?lang=zh",
      ),
      overflow:
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    }));
    await page.selectOption("#sandbox-scenario", "submit");
    await page.click("#sandbox-run");
    await page.waitForSelector("#sandbox-confirmation:not([hidden])");
    const sandboxPending = await page.evaluate(
      () => document.querySelector("#sandbox-decision")?.textContent?.trim() || "",
    );
    await page.click("#sandbox-reject");
    await page.waitForFunction(() =>
      document
        .querySelector("#sandbox-decision")
        ?.textContent?.includes("CONFIRMATION DENIED"),
    );
    const sandbox = await page.evaluate(() => ({
      decision: document
        .querySelector("#sandbox-decision")
        ?.textContent?.trim() || "",
      failClosed:
        (document.querySelector("#sandbox-json")?.textContent || "").includes(
          "confirmation_denied",
        ) &&
        (document.querySelector("#sandbox-json")?.textContent || "").includes(
          '"writes": 0',
        ),
      overflow:
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    }));
    await page.screenshot({
      path: join(outputDir, `mge-landing-${viewport.name}.png`),
    });

    await page.goto(`${baseUrl}/products/`, { waitUntil: "networkidle" });
    const products = await page.evaluate(() => ({
      hasMge: [...document.querySelectorAll("a")].some(
        (link) =>
          link.getAttribute("href") ===
            "/product_detail.html?id=mge-browser" &&
          link.textContent.includes("MGE Browser"),
      ),
      overflow:
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    }));

    await page.goto(`${baseUrl}/product_detail.html?id=mge-browser`, {
      waitUntil: "networkidle",
    });
    await page.waitForFunction(
      () => (document.body.innerText || "").includes("MGE Browser"),
    );
    const detail = await page.evaluate(() => ({
      hasMge: (document.body.innerText || "").includes("MGE Browser"),
      hasPocStatus: (document.body.innerText || "").includes(
        "MGE Browser 客户 POC 版 0.3.0-poc.20",
      ),
      oldDisclaimerAbsent: !(document.body.innerText || "").includes(
        "流程演示版 / 样例数据 / 不构成交易要约",
      ),
      pocCta: [...document.querySelectorAll("a")].some(
        (link) =>
          link.getAttribute("href") === "/mge-browser/#poc" &&
          link.textContent.includes("预约 7 天受控 POC"),
      ),
      fullPageLink: [...document.querySelectorAll("a")].some(
        (link) =>
          link.getAttribute("href") === "/mge-browser/" &&
          link.textContent.includes("完整产品介绍"),
      ),
      overflow:
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    }));

    reports.push({
      viewport: viewport.name,
      landing,
      sandboxPending,
      sandbox,
      products,
      detail,
      consoleErrors,
      httpErrors,
    });
    await page.close();
  }
} finally {
  await browser.close();
  await new Promise((resolveClose) => server.close(resolveClose));
}

const passed = reports.every(
  (report) =>
    report.landing.title.includes("MGE Browser") &&
    report.landing.statusBar.includes(
      "MGE Browser 客户 POC 版 0.3.0-poc.20",
    ) &&
    report.landing.heading === "MGE Browser" &&
    report.landing.imageLoaded &&
    report.landing.oldDisclaimerAbsent &&
    report.landing.downloadLink &&
    report.landing.externalSiteLink &&
    !report.landing.overflow &&
    report.sandboxPending === "CONFIRMATION REQUIRED" &&
    report.sandbox.decision === "CONFIRMATION DENIED" &&
    report.sandbox.failClosed &&
    !report.sandbox.overflow &&
    report.products.hasMge &&
    !report.products.overflow &&
    report.detail.hasMge &&
    report.detail.hasPocStatus &&
    report.detail.oldDisclaimerAbsent &&
    report.detail.pocCta &&
    report.detail.fullPageLink &&
    !report.detail.overflow &&
    report.consoleErrors.length === 0 &&
    report.httpErrors.length === 0,
);

console.log(JSON.stringify({ passed, baseUrl, reports, outputDir }, null, 2));
if (!passed) process.exitCode = 1;
