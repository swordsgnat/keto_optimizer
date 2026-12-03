/**
 * Camera scanning, as in the working prototype (Food_Data/scan_barcodes.html):
 *   - The browser's own BarcodeDetector is used when it reads all four product formats
 *     (Android Chrome); otherwise zxing-cpp in WebAssembly (the barcode-detector ponyfill,
 *     MIT), which iPhones and Windows need. Both it and its .wasm are bundled with the app,
 *     so scanning doesn't depend on a CDN (and can work offline).
 *   - A code counts once it's read twice in a row, and the product just found is ignored
 *     for a few seconds.
 *   - Readers can return a UPC-A as 13 digits with a leading 0; the code is given as the
 *     package prints it (asPrinted).
 *   - The camera needs a secure page: https, or http://localhost.
 */

import { asPrinted } from "./barcodes";

export const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e"];
/** How long the product just found is ignored, so it isn't found again at once. */
export const PAUSE_MS = 4000;
const FRAME_MS = 100;

/** Confirms codes: one counts once it's read twice in a row (which rules out misreads). */
export class ReadConfirmer {
  private last: string | null = null;
  private paused: { code: string; until: number } | null = null;

  /** The code if this read confirms it, else null. Frames without a code don't break a run. */
  read(raw: string | null | undefined, now: number): string | null {
    const code = asPrinted((raw ?? "").trim());
    if (code === "" || (this.paused !== null && code === this.paused.code && now < this.paused.until)) return null;
    if (code !== this.last) {
      this.last = code;
      return null;
    }
    this.last = null;
    this.paused = { code, until: now + PAUSE_MS };
    return code;
  }

  /** Start a new run (the pause on the last product found still holds). */
  reset(): void {
    this.last = null;
  }
}

interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}

interface DetectorClass {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
}

let detector: Promise<Detector> | null = null;

/** The barcode reader, made once (the WebAssembly one is downloaded only if it's needed). */
export function barcodeDetector(): Promise<Detector> {
  if (detector === null) {
    detector = makeDetector();
    detector.catch(() => {
      detector = null;   // let a later try download it again
    });
  }
  return detector;
}

async function makeDetector(): Promise<Detector> {
  const native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (native !== undefined) {
    try {
      const supported = await native.getSupportedFormats();
      if (FORMATS.every((format) => supported.includes(format))) return new native({ formats: FORMATS });
    } catch {
      // fall back to the WebAssembly reader
    }
  }
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import("barcode-detector/ponyfill"),
    import("zxing-wasm/reader/zxing_reader.wasm?url"),
  ]);
  prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasmUrl : prefix + path) },
  });
  return new BarcodeDetector({ formats: FORMATS as ("ean_13" | "ean_8" | "upc_a" | "upc_e")[] });
}

export type CameraProblem = "insecure" | "unsupported" | "blocked" | "no-camera" | "reader" | "failed";

/** Why the camera can't be used here at all, or null. */
export function cameraProblem(): CameraProblem | null {
  if (!globalThis.isSecureContext) return "insecure";
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return "unsupported";
  return null;
}

export const CAMERA_MESSAGES: Record<CameraProblem, string> = {
  insecure: "The camera works only on a secure (https) page. Type the digits instead.",
  unsupported: "This browser can't use the camera. Type the digits instead.",
  blocked: "The camera was blocked. Allow it for this page in the browser's settings, then try again.",
  "no-camera": "No camera was found. Type the digits instead.",
  reader: "The barcode reader didn't load. Check the connection, or type the digits instead.",
  failed: "The camera didn't start. Try again, or type the digits instead.",
};

/** Which problem an error from starting the camera means. */
export function cameraError(error: unknown): CameraProblem {
  const name = error instanceof Error || error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "blocked";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "no-camera";
  if (name === "ReaderError") return "reader";
  return "failed";
}

type TorchConstraints = MediaTrackConstraintSet & { torch?: boolean; focusMode?: string };

/** Reads barcodes from the camera into a video element until one is confirmed or it's stopped. */
export class CameraScanner {
  private stream: MediaStream | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private readonly confirmer = new ReadConfirmer();

  constructor(private readonly video: HTMLVideoElement, private readonly onCode: (code: string) => void) {}

  /** Start the camera and reading; resolves with whether the camera has a light. */
  async start(): Promise<{ torch: boolean }> {
    let reader: Detector;
    try {
      reader = await barcodeDetector();
    } catch (error) {
      throw Object.assign(new Error(error instanceof Error ? error.message : String(error)), { name: "ReaderError" });
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    if (this.stopped) {   // stopped while the camera was starting
      for (const track of stream.getTracks()) track.stop();
      return { torch: false };
    }
    this.stream = stream;
    this.video.srcObject = stream;
    await this.video.play();
    const [track] = stream.getVideoTracks();
    const can = (track?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] };
    if (can.focusMode?.includes("continuous")) {
      track.applyConstraints({ advanced: [{ focusMode: "continuous" } as TorchConstraints] }).catch(() => {});
    }
    this.confirmer.reset();
    void this.readFrames(reader);
    return { torch: Boolean(can.torch) };
  }

  private async readFrames(reader: Detector): Promise<void> {
    if (this.stopped) return;
    try {
      if (this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        const [found] = await reader.detect(this.video);
        const code = this.stopped ? null : this.confirmer.read(found?.rawValue, Date.now());
        if (code !== null) {
          navigator.vibrate?.(80);
          this.stop();
          this.onCode(code);
          return;
        }
      }
    } catch {
      // a frame that couldn't be read: try the next one
    }
    if (!this.stopped) this.timer = setTimeout(() => void this.readFrames(reader), FRAME_MS);
  }

  setTorch(on: boolean): void {
    const [track] = this.stream?.getVideoTracks() ?? [];
    track?.applyConstraints({ advanced: [{ torch: on } as TorchConstraints] }).catch(() => {});
  }

  /** Stop reading and turn the camera off. */
  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
    this.video.srcObject = null;
  }
}
