/** Tests for offlineProducts.ts: downloading every barcode file, with a fake cache and network. */

import { describe, expect, test } from "vitest";
import type { Meta } from "./foodData";
import { barcodeFileUrls, eachAtOnce, megabytes, offlineProducts, type OfflineEnv } from "./offlineProducts";

const DATA = "https://example.org/app/data/";

/** Food data in 10 barcode files, 0.json to 9.json; 7.json has no products, so it wasn't written. */
const meta = (built = "2026-12-04") => ({
  built,
  barcodes: { dir: "barcodes", shardStart: 10, shardEnd: 11, files: 9, bytes: 9_000_000 },
}) as Meta;
const URLS = Array.from({ length: 10 }, (_, i) => `${DATA}barcodes/${i}.json`);

class FakeCache {
  files = new Map<string, string>();
  puts = 0;
  async keys() {
    return [...this.files.keys()].map((url) => ({ url }) as Request);
  }
  async put(url: string, response: Response) {
    this.puts++;
    this.files.set(url, await response.text());
  }
  async delete(url: string) {
    return this.files.delete(url);
  }
}

/** A server with the food data; `before(url)` can make a fetch fail or wait. */
function setup({ viaWorker = false, before = async (_url: string) => {} } = {}) {
  const cache = new FakeCache();
  const stored = new Map<string, string>();
  const fetched: string[] = [];
  let online = true;
  const env: OfflineEnv = {
    caches: { open: async () => cache } as unknown as CacheStorage,
    fetch: async (url, init) => {
      fetched.push(url);
      await before(url);
      if (init.signal?.aborted) throw new DOMException("stopped", "AbortError");
      if (!online) throw new TypeError("Failed to fetch");
      if (url.endsWith("/7.json")) return new Response("not found", { status: 404 });
      const body = `{"items":{"${url}":[]}}`;
      if (viaWorker) cache.files.set(url, body);   // as sw.js's networkFirst does
      return new Response(body);
    },
    storage: {
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => void stored.set(key, value),
      removeItem: (key) => void stored.delete(key),
    },
    viaWorker: () => viaWorker,
    online: () => online,
    persist: async () => true,
  };
  return { cache, stored, fetched, store: offlineProducts(env), goOffline: () => (online = false) };
}

test("the barcode files are 000.json to 999.json next to the data", () => {
  const urls = barcodeFileUrls({ barcodes: { dir: "barcodes", shardStart: 10, shardEnd: 13 } } as Meta, DATA);
  expect([urls.length, urls[0], urls[999]]).toEqual([1000, `${DATA}barcodes/000.json`, `${DATA}barcodes/999.json`]);
  expect(megabytes(57_295_511)).toBe("57 MB");
  expect(megabytes(20_000)).toBe("1 MB");
});

describe("downloading every product", () => {
  test("every file is kept (a missing one has no products), and the build is noted", async () => {
    const { cache, stored, store } = setup();
    const seen: number[] = [];
    store.subscribe(() => {
      const status = store.get();
      if (status.kind === "downloading") seen.push(status.done);
    });
    await store.download(meta(), DATA);
    expect(store.get()).toEqual({ kind: "all", outdated: false });
    expect([...cache.files.keys()].sort()).toEqual(URLS.filter((url) => !url.endsWith("/7.json")).sort());
    expect(seen.at(-1)).toBe(10);
    expect(JSON.parse(stored.get("keto-balance/offline/v1")!)).toEqual({ built: "2026-12-04" });
  });

  test("files already on the device aren't fetched again, unless updating", async () => {
    const { cache, fetched, store } = setup();
    cache.files.set(URLS[3], "looked up before");
    await store.download(meta(), DATA);
    expect(fetched).not.toContain(URLS[3]);
    expect(fetched).toHaveLength(9);
    fetched.length = 0;
    await store.download(meta(), DATA, { update: true });
    expect(fetched).toHaveLength(10);
    expect(cache.files.get(URLS[3])).not.toBe("looked up before");
  });

  test("through the service worker, which keeps each file itself", async () => {
    const { cache, store } = setup({ viaWorker: true });
    await store.download(meta(), DATA);
    expect([cache.files.size, cache.puts, store.get().kind]).toEqual([9, 0, "all"]);
  });

  test("stopping keeps what's there, and downloading again fetches the rest", async () => {
    let stopNow = () => {};
    const { cache, fetched, store } = setup({ before: async (url) => (url.endsWith("/2.json") ? stopNow() : undefined) });
    stopNow = () => store.stop();
    await store.download(meta(), DATA);
    const stopped = store.get();
    expect(stopped).toMatchObject({ kind: "stopped", reason: "asked", total: 10 });
    const kept = cache.files.size;
    expect(kept).toBeLessThan(9);
    fetched.length = 0;
    stopNow = () => {};
    await store.download(meta(), DATA);
    expect(store.get().kind).toBe("all");
    expect(fetched.length).toBeLessThanOrEqual(10 - kept);
  });

  test("going offline, or another failure, stops it and says which", async () => {
    const offline = setup();
    offline.goOffline();
    await offline.store.download(meta(), DATA);
    expect(offline.store.get()).toMatchObject({ kind: "stopped", reason: "offline", done: 0 });

    const failing = setup({ before: async (url) => {
      if (url.endsWith("/5.json")) throw new DOMException("no room", "QuotaExceededError");
    } });
    await failing.store.download(meta(), DATA);
    expect(failing.store.get()).toMatchObject({ kind: "stopped", reason: "failed" });
    expect(failing.stored.size).toBe(0);   // not noted as downloaded
  });

  test("what's on the device: some, all, or all from older food data", async () => {
    const { cache, store } = setup();
    expect(store.get().kind).toBe("checking");
    cache.files.set(URLS[1], "x");
    await store.check(meta(), DATA);
    expect(store.get()).toEqual({ kind: "some", kept: 1, total: 10 });
    await store.download(meta("2026-12-04"), DATA);
    await store.check(meta("2026-12-04"), DATA);
    expect(store.get()).toEqual({ kind: "all", outdated: false });
    await store.check(meta("2027-04-30"), DATA);
    expect(store.get()).toEqual({ kind: "all", outdated: true });
  });

  test("removing them all", async () => {
    const { cache, stored, store } = setup();
    await store.download(meta(), DATA);
    cache.files.set(`${DATA}generic.json`, "kept");
    await store.remove(meta(), DATA);
    expect([...cache.files.keys()]).toEqual([`${DATA}generic.json`]);
    expect(stored.size).toBe(0);
    expect(store.get()).toEqual({ kind: "some", kept: 0, total: 10 });
  });

  test("not available without Cache Storage (a page that isn't on https)", async () => {
    const store = offlineProducts({ ...({} as OfflineEnv), caches: undefined });
    expect(store.get().kind).toBe("unavailable");
    await store.download(meta(), DATA);
    expect(store.get().kind).toBe("unavailable");
  });
});

test("eachAtOnce: a few at a time, and it stops at the first failure", async () => {
  let running = 0, most = 0, done = 0;
  const task = async (n: number) => {
    running++;
    most = Math.max(most, running);
    await new Promise((resolve) => setTimeout(resolve, 1));
    running--;
    if (n === 12) throw new Error("twelve");
  };
  await expect(eachAtOnce(Array.from({ length: 30 }, (_, i) => i), task, 4, () => done++)).rejects.toThrow("twelve");
  expect(most).toBe(4);
  expect(done).toBeLessThan(16);
  expect(running).toBe(0);   // the tasks under way finished first
});
