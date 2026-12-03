/**
 * A small driver for headless Edge (or Chrome) through the DevTools protocol, using Node's
 * built-in WebSocket and fetch, so the browser check needs no extra packages.
 */
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

export async function launch(edge, outDir, { port = 9333, width = 400, height = 860, args = [] } = {}) {
  mkdirSync(outDir, { recursive: true });
  const profile = path.join(outDir, "profile");
  rmSync(profile, { recursive: true, force: true });
  const browser = spawn(edge, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    "--no-first-run", "--disable-extensions", `--window-size=${width},${height}`, ...args, "about:blank"], { stdio: "ignore" });
  let targets;
  for (let i = 0; i < 150 && !targets; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await sleep(100); }
  }
  if (!targets) throw new Error("Edge didn't start");
  const page = targets.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let next = 1;
  const waiting = new Map();
  const listeners = new Map();
  const logs = [];
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && waiting.has(msg.id)) {
      const { resolve, reject } = waiting.get(msg.id);
      waiting.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result);
    } else if (msg.method === "Runtime.consoleAPICalled") {
      logs.push(`console.${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(" ")}`);
    } else if (msg.method === "Runtime.exceptionThrown") {
      const d = msg.params.exceptionDetails;
      logs.push(`exception: ${d.exception?.description ?? d.text}`);
    } else if (msg.method === "Log.entryAdded") {
      logs.push(`log.${msg.params.entry.level}: ${msg.params.entry.text} ${msg.params.entry.url ?? ""}`);
    }
    for (const listener of listeners.get(msg.method) ?? []) listener(msg.params);
  };
  /** Calls listener with the parameters of each DevTools event of this name (such as Fetch.requestPaused). */
  const on = (method, listener) => listeners.set(method, [...(listeners.get(method) ?? []), listener]);
  const send = (method, params = {}) => {
    const id = next++;
    ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }));
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });

  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expression, what, timeout = 20000) => {
    const end = Date.now() + timeout;
    let last;
    while (Date.now() < end) {
      try { if (await evaluate(`Promise.resolve(${expression}).then(Boolean)`)) return; } catch (error) { last = error; }
      await sleep(100);
    }
    throw new Error(`timed out waiting for ${what}${last ? ` (${last.message})` : ""}`);
  };
  const shot = async (name, { full = true } = {}) => {
    const params = { format: "png" };
    if (full) {
      const pageHeight = await evaluate("document.documentElement.scrollHeight");
      Object.assign(params, { captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.min(pageHeight, 5000), scale: 1 } });
    }
    const r = await send("Page.captureScreenshot", params);
    writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(r.data, "base64"));
  };
  const navigate = async (url) => {
    await send("Page.navigate", { url });
    await waitFor("document.readyState === 'complete'", "page load");
  };
  const close = async () => {
    try { await send("Browser.close"); } catch { /* already closing */ }
    ws.close();
    browser.kill();
  };
  return { send, evaluate, waitFor, shot, navigate, close, logs, on };
}

// Page helpers: find by text, click, and type into React-controlled inputs.
export const HELPERS = `
window.$all = (selector) => [...document.querySelectorAll(selector)];
window.$text = (selector, text) => $all(selector).find((el) => el.textContent.replace(/\\s+/g, " ").trim().includes(text));
window.$click = (selector, text) => {
  const el = text === undefined ? document.querySelector(selector) : $text(selector, text);
  if (!el) throw new Error("nothing matches " + selector + (text === undefined ? "" : " with " + JSON.stringify(text)));
  if (el.disabled) throw new Error("disabled: " + selector + " " + (text ?? ""));
  el.click();
  return true;
};
window.$type = (selector, value) => {
  const el = typeof selector === "string" ? document.querySelector(selector) : selector;
  if (!el) throw new Error("no input " + selector);
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  return true;
};
true;
`;

// EAN-13 patterns: L and R codes for each digit (G is R reversed), and the first digit's parity.
const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const R = L.map((code) => [...code].map((bit) => (bit === "0" ? "1" : "0")).join(""));
const G = R.map((code) => [...code].reverse().join(""));
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

/** A video file (Y4M) of an EAN-13 barcode, for the browser's fake camera (--use-file-for-fake-video-capture). */
export function writeBarcodeVideo(file, code, { width = 640, height = 480, module = 4, frames = 10 } = {}) {
  const d = [...code].map(Number);
  let bits = "101";
  for (let i = 1; i < 7; i++) bits += (PARITY[d[0]][i - 1] === "L" ? L : G)[d[i]];
  bits += "01010";
  for (let i = 7; i < 13; i++) bits += R[d[i]];
  bits += "101";
  const x0 = Math.floor((width - bits.length * module) / 2);
  const row = Buffer.alloc(width, 235);
  [...bits].forEach((bit, i) => {
    if (bit === "1") row.fill(16, x0 + i * module, x0 + (i + 1) * module);
  });
  const blank = Buffer.alloc(width, 235);
  const luma = Buffer.concat(Array.from({ length: height }, (_, r) => (r >= 120 && r < 360 ? row : blank)));
  const chroma = Buffer.alloc((width / 2) * (height / 2), 128);
  const frame = Buffer.concat([Buffer.from("FRAME\n"), luma, chroma, chroma]);
  const header = Buffer.from(`YUV4MPEG2 W${width} H${height} F30:1 Ip A1:1 C420jpeg\n`);
  writeFileSync(file, Buffer.concat([header, ...Array(frames).fill(frame)]));
}
