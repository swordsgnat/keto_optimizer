/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",   // relative paths, so the built app works from any folder (such as GitHub Pages)
  plugins: [react()],
  worker: { format: "es" },
  test: { include: ["src/**/*.test.ts"] },
});
