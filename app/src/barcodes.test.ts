/**
 * Tests for barcodes.ts: the shared cases in test_vectors/barcodes.json, and results of the
 * Python functions it ports (food_data.py and lookup_barcode.py), recorded here.
 */

import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  asPrinted,
  barcodeKeys,
  digitsAdded,
  expandUpcE,
  gtinCheckDigit,
  isValidGtin,
  labelCarbsOf,
  northAmerican,
  offCode,
  typedCandidates,
} from "./barcodes";

const VECTORS: { cases: { input: string; keys: string[]; note: string }[] } = JSON.parse(
  readFileSync(new URL("../../test_vectors/barcodes.json", import.meta.url), "utf8"),
);

describe("shared barcode cases", () => {
  test.each(VECTORS.cases.map((c) => [c.note, c] as const))("%s", (_, c) => {
    expect(barcodeKeys(c.input)).toEqual(c.keys);
  });
});

describe("the same results as the Python", () => {
  test("check digits", () => {
    expect(["03600029145", "400638133393", "9638507", ""].map(gtinCheckDigit)).toEqual(["2", "1", "4", "0"]);
    expect(isValidGtin("036000291452")).toBe(true);
    expect(isValidGtin("036000291453")).toBe(false);
    expect(isValidGtin("0360002")).toBe(false);   // too short
  });

  test("UPC-E expands to UPC-A", () => {
    expect(["04252614", "01234565", "12345670", "00000000", "1234567", "0425261x"].map(expandUpcE))
      .toEqual(["042100005264", "012345000065", "123456000070", "000000000000", null, null]);
  });

  test("typed digits", () => {
    expect(typedCandidates("3600029145")).toEqual([
      "036000291452", "136000291459", "236000291456", "336000291453", "436000291450",
      "536000291457", "636000291454", "736000291451", "836000291458", "936000291455",
    ]);
    expect(typedCandidates("03600029145")).toEqual(["036000291452", "603600029145"]);
    expect(typedCandidates("36000291452")).toEqual(["360002914522", "036000291452"]);
    expect(typedCandidates("7373100415")[0]).toBe("073731004159");
    expect(typedCandidates("123")).toEqual([]);
    expect(typedCandidates("036000291452")).toEqual([]);
    expect(digitsAdded("3600029145", "036000291452")).toBe("the small first and last digits");
    expect(digitsAdded("03600029145", "036000291452")).toBe("the small last digit");
    expect(digitsAdded("36000291452", "036000291452")).toBe("the small first digit");
  });

  test("Open Food Facts codes", () => {
    expect(["00036000291452", "04006381333931", "00000096385074", "10036000291459", "00000001234565"].map(offCode))
      .toEqual(["0036000291452", "4006381333931", "96385074", "10036000291459", "01234565"]);
  });
});

test("barcodes from the US and Canada, whose labels count fiber in the total carbohydrate", () => {
  const ours = ["00036000291452", "10036000291459", "07541234567899", "00000001234565"];   // UPC-A, its case, Canada, UPC-E
  const others = ["04006381333931", "05010029000061", "07501000111510", "09421035970006", "00000096385074"];   // Germany,
  expect(ours.map(northAmerican)).toEqual([true, true, true, true]);              // UK, Mexico, New Zealand, an EAN-8
  expect(others.map(northAmerican)).toEqual([false, false, false, false, false]);
  expect([labelCarbsOf("00036000291452"), labelCarbsOf("05010029000061")]).toEqual(["total", "available"]);
});

test("a scanned UPC-A shows as the 12 digits on the package", () => {
  expect(asPrinted("0073731004159")).toBe("073731004159");
  expect(asPrinted("4006381333931")).toBe("4006381333931");   // a real EAN-13 keeps its 13
  expect(asPrinted("96385074")).toBe("96385074");
});
