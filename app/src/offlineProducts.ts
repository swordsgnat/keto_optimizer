/**
 * Every product with a barcode kept on the device, for looking barcodes up without a
 * connection (in a store without signal, say). Products looked up before are kept already: the
 * service worker (sw/sw.js) keeps each barcode file it fetches in its data cache, and answers
 * from there when the network fails. Downloading them all puts every barcode file there. It's
 * tens of MB, so it's only done when asked.
 */
import type { Meta } from "./foodData";

/** The service worker's cache for the food data (DATA_CACHE in sw/sw.js). */
export const DATA_CACHE = "data";
/** The build of the food data last downloaded in full ({ built }, from meta.json). */
const STORAGE_KEY = "keto-balance/offline/v1";
/** Files fetched at once. */
const AT_ONCE = 6;

export type OfflineStatus =
  | { kind: "unavailable" }                       // no Cache Storage: the page isn't on https
  | { kind: "checking" }
  | { kind: "some"; kept: number; total: number }   // products looked up before (if any), not all
  | { kind: "all"; outdated: boolean }            // outdated: newer food data has been built since
  | { kind: "downloading"; done: number; total: number }
  | { kind: "stopped"; reason: "asked" | "offline" | "failed"; done: number; total: number };

/** What downloading needs from the browser (passed in, for the tests). */
export interface OfflineEnv {
  caches: CacheStorage | undefined;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  /** Whether a service worker controls the page: it then keeps each file the page fetches. */
  viaWorker: () => boolean;
  online: () => boolean;
  /** Asks the browser to keep the site's data when space runs low (navigator.storage.persist). */
  persist: () => Promise<unknown>;
}

/** Every barcode file's address (000.json to 999.json); a file the build didn't write has no products. */
export function barcodeFileUrls(meta: Meta, dataUrl: string): string[] {
  const digits = meta.barcodes.shardEnd - meta.barcodes.shardStart;
  return Array.from({ length: 10 ** digits },
                    (_, i) => new URL(`${meta.barcodes.dir}/${String(i).padStart(digits, "0")}.json`, dataUrl).href);
}

/**
 * Runs `task` on each of `items`, `atOnce` at a time, calling `onDone` after each. Stops at the
 * first failure, or when `signal` is aborted, and throws it once the tasks under way are over.
 */
export async function eachAtOnce<T>(items: readonly T[], task: (item: T) => Promise<void>, atOnce: number,
                                    onDone: () => void, signal?: AbortSignal): Promise<void> {
  let next = 0;
  const stop: { error: unknown }[] = [];
  const worker = async () => {
    while (stop.length === 0 && next < items.length) {
      if (signal?.aborted) {
        stop.push({ error: signal.reason });
        return;
      }
      const item = items[next++];
      try {
        await task(item);
      } catch (error) {
        stop.push({ error });
        return;
      }
      onDone();
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
  if (stop.length > 0) throw stop[0].error;
}

/** Megabytes, rounded (at least 1). */
export function megabytes(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

/** Downloading every barcode file, and what's on the device, for the screen (useSyncExternalStore). */
export function offlineProducts(env: OfflineEnv) {
  let status: OfflineStatus = env.caches === undefined ? { kind: "unavailable" } : { kind: "checking" };
  let controller: AbortController | null = null;
  const listeners = new Set<() => void>();
  const set = (next: OfflineStatus) => {
    status = next;
    for (const listener of listeners) listener();
  };
  const busy = () => env.caches === undefined || status.kind === "downloading";
  const kept = async (cache: Cache) => new Set((await cache.keys()).map((request) => request.url));
  const downloadedBuild = (): string | null => {
    try {
      const built: unknown = JSON.parse(env.storage.getItem(STORAGE_KEY) ?? "null")?.built;
      return typeof built === "string" ? built : null;
    } catch {
      return null;
    }
  };

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get: (): OfflineStatus => status,

    /** Finds out how many barcode files are on the device (not while downloading). */
    async check(meta: Meta, dataUrl: string): Promise<void> {
      if (busy()) return;
      const urls = barcodeFileUrls(meta, dataUrl);
      const onDevice = await kept(await env.caches!.open(DATA_CACHE));
      if (busy()) return;   // a download started meanwhile
      const count = urls.filter((url) => onDevice.has(url)).length;
      const built = downloadedBuild();
      set(count >= meta.barcodes.files ? { kind: "all", outdated: built !== null && built !== meta.built }
        : { kind: "some", kept: count, total: urls.length });
    },

    /**
     * Downloads the barcode files that aren't on the device yet, or all of them again
     * (`update`, for newer food data). Stops when asked, or at the first failure (offline, or
     * no room left: the service worker can't keep a file, so it fails to fetch).
     */
    async download(meta: Meta, dataUrl: string, { update = false } = {}): Promise<void> {
      if (busy()) return;
      const urls = barcodeFileUrls(meta, dataUrl);
      const total = urls.length;
      set({ kind: "downloading", done: 0, total });
      const running = new AbortController();
      controller = running;
      env.persist().catch(() => {});
      let done = 0;
      try {
        const cache = await env.caches!.open(DATA_CACHE);
        const onDevice = update ? new Set<string>() : await kept(cache);
        const missing = urls.filter((url) => !onDevice.has(url));
        done = total - missing.length;
        set({ kind: "downloading", done, total });
        const keep = async (url: string) => {
          // revalidated, so that an update doesn't get the browser's own older copy
          const response = await env.fetch(url, { cache: "no-cache", signal: running.signal });
          if (response.status === 404) return;   // no products in it
          if (!response.ok) throw new Error(`the server answered ${response.status}`);
          if (env.viaWorker()) await response.arrayBuffer();   // the service worker has kept it
          else await cache.put(url, response);
        };
        await eachAtOnce(missing, keep, AT_ONCE, () => set({ kind: "downloading", done: ++done, total }), running.signal);
        env.storage.setItem(STORAGE_KEY, JSON.stringify({ built: meta.built }));
        set({ kind: "all", outdated: false });
      } catch {
        const reason = running.signal.aborted ? "asked" : env.online() ? "failed" : "offline";
        set({ kind: "stopped", reason, done, total });
      } finally {
        if (controller === running) controller = null;
      }
    },

    /** Stops a download under way (the files already kept stay). */
    stop(): void {
      controller?.abort();
    },

    /** Removes every barcode file from the device, those of products looked up before too. */
    async remove(meta: Meta, dataUrl: string): Promise<void> {
      if (busy()) return;
      const cache = await env.caches!.open(DATA_CACHE);
      await Promise.all(barcodeFileUrls(meta, dataUrl).map((url) => cache.delete(url)));
      env.storage.removeItem(STORAGE_KEY);
      set({ kind: "some", kept: 0, total: 10 ** (meta.barcodes.shardEnd - meta.barcodes.shardStart) });
    },
  };
}

export type OfflineProducts = ReturnType<typeof offlineProducts>;
