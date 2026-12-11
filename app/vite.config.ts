/**
 * How Vite builds and serves the app, and how Vitest runs its tests.
 *   - `npm run dev`: a development server on http://localhost:5173.
 *   - `npm run dev:phone`: the same over https on the local network, so that a phone on the same
 *     Wi-Fi can use its camera (browsers allow the camera only on secure pages). The certificate
 *     is made up on this computer, so the phone warns about it the first time: continue anyway.
 *   - `npm run build`: the app in dist/, with the food data from public/data, the open-source
 *     licenses page (scripts/licensesPlugin.ts) and the service worker (scripts/serviceWorkerPlugin.ts).
 * The page starts with a short script that shows the colors chosen in Settings (src/theme.ts).
 */
/// <reference types="vitest/config" />
import basicSsl from "@vitejs/plugin-basic-ssl";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { licenses } from "./scripts/licensesPlugin.ts";
import { serviceWorker } from "./scripts/serviceWorkerPlugin.ts";
import { EARLY_THEME } from "./src/theme.ts";

const earlyTheme: Plugin = {
  name: "keto-balance-early-theme",
  transformIndexHtml: () => [{ tag: "script", children: EARLY_THEME, injectTo: "head-prepend" }],
};

export default defineConfig(({ mode }) => ({
  base: "./",   // relative paths, so the built app works from any folder (such as GitHub Pages')
  plugins: [react(), earlyTheme, licenses(), serviceWorker(), ...(mode === "phone" ? [basicSsl()] : [])],
  worker: { format: "es" },   // Balance's Web Worker is a module (see ui/hooks.ts)
  server: mode === "phone" ? { host: true } : {},   // host: listen on the network, not only this computer
  test: { include: ["src/**/*.test.ts"] },
}));
