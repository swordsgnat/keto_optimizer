/// <reference types="vitest/config" />
import { existsSync, readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { serviceWorker } from "./scripts/serviceWorkerPlugin.ts";

// `npm run dev:phone` serves the app over https on the local network, so that a phone's camera
// works (it needs a secure page). It uses the self-signed certificate that
// Food_Data/scan_barcodes.py makes for this computer's address.
const CERTIFICATE = new URL("../Food_Data/scans/", import.meta.url);

function phoneHttps() {
  const cert = new URL("cert.pem", CERTIFICATE);
  const key = new URL("key.pem", CERTIFICATE);
  if (!existsSync(cert) || !existsSync(key)) {
    throw new Error("No certificate in Food_Data/scans/: run `python -I Food_Data/scan_barcodes.py` once to make one.");
  }
  return { cert: readFileSync(cert), key: readFileSync(key) };
}

export default defineConfig(({ mode }) => ({
  base: "./",   // relative paths, so the built app works from any folder (such as GitHub Pages)
  plugins: [react(), serviceWorker()],
  worker: { format: "es" },
  server: mode === "phone" ? { https: phoneHttps(), host: true } : {},
  test: { include: ["src/**/*.test.ts"] },
}));
