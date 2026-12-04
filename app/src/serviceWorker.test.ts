/** Tests for serviceWorker.ts: starting the service worker and switching to new versions, with a fake browser. */

import { afterEach, describe, expect, test, vi } from "vitest";
import { ANSWER_TIMEOUT_MS, newVersion, startServiceWorker, type Update } from "./serviceWorker";

const OLD_PAGE = ["https://example.org/app/assets/index-old.js", "https://example.org/app/assets/index-old.css"];
const NEW_PAGE = ["https://example.org/app/assets/index-new.js", "https://example.org/app/assets/index-new.css"];

/** A service worker of the version with `files`; with null, it doesn't answer (as an older one wouldn't). */
class FakeWorker extends EventTarget {
  messages: string[] = [];
  constructor(public state: ServiceWorkerState, private files: string[] | null = NEW_PAGE) {
    super();
  }
  postMessage(message: { type: string; files?: string[] }, transfer: MessagePort[] = []) {
    this.messages.push(message.type);
    if (message.type === "has-files" && this.files !== null) {
      transfer[0].postMessage(message.files!.every((file) => this.files!.includes(file)));
    }
  }
  become(state: ServiceWorkerState) {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

class FakeRegistration extends EventTarget {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  checks = 0;
  offline = false;
  async update() {
    this.checks++;
    if (this.offline) throw new TypeError("Failed to update a ServiceWorker");
  }
  /** The browser found a new version and is installing it. */
  found(worker: FakeWorker) {
    this.installing = worker;
    this.dispatchEvent(new Event("updatefound"));
  }
}

class FakeContainer extends EventTarget {
  constructor(public registration: FakeRegistration, public controller: FakeWorker | null) {
    super();
  }
  async register() {
    return this.registration;
  }
  /** A worker takes over the page (clients.claim). */
  takeOver(worker: FakeWorker) {
    this.controller = worker;
    this.dispatchEvent(new Event("controllerchange"));
  }
}

/** Starts as a page of the old version (or the first visit, when not controlled). */
async function start({ controlled = true, waiting = null as FakeWorker | null, installing = null as FakeWorker | null,
                       pageFiles = OLD_PAGE } = {}) {
  const registration = new FakeRegistration();
  registration.waiting = waiting;
  registration.installing = installing;
  const container = new FakeContainer(registration, controlled ? new FakeWorker("activated", OLD_PAGE) : null);
  const offers: Update[] = [];
  let reloads = 0;
  const check = await startServiceWorker(container as unknown as ServiceWorkerContainer, "./sw.js", {
    pageFiles,
    onReady: (update) => offers.push(update),
    reload: () => reloads++,
  });
  return { registration, container, offers, reloads: () => reloads, check };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("startServiceWorker", () => {
  test("the first version takes over by itself: nothing is asked, offered or reloaded", async () => {
    const { registration, container, offers, reloads } = await start({ controlled: false });
    const worker = new FakeWorker("installing");
    registration.found(worker);
    worker.become("installed");
    worker.become("activating");
    container.takeOver(worker);
    worker.become("activated");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect([worker.messages, offers.length, reloads()]).toEqual([[], 0, 0]);
  });

  test("a page of an older version offers the new one, and reloads once it has taken over", async () => {
    const { registration, container, offers, reloads } = await start();
    const worker = new FakeWorker("installing");
    registration.found(worker);
    worker.become("installed");
    await vi.waitFor(() => expect(offers).toHaveLength(1));
    expect(worker.messages).toEqual(["has-files"]);

    offers[0]();
    expect(worker.messages).toEqual(["has-files", "skip-waiting"]);
    expect(reloads()).toBe(0);
    container.takeOver(worker);
    expect(reloads()).toBe(1);
    container.takeOver(new FakeWorker("activated"));   // a later version doesn't reload it again
    expect(reloads()).toBe(1);
  });

  test("a page that is already the new version switches to it without asking", async () => {
    const { registration, container, offers, reloads } = await start({ pageFiles: NEW_PAGE.slice(0, 1) });
    const worker = new FakeWorker("installing");
    registration.found(worker);
    worker.become("installed");
    await vi.waitFor(() => expect(worker.messages).toEqual(["has-files", "skip-waiting"]));
    container.takeOver(worker);
    expect([offers.length, reloads()]).toEqual([0, 0]);
  });

  test("a version already waiting or installing when the page starts", async () => {
    const waiting = await start({ waiting: new FakeWorker("installed") });
    await vi.waitFor(() => expect(waiting.offers).toHaveLength(1));

    const worker = new FakeWorker("installing");
    const installing = await start({ installing: worker });
    worker.become("installed");
    await vi.waitFor(() => expect(installing.offers).toHaveLength(1));
  });

  test("a new version that doesn't answer is offered", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { registration, offers } = await start();
    const worker = new FakeWorker("installing", null);
    registration.found(worker);
    worker.become("installed");
    await vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT_MS - 1);
    expect(offers).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(offers).toHaveLength(1);
  });

  test("switching just reloads when another tab already switched, or a newer version replaced it", async () => {
    const { registration, container, offers, reloads } = await start();
    const worker = new FakeWorker("installing");
    registration.found(worker);
    worker.become("installed");
    await vi.waitFor(() => expect(offers).toHaveLength(1));
    container.takeOver(worker);                          // from another tab
    expect(reloads()).toBe(0);
    offers[0]();
    expect([reloads(), worker.messages]).toEqual([1, ["has-files"]]);

    const second = await start();
    const replaced = new FakeWorker("installing");
    second.registration.found(replaced);
    replaced.become("installed");
    await vi.waitFor(() => expect(second.offers).toHaveLength(1));
    replaced.become("redundant");
    second.offers[0]();
    expect(second.reloads()).toBe(1);
  });

  test("checking for a new version, offline too", async () => {
    const { registration, check } = await start();
    await check();
    registration.offline = true;
    await expect(check()).resolves.toBeUndefined();
    expect(registration.checks).toBe(2);
  });
});

test("newVersion tells the screen about the version on offer", () => {
  const heard: (Update | null)[] = [];
  const stop = newVersion.subscribe(() => heard.push(newVersion.get()));
  expect(newVersion.get()).toBeNull();
  const update = () => {};
  newVersion.offer(update);
  stop();
  newVersion.offer(() => {});
  expect(heard).toEqual([update]);
});
