/**
 * Starting the app's service worker (sw/sw.js), and switching to new versions of the app.
 *
 * A new version's service worker is installed in the background, then waits until no page of
 * the old version is open, which for an installed app kept open on a phone can be a long time.
 * So once it's installed, the page asks it whether the page is already that version (loaded
 * from the network after the update): then it takes over at once, as nothing changes for the
 * page. Otherwise the page offers to switch: the new worker takes over when asked, and the page
 * reloads once it has. An app kept open isn't reloaded, so main.tsx also checks for a new
 * version whenever the page is shown again.
 */

/** Switches to the new version: the page reloads once it's in charge. */
export type Update = () => void;

export type ServiceWorkerOptions = {
  /** The page's own scripts and stylesheets: a new version that has them all is the page's version. */
  pageFiles: readonly string[];
  /** A new version is ready, and `update` switches to it. */
  onReady: (update: Update) => void;
  /** Reloads the page (location.reload). */
  reload: () => void;
};

/** How long to wait for a new version to answer (one without an answer counts as different). */
export const ANSWER_TIMEOUT_MS = 5000;

/**
 * Registers the service worker at `url` and watches for new versions. Returns a function that
 * checks for a new version now; failures (such as being offline) are ignored.
 */
export async function startServiceWorker(container: ServiceWorkerContainer, url: string,
                                         { pageFiles, onReady, reload }: ServiceWorkerOptions): Promise<() => Promise<void>> {
  const registration = await container.register(url);

  const switchTo = (worker: ServiceWorker) => {
    if (worker.state === "redundant" || container.controller === worker) {
      reload();   // replaced by a newer version since, or already in charge (switched in another tab)
      return;
    }
    // Only now: the first version also takes over (clients.claim), and that mustn't reload.
    container.addEventListener("controllerchange", () => reload(), { once: true });
    worker.postMessage({ type: "skip-waiting" });
  };
  const installed = async (worker: ServiceWorker) => {
    if (pageFiles.length > 0 && (await hasFiles(worker, pageFiles))) worker.postMessage({ type: "skip-waiting" });
    else onReady(() => switchTo(worker));
  };
  const watch = (worker: ServiceWorker | null) => {
    if (worker === null) return;
    const changed = () => {
      // A new version waits only while an older one is in charge; the first one takes over by itself.
      if (worker.state === "installed" && container.controller !== null) void installed(worker);
    };
    if (worker.state === "installed") changed();
    else worker.addEventListener("statechange", changed);
  };

  // A version may already be waiting, or installing (the browser checks when the page loads).
  watch(registration.waiting);
  watch(registration.installing);
  registration.addEventListener("updatefound", () => watch(registration.installing));
  return () => registration.update().then(() => {}, () => {});
}

/** Whether `worker`'s version has all of `files`; false when it doesn't answer. */
function hasFiles(worker: ServiceWorker, files: readonly string[]): Promise<boolean> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const answer = (has: boolean) => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(has);
    };
    const timer = setTimeout(() => answer(false), ANSWER_TIMEOUT_MS);
    channel.port1.onmessage = (event) => answer(event.data === true);
    worker.postMessage({ type: "has-files", files }, [channel.port2]);
  });
}

/** The new version on offer, for the screen (with React's useSyncExternalStore). */
export const newVersion = (() => {
  let update: Update | null = null;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get: (): Update | null => update,
    offer(next: Update): void {
      update = next;
      for (const listener of listeners) listener();
    },
  };
})();
