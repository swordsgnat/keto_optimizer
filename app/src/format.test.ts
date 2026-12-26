/** Tests for format.ts: numbers, amounts, names and dates as the app shows them. */

import { expect, test } from "vitest";
import { displayName, formatAmount, formatChange, formatDate, formatGrams, formatKcal, formatRatio, formatTimes, localDate, parseAmount, trimmed } from "./format";

test("dates read as 29 Oct 2026 (on one line), times on the device's calendar", () => {
  const spaced = (text: string) => text.replaceAll("\u00a0", " ");
  expect([formatDate("2026-10-29"), formatDate("2026-01-04")].map(spaced)).toEqual(["29 Oct 2026", "4 Jan 2026"]);
  expect(formatDate("2026-10-29")).not.toContain(" ");
  expect(spaced(formatDate(new Date(2026, 11, 4, 23, 30).toISOString()))).toBe("4 Dec 2026");
  expect([formatDate("2018-04"), formatDate("2026-13-01"), formatDate("soon")]).toEqual(["2018-04", "2026-13-01", "soon"]);
  expect(localDate(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
});

test("numbers drop trailing zeros and -0", () => {
  expect([trimmed(2, 2), trimmed(1.5, 2), trimmed(-0.0001, 2)]).toEqual(["2", "1.5", "0"]);
  expect([formatRatio(2), formatRatio(1.956), formatRatio(null), formatRatio(Infinity)]).toEqual(["2:1", "1.96:1", "–", "pure fat"]);
  expect([formatAmount(15), formatAmount(14.25), formatGrams(5.43), formatGrams(12.6), formatKcal(49.6)])
    .toEqual(["15", "14.3", "5.4", "13", "50"]);
  expect([formatChange(12), formatChange(-30), formatChange(0.01)]).toEqual(["+12", "−30", "0"]);
  expect([formatTimes(0.866), formatTimes(2), formatTimes(10.753)]).toEqual(["×0.87", "×2", "×10.8"]);
});

test("amounts as typed", () => {
  expect(["12", "12.5", "12,5", ".5", "12.", " 7 "].map(parseAmount)).toEqual([12, 12.5, 12.5, 0.5, 12, 7]);
  expect(["", "-1", "abc", "1e3", "1.2.3", "Infinity"].map(parseAmount)).toEqual([null, null, null, null, null, null]);
});

test("names in capitals get title case; others are kept", () => {
  expect(displayName("HEAVY CREAM")).toBe("Heavy Cream");
  expect(displayName("SIGGI'S SKYR, 4% MILK FAT")).toBe("Siggi's Skyr, 4% Milk Fat");
  expect(displayName("Egg, whole, raw")).toBe("Egg, whole, raw");
  expect(displayName("100%")).toBe("100%");
});
