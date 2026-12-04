/** Tests for compare.ts: how labels round, and USDA's values next to Open Food Facts', per serving. */

import { describe, expect, test } from "vitest";
import { compareWithOff, labelRounded, labelsDiffer } from "./compare";
import type { BarcodeProduct } from "./foodData";
import type { OffProduct } from "./openFoodFacts";

// Semi-sweet morsels, as in the kitchen check: USDA's 2022 label had 8 g carbs per 15 g serving,
// Open Food Facts (and the package) 9 g.
const MORSELS: BarcodeProduct = {
  name: "SEMI-SWEET CHOCOLATE MORSELS", brand: "NESTLE", basis: "g",
  kcal: 466.67, fat: 26.67, protein: 3.33, carbs: 53.33, fiber: 6.67,
  serving: 15, servingUnit: "g", household: "1 tbsp", fdcId: 1, updatedYear: 2022, precise: null, labelCarbs: null,
};

function off(values: Partial<OffProduct["values"]>, more: Partial<OffProduct> = {}): OffProduct {
  return {
    code: "0028000217303", name: "Semi-sweet morsels", brand: "Nestlé", basis: "g",
    values: { kcal: 466.67, fat: 26.67, protein: 3.33, carbs: 53.33, fiber: 6.67, ...values },
    problem: null, energyMismatch: false, labelCarbs: "total", serving: 15, servingUnit: "g", servingText: "1 tbsp (15 g)",
    lastEdited: "2025-04-02", url: "https://world.openfoodfacts.org/product/0028000217303", ...more,
  };
}

describe("labelRounded, as US labels round per serving", () => {
  test("calories to 5 up to 50 and to 10 above, 0 under 5", () => {
    expect([4, 47, 50, 52, 56].map((kcal) => labelRounded("kcal", kcal))).toEqual([0, 45, 50, 50, 60]);
  });

  test("fat to 0.5 g under 5 g, others to 1 g; anything under 0.5 g is 0", () => {
    expect([0.4, 0.7, 4.8, 5.4].map((fat) => labelRounded("fat", fat))).toEqual([0, 0.5, 5, 5]);
    expect([0.4, 0.6, 8.4].map((carbs) => labelRounded("carbs", carbs))).toEqual([0, 1, 8]);
  });
});

describe("labelsDiffer", () => {
  test("amounts that print differently differ", () => {
    expect(labelsDiffer("carbs", 8, 9)).toBe(true);
    expect(labelsDiffer("kcal", 45, 50)).toBe(true);
    expect(labelsDiffer("kcal", 52, 58)).toBe(true);
  });

  test("amounts that print the same, or barely straddle a rounding boundary, don't", () => {
    expect(labelsDiffer("fat", 0, 0.4)).toBe(false);
    expect(labelsDiffer("fat", 4.8, 5.2)).toBe(false);
    expect(labelsDiffer("fat", 0.49, 0.51)).toBe(false);
    expect(labelsDiffer("kcal", 54, 56)).toBe(false);
  });

  test("a value only one source lists differs unless it prints as 0", () => {
    expect(labelsDiffer("fiber", null, 0)).toBe(false);
    expect(labelsDiffer("fiber", null, 0.3)).toBe(false);
    expect(labelsDiffer("fiber", 3, null)).toBe(true);
  });
});

describe("compareWithOff", () => {
  test("the morsels differ in carbs, per USDA's serving", () => {
    const comparison = compareWithOff(MORSELS, off({ carbs: 60 }));
    expect(comparison).toMatchObject({ comparable: true, basis: "g", assumedBasis: false, amount: 15, perServing: true,
                                       differing: ["carbs"] });
    if (!comparison?.comparable) throw new Error("not comparable");
    const carbs = comparison.values.find((value) => value.nutrient === "carbs")!;
    expect(carbs.usda).toBeCloseTo(8, 2);
    expect(carbs.off).toBeCloseTo(9, 9);
  });

  test("values within the label's rounding agree", () => {
    expect(compareWithOff(MORSELS, off({ kcal: 470, fat: 27, fiber: 6.5 }))).toMatchObject({ differing: [] });
  });

  test("Open Food Facts' basis is taken as USDA's when it doesn't say", () => {
    const cream: BarcodeProduct = { ...MORSELS, name: "HEAVY CREAM", basis: "ml", kcal: 333, fat: 33.3, protein: 2.8,
                                    carbs: 6.7, fiber: 0, serving: 15, servingUnit: "ml" };
    const offCream = off({ kcal: 333, fat: 33.3, protein: 2.8, carbs: 6.7, fiber: 0 },
                         { basis: null, serving: 15, servingUnit: "ml" });
    expect(compareWithOff(cream, offCream)).toMatchObject({ comparable: true, basis: "ml", assumedBasis: true,
                                                            amount: 15, differing: [] });
  });

  test("values per 100 g and per 100 ml can't be compared", () => {
    expect(compareWithOff({ ...MORSELS, basis: "ml", servingUnit: "ml" }, off({}))).toEqual({
      comparable: false, usdaBasis: "ml", offBasis: "g",
    });
  });

  test("without USDA's serving, Open Food Facts' is used, and without either, 100", () => {
    const noServing = { ...MORSELS, serving: null, servingUnit: null };
    expect(compareWithOff(noServing, off({}, { serving: 30 }))).toMatchObject({ amount: 30, perServing: true });
    expect(compareWithOff(noServing, off({}, { serving: 30, servingUnit: "ml" }))).toMatchObject({
      amount: 100, perServing: false,
    });
  });

  test("Open Food Facts' values that can't be used give nothing to compare", () => {
    expect(compareWithOff(MORSELS, off({ kcal: null, fat: null, protein: null, carbs: null, fiber: null },
                                       { problem: "no nutrition facts" }))).toBeNull();
  });
});
