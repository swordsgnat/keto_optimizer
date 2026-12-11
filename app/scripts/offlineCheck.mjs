/**
 * Checks that the built app can be installed, updates, and works offline, in headless Edge: it
 * serves app/dist itself, asks the browser whether the app can be installed (its manifest and
 * icons), and uses the app once (a barcode lookup and a food search). Then it serves two new
 * versions of the service worker, as after a deploy: one whose files don't include the page's
 * (so the page is older, and is offered the new version), then one that has them all (so the
 * page switches to it without asking). Then it stops serving and turns the network off, and
 * checks that the app still opens, keeps the meal, balances, searches foods, and finds the
 * product looked up before, and that a product never looked up gets a clear message. Last, it
 * serves the app again to download all products (Settings, "Offline use"), and checks offline
 * that the product never looked up is found, until the products are removed again, and that the
 * open-source licenses page opens offline. The "Offline use" section, once the products are
 * downloaded, is also checked for accessibility with axe-core.
 *
 * Build the food data and the app first (in app/: npm run build), then run:
 *   node app/scripts/offlineCheck.mjs <output folder> [--browser <path>]
 */
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkAccessibility, describeProblems, HELPERS, launch } from "./cdp.mjs";

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const DIST = fileURLToPath(new URL("../dist/", import.meta.url));
const PORT = 4180;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
                ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png",
                ".webmanifest": "application/manifest+json" };

const [, , outDir, ...flags] = process.argv;
if (!outDir) {
  console.error("usage: node offlineCheck.mjs <output folder> [--browser <path>]");
  process.exit(2);
}
if (!existsSync(path.join(DIST, "sw.js"))) {
  console.error("Build the app first: npm run build (in app/).");
  process.exit(2);
}

/** A new version's sw.js, served in place of the built one (see "Updates" below). */
let newWorker = null;
const sockets = new Set();
const server = createServer((request, response) => {
  const url = new URL(request.url, `http://localhost:${PORT}`);
  if (url.pathname === "/sw.js" && newWorker !== null) {
    response.writeHead(200, { "Content-Type": "text/javascript" }).end(newWorker);
    return;
  }
  const file = path.join(DIST, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
  if (!file.startsWith(DIST) || !existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(response);
});
server.on("connection", (socket) => {
  sockets.add(socket);
  socket.on("close", () => sockets.delete(socket));
});
const serve = () => new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));
await serve();
const stopServing = () => new Promise((resolve) => {
  server.close(resolve);
  for (const socket of sockets) socket.destroy();
});

const url = `http://localhost:${PORT}/`;
const browserAt = flags.indexOf("--browser");
const b = await launch(browserAt >= 0 ? flags[browserAt + 1] : EDGE, outDir, { port: 9336 });
const results = [];
const check = async (name, expression) => {
  let ok = false, detail = "";
  try { ok = await b.evaluate(`Promise.resolve(${expression}).then(Boolean)`); } catch (error) { detail = error.message; }
  results.push(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
/** The built sw.js as another version: `version`, with the app files that `keep` accepts. */
const builtWorker = readFileSync(path.join(DIST, "sw.js"), "utf8");
const workerVersion = (version, keep = () => true) => {
  const files = JSON.parse(/const APP_FILES = (\[.*?\]);/.exec(builtWorker)[1]).filter(keep);
  const source = builtWorker.replace(/const VERSION = "[^"]*";/, `const VERSION = "${version}";`)
                            .replace(/const APP_FILES = \[.*?\];/, `const APP_FILES = ${JSON.stringify(files)};`);
  if (!source.includes(`"${version}"`)) throw new Error("sw.js isn't as expected: no VERSION to change");
  return source;
};
const entryScript = /<script[^>]* src="\.\/([^"]+)"/.exec(readFileSync(path.join(DIST, "index.html"), "utf8"))[1];
const workerState = `navigator.serviceWorker.getRegistration().then((reg) => reg.waiting === null && reg.installing === null
  && reg.active?.state === "activated" && navigator.serviceWorker.controller === reg.active)`;
const appCaches = "caches.keys().then((names) => names.filter((name) => name.startsWith('app-')).join())";
const text = (selector) => `(document.querySelector(${JSON.stringify(selector)})?.textContent ?? "").replace(/\\s+/g, " ").trim()`;
const network = (offline) => b.send("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1,
                                                                           uploadThroughput: -1 });
const barcodeFilesKept = `caches.open("data").then((cache) => cache.keys())
  .then((keys) => keys.filter((r) => r.url.includes("/data/barcodes/")).length)`;
const addByBarcode = async (digits) => {
  await b.evaluate(`$click(".side-tab", "Your meal")`);
  await b.evaluate(`$click("button", "Add an ingredient")`);
  await b.waitFor("document.querySelector('dialog[open] #barcode-digits')", "the add sheet");
  await b.evaluate(`$type("#barcode-digits", ${JSON.stringify(digits)})`);
  await b.waitFor("!document.querySelector('.inline-form button[type=submit]').disabled", "the food data");
  await b.evaluate(`$click(".inline-form button[type=submit]")`);
};

try {
  await b.navigate(url);
  await b.evaluate("localStorage.clear(); true");
  await b.navigate(url);
  // A page that was still loading when the service worker started isn't taken over until the
  // next visit, as in real use; so wait for the worker, then load the app again.
  await b.waitFor("navigator.serviceWorker.getRegistration().then((reg) => reg?.active?.state === 'activated')",
                  "the service worker to start", 60000);
  await b.navigate(url);
  await b.evaluate(HELPERS);
  await b.waitFor("navigator.serviceWorker.controller", "the service worker to take over", 30000);
  await b.waitFor(`(async () => {
    const names = await caches.keys();
    const data = await caches.open("data");
    return names.some((name) => name.startsWith("app-")) && Boolean(await data.match("data/generic.json"));
  })()`, "the app and food data to be kept", 60000);
  await check("the app's files are kept on the device", `(async () => {
    const name = (await caches.keys()).find((key) => key.startsWith("app-"));
    const keys = await (await caches.open(name)).keys();
    return keys.some((r) => r.url.endsWith(".wasm")) && keys.some((r) => r.url.endsWith("index.html"));
  })()`);
  const manifest = await b.send("Page.getAppManifest");
  const { installabilityErrors } = await b.send("Page.getInstallabilityErrors");
  const problems = [...manifest.errors.map((e) => e.message), ...installabilityErrors.map((e) => e.errorId)];
  results.push(`${problems.length === 0 ? "PASS" : "FAIL"}  the browser can install the app${problems.length ? `  (${problems.join("; ")})` : ""}`);

  // Use the app online: a barcode (keeps its data file) and a food from the search.
  await addByBarcode("044100105401");
  await b.waitFor(`${text(".product h3")} === "Heavy Cream"`, "heavy cream");
  await b.evaluate(`$click(".product .actions button", "Add")`);
  await b.waitFor("document.querySelectorAll('.ingredient').length === 1", "cream added");
  await b.evaluate(`$click("button", "Add an ingredient")`);
  await b.waitFor("document.querySelector('dialog[open]')", "the add sheet");
  await b.evaluate(`$click("[role=tab]", "Search foods")`);
  await b.waitFor("document.querySelector('#food-search')", "search");
  await b.evaluate(`$type("#food-search", "chicken breast roasted")`);
  await b.waitFor(`$all(".results .choice-button").length > 0`, "results");
  await b.evaluate(`$all(".results .choice-button")[0].click(); true`);
  await b.waitFor("document.querySelector('#generic-amount')", "amount");
  await b.evaluate(`$click(".product .actions button", "Add")`);
  await b.waitFor("document.querySelectorAll('.ingredient').length === 2", "chicken added");

  // Updates. A new version whose files don't include this page's script: the page is older, so
  // the new version is offered. The page looks for one when it's shown again.
  newWorker = workerVersion("update-1", (file) => file !== entryScript);
  await b.evaluate("window.notReloaded = true; document.dispatchEvent(new Event('visibilitychange')); true");
  await b.waitFor(`${text(".update-notice")}.includes("new version")`, "the new version to be offered", 60000);
  await check("a page of an older version is offered the new one", `${workerState}.then((settled) => !settled)`);
  await b.shot("update-offered", { full: false });
  await b.evaluate(`$click(".update-notice button", "Reload")`);
  await b.waitFor("!window.notReloaded && document.querySelector('h1')", "the page to reload", 30000);
  await b.evaluate(HELPERS);
  await b.waitFor(workerState, "the new version to be in charge");
  await check("Reload switches to it, and keeps the meal", `${appCaches}.then((names) => names === "app-update-1"
    && !document.querySelector(".update-notice") && document.querySelectorAll(".ingredient").length === 2)`);
  // Then one that has all of the page's files: the page is already that version, so it switches without asking.
  newWorker = workerVersion("update-2");
  await b.evaluate("window.notReloaded = true; document.dispatchEvent(new Event('visibilitychange')); true");
  await b.waitFor(`${appCaches}.then((names) => names === "app-update-2")`, "the second new version", 60000);
  await b.waitFor(workerState, "the second new version to be in charge");
  await check("a page that is already the new version switches to it without asking",
              `window.notReloaded === true && !document.querySelector(".update-notice")`);

  // Offline: no server, and no network.
  await stopServing();
  await b.send("Network.enable");
  await network(true);
  await b.navigate(url);
  await b.evaluate(HELPERS);
  await b.waitFor("document.querySelector('h1')", "the app to open offline", 30000);
  await check("the app opens offline", `${text("h1")} === "Keto Balance" && !navigator.onLine`);
  await check("the meal is still there", "document.querySelectorAll('.ingredient').length === 2");

  await b.evaluate(`$click("button.balance")`);
  await b.waitFor("document.querySelector('#side-balanced .line, .problem')", "Balance's answer", 60000);
  await check("Balance works offline", `document.querySelectorAll("#side-balanced .line").length === 2
    && ${text("#side-balanced .status")} === "On target"`);
  await b.shot("offline-balanced");

  await addByBarcode("044100105401");
  await b.waitFor("document.querySelector('.product h3, .error')", "the lookup");
  await check("a product looked up before is found offline", `${text(".product h3")} === "Heavy Cream"`);
  await b.evaluate(`$click(".close")`);

  await addByBarcode("0688267061509");
  await b.waitFor("document.querySelector('.product h3, .error')", "the lookup");
  await check("a product never looked up says why it can't be found", `${text(".barcode-tab .error")}.includes("you're offline")
    && ${text(".barcode-tab .error")}.includes("download all products in Settings")`);
  await b.shot("offline-unknown-barcode", { full: false });
  await b.evaluate(`$click("[role=tab]", "Search foods")`);
  await b.waitFor("document.querySelector('#food-search')", "search");
  await b.evaluate(`$type("#food-search", "butter salted")`);
  await b.waitFor(`$all(".results .choice-button").length > 0 || document.querySelector(".search-tab .error")`, "results");
  await check("food search works offline", `$all(".results .choice-button").length > 0`);
  await b.evaluate(`$click(".close")`);

  // Online again: download all products, as before going somewhere without signal.
  await serve();
  await network(false);
  await b.evaluate(`$click("button", "Settings")`);
  await b.waitFor(`$text(".offline button", "Download all products")`, "the offer to download all products", 30000);
  await check("the offer gives the size", `${text(".offline button")}.startsWith("Download all products (")
    && ${text(".offline button")}.endsWith(" MB)")`);
  await b.evaluate(`$click(".offline button", "Download all products")`);
  await b.waitFor(`document.querySelector(".offline progress")`, "the download to start");
  await b.shot("offline-downloading");
  await b.waitFor(`${text(".offline")}.includes("All products with a barcode are on this device")`, "the download", 300000);
  await check("every barcode file is on the device", `${barcodeFilesKept}.then((count) => count === 1000)`);
  await b.shot("offline-downloaded");
  const axe = await checkAccessibility(b, ".offline");
  results.push(`${axe.problems.length === 0 ? "PASS" : "FAIL"}  accessibility: all products kept for offline use`
               + `${axe.problems.length ? `  (${describeProblems(axe.problems)})` : ""}`
               + `${axe.toCheck.length ? `  [axe couldn't decide, check by eye: ${describeProblems(axe.toCheck)}]` : ""}`);

  // Offline again: the product never looked up is found now.
  await stopServing();
  await network(true);
  await b.navigate(url);
  await b.evaluate(HELPERS);
  await b.waitFor("document.querySelector('h1')", "the app to open offline", 30000);
  await addByBarcode("0688267061509");
  await b.waitFor("document.querySelector('.product h3, .error')", "the lookup");
  await check("with all products downloaded, one never looked up is found offline", `${text(".product h3")} === "Sour Cream"`);
  await b.evaluate(`$click(".close")`);
  await b.evaluate(`$click("button", "Settings")`);
  await b.waitFor(`$text(".offline button", "Remove them from this device")`, "the downloaded products");
  await b.evaluate(`$click(".offline button", "Remove them from this device")`);
  await b.waitFor(`$text(".offline button", "Download all products")`, "the products to be removed");
  await check("removing them leaves no barcode files", `${barcodeFilesKept}.then((count) => count === 0)`);

  // The open-source licenses (the footer's link) open offline as themselves, not as the app.
  await b.navigate(`${url}licenses.html`);
  await b.waitFor("document.querySelector('h1')", "the licenses page offline", 30000);
  await check("the open-source licenses open offline", `${text("h1")} === "Open-source licenses" && !navigator.onLine`);
} catch (error) {
  results.push(`STOPPED: ${error.message}`);
  try {
    results.push(await b.evaluate(`(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      return "service worker: " + JSON.stringify({ registered: Boolean(reg), installing: reg?.installing?.state,
        waiting: reg?.waiting?.state, active: reg?.active?.state, controlled: Boolean(navigator.serviceWorker.controller),
        caches: await caches.keys() });
    })()`));
    await b.shot("offline-failure", { full: false });
  } catch { /* ignore */ }
} finally {
  console.log(results.join("\n"));
  if (b.logs.length) console.log("\nBrowser messages:\n" + b.logs.join("\n"));
  await b.close();
  await stopServing().catch(() => {});
}
process.exitCode = results.every((line) => line.startsWith("PASS")) ? 0 : 1;
