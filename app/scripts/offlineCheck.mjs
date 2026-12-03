/**
 * Checks that the built app can be installed and works offline, in headless Edge: it serves
 * app/dist itself, asks the browser whether the app can be installed (its manifest and icons), uses
 * the app once (a barcode lookup and a food search), then stops serving and turns the network
 * off, and checks that the app still opens, keeps the meal, balances, searches foods, and finds
 * the product looked up before, and that a product never looked up gets a clear message.
 *
 * Build the food data and the app first (in app/: npm run build), then run:
 *   node app/scripts/offlineCheck.mjs <output folder> [--browser <path>]
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HELPERS, launch } from "./cdp.mjs";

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

const sockets = new Set();
const server = createServer((request, response) => {
  const url = new URL(request.url, `http://localhost:${PORT}`);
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
await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));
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
const text = (selector) => `(document.querySelector(${JSON.stringify(selector)})?.textContent ?? "").replace(/\\s+/g, " ").trim()`;
const addByBarcode = async (digits) => {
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

  // Offline: no server, and no network.
  await stopServing();
  await b.send("Network.enable");
  await b.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await b.navigate(url);
  await b.evaluate(HELPERS);
  await b.waitFor("document.querySelector('h1')", "the app to open offline", 30000);
  await check("the app opens offline", `${text("h1")} === "Keto Balance" && !navigator.onLine`);
  await check("the meal is still there", "document.querySelectorAll('.ingredient').length === 2");

  await b.evaluate(`$click("button.balance")`);
  await b.waitFor("document.querySelector('.suggestion, .problem, .done')", "Balance's answer", 60000);
  await check("Balance works offline", "document.querySelectorAll('.suggestion').length >= 1");
  await b.shot("offline-balanced");

  await addByBarcode("044100105401");
  await b.waitFor("document.querySelector('.product h3, .error')", "the lookup");
  await check("a product looked up before is found offline", `${text(".product h3")} === "Heavy Cream"`);
  await b.evaluate(`$click(".close")`);

  await addByBarcode("0688267061509");
  await b.waitFor("document.querySelector('.product h3, .error')", "the lookup");
  await check("a product never looked up says why it can't be found", `${text(".barcode-tab .error")}.includes("you're offline")`);
  await b.shot("offline-unknown-barcode", { full: false });
  await b.evaluate(`$click("[role=tab]", "Search foods")`);
  await b.waitFor("document.querySelector('#food-search')", "search");
  await b.evaluate(`$type("#food-search", "butter salted")`);
  await b.waitFor(`$all(".results .choice-button").length > 0 || document.querySelector(".search-tab .error")`, "results");
  await check("food search works offline", `$all(".results .choice-button").length > 0`);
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
