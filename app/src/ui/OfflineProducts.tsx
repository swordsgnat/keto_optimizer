/**
 * "Offline use", in Settings: whether every product is on the device, and buttons to
 * download them all, stop, update them to newer food data, or remove them (offlineProducts.ts
 * does the work).
 */

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { megabytes, offlineProducts } from "../offlineProducts";
import type { FoodDataState } from "./hooks";

/** The app's one download, which goes on while Settings is closed. */
const offline = offlineProducts({
  caches: typeof caches === "undefined" || !("serviceWorker" in navigator) ? undefined : caches,
  fetch: (url, init) => fetch(url, init),
  storage: localStorage,
  viaWorker: () => navigator.serviceWorker?.controller != null,
  online: () => navigator.onLine,
  persist: () => navigator.storage?.persist?.() ?? Promise.resolve(false),
});

const DATA_URL = new URL(`${import.meta.env.BASE_URL}data/`, location.href).href;

const percent = (done: number, total: number) => `${Math.floor((done / total) * 100)}%`;

/**
 * "Offline use" in Settings: products looked up before work without a connection, and
 * all of them can be downloaded (only when asked: it's tens of MB).
 */
export function OfflineProducts({ food }: { food: FoodDataState }) {
  const status = useSyncExternalStore(offline.subscribe, offline.get);
  const meta = food.data?.meta ?? null;
  useEffect(() => {
    if (meta !== null) void offline.check(meta, DATA_URL);
  }, [meta]);
  if (meta === null) return null;

  /** The size of `share` of the barcode files, as " (57 MB)"; nothing if the data doesn't say. */
  const size = (share = 1) => (meta.barcodes.bytes === undefined ? "" : ` (${megabytes(meta.barcodes.bytes * share)})`);
  const download = (label: string, share = 1, update = false) => (
    <button type="button" className="secondary" onClick={() => void offline.download(meta, DATA_URL, { update })}>
      {label}
      {size(share)}
    </button>
  );
  let body: ReactNode;
  switch (status.kind) {
    case "unavailable":
      body = <p className="muted">Keeping products on this device needs the app's secure (https) address.</p>;
      break;
    case "checking":
      body = <p className="muted">Checking what's on this device…</p>;
      break;
    case "some":
      body = status.kept / status.total < 0.1 ? (
        <>
          <p className="muted">
            To look up any barcode offline, such as in a store without signal, download all products while you're online.
          </p>
          {download("Download all products")}
        </>
      ) : (
        <>
          <p className="muted">{percent(status.kept, status.total)} of the products are on this device.</p>
          {download("Download the rest", 1 - status.kept / status.total)}
        </>
      );
      break;
    case "downloading":
      body = (
        <>
          <p>Downloading products… {percent(status.done, status.total)}</p>
          <progress max={status.total} value={status.done} aria-label="Downloading products" />
          <button type="button" className="secondary" onClick={() => offline.stop()}>
            Stop
          </button>
        </>
      );
      break;
    case "stopped": {
      const why = status.reason === "asked" ? "Stopped" : status.reason === "offline" ? "The download stopped: you're offline"
        : "The download stopped: the connection dropped, or this device is out of room";
      body = (
        <>
          <p className={status.reason === "asked" ? undefined : "error"}>
            {why}. {percent(status.done, status.total)} of the products are on this device.
          </p>
          {download(status.reason === "asked" ? "Download the rest" : "Try again", 1 - status.done / status.total)}
        </>
      );
      break;
    }
    case "all":
      body = (
        <>
          <p>All products with a barcode are on this device, so any barcode can be looked up without a connection.</p>
          {status.outdated && (
            <>
              <p className="muted">Newer product data is available.</p>
              {download("Update them", 1, true)}
            </>
          )}
          <p>
            <button type="button" className="link-button" onClick={() => void offline.remove(meta, DATA_URL)}>
              Remove them from this device
            </button>
          </p>
        </>
      );
      break;
  }
  return (
    <div className="option-group offline" role="group" aria-labelledby="offline-title">
      <h3 id="offline-title">Offline use</h3>
      {status.kind !== "all" && status.kind !== "unavailable" && (
        <p className="muted">Products you've looked up before work without a connection.</p>
      )}
      {body}
    </div>
  );
}
