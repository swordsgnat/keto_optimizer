/** The app's starting point: shows the main screen (App.tsx), and starts the service worker in the built app. */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { newVersion, startServiceWorker } from "../serviceWorker";
import { App } from "./App";
import "./styles.css";

// Keep the app on the device so it opens and works offline, and offer new versions (built app
// only; see sw/sw.js and serviceWorker.ts).
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const pageFiles = [...document.querySelectorAll("script[src], link[rel=stylesheet]")]
      .map((element) => (element instanceof HTMLScriptElement ? element.src : (element as HTMLLinkElement).href));
    startServiceWorker(navigator.serviceWorker, "./sw.js", { pageFiles, onReady: newVersion.offer, reload: () => location.reload() })
      .then((check) => {
        // An app kept open isn't reloaded: look for a new version whenever it's shown again.
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") void check();
        });
      })
      .catch(() => {
        // without it the app still works, just not offline
      });
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
