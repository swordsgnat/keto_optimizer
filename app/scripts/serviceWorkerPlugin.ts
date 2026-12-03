/**
 * A Vite plugin that builds the service worker (sw/sw.js) into the app: it lists the app's files
 * for the worker to keep on the device, and names the version after their contents and the
 * worker's own code, so that any change to them reaches installed copies.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

const SOURCE = new URL("../sw/sw.js", import.meta.url);
// Files in public/ that the app needs offline (the food data in public/data is kept separately).
const PUBLIC_FILES = ["favicon.svg", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-512-maskable.png",
                      "apple-touch-icon.png"];

export function serviceWorker(): Plugin {
  let publicDir = "";
  return {
    name: "keto-balance-service-worker",
    apply: "build",
    enforce: "post",   // after index.html is in the bundle
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((file) => !file.endsWith(".map")).sort();
      const files = [...new Set([...built, "index.html", ...PUBLIC_FILES])];
      const worker = readFileSync(SOURCE, "utf8");
      const hash = createHash("sha256").update(worker);
      for (const file of built) {
        const item = bundle[file];
        hash.update(file);
        hash.update(item.type === "chunk" ? item.code : item.source);
      }
      for (const file of PUBLIC_FILES) {
        hash.update(file);
        hash.update(readFileSync(path.join(publicDir, file)));
      }
      const source = worker
        .replace('"__VERSION__"', JSON.stringify(hash.digest("hex").slice(0, 12)))
        .replace("__APP_FILES__", JSON.stringify(files));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}
