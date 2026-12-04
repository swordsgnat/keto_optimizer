/** Tests for scanner.ts: confirming a code, and camera problems in plain words (browserCheck.mjs tests a camera). */

import { expect, test } from "vitest";
import { cameraError, PAUSE_MS, ReadConfirmer } from "./scanner";

test("a code counts once it's read twice in a row", () => {
  const reads = new ReadConfirmer();
  expect(reads.read("0073731004159", 0)).toBeNull();
  expect(reads.read("", 100)).toBeNull();                 // a frame without a code doesn't break the run
  expect(reads.read("0073731004159", 200)).toBe("073731004159");   // as printed: 12 digits for a UPC-A
  expect(reads.read("4006381333931", 300)).toBeNull();
  expect(reads.read("4006381333932", 400)).toBeNull();    // a misread breaks the run
  expect(reads.read("4006381333931", 500)).toBeNull();
  expect(reads.read("4006381333931", 600)).toBe("4006381333931");
});

test("the product just found is ignored for a while", () => {
  const reads = new ReadConfirmer();
  reads.read("073731004159", 0);
  expect(reads.read("073731004159", 100)).toBe("073731004159");
  reads.reset();
  expect(reads.read("0073731004159", 200)).toBeNull();
  expect(reads.read("073731004159", 300)).toBeNull();
  expect(reads.read("073731004159", 100 + PAUSE_MS)).toBeNull();   // the pause is over: this read starts a run
  expect(reads.read("073731004159", 200 + PAUSE_MS)).toBe("073731004159");
});

test("camera errors in plain terms", () => {
  expect(cameraError(new DOMException("denied", "NotAllowedError"))).toBe("blocked");
  expect(cameraError(new DOMException("none", "NotFoundError"))).toBe("no-camera");
  expect(cameraError(Object.assign(new Error("offline"), { name: "ReaderError" }))).toBe("reader");
  expect(cameraError("strange")).toBe("failed");
});
