/** Tests for labelEntry.ts: reading the numbers typed from a label, and filling the form in from a product. */

import { describe, expect, test } from "vitest";
import { EMPTY_LABEL, labelFormFrom, parseLabelNumber, readLabel, type LabelForm } from "./labelEntry";

const CHEDDAR: LabelForm = { ...EMPTY_LABEL, name: "Cheddar", serving: "28", kcal: "110", fat: "9", protein: "7", carbs: "<1" };

test("label numbers", () => {
  expect(parseLabelNumber("5")).toEqual({ value: 5, lessThan: false });
  expect(parseLabelNumber("5 g")).toEqual({ value: 5, lessThan: false });
  expect(parseLabelNumber("0,5g")).toEqual({ value: 0.5, lessThan: false });
  expect(parseLabelNumber("120 kcal")).toEqual({ value: 120, lessThan: false });
  expect(parseLabelNumber("<1g")).toEqual({ value: 0.5, lessThan: true });
  expect(parseLabelNumber("less than 1 g")).toEqual({ value: 0.5, lessThan: true });
  expect(parseLabelNumber("  ")).toBeNull();
  expect(parseLabelNumber("five")).toBe("invalid");
  expect(parseLabelNumber("-2")).toBe("invalid");
});

describe("readLabel", () => {
  test("per serving becomes per 100", () => {
    const result = readLabel(CHEDDAR);
    expect(result.errors).toEqual({});
    expect(result.basis).toBe("g");
    expect(result.serving).toBe(28);
    expect(result.per100!.fat).toBeCloseTo(32.142857, 5);
    expect(result.per100!.carbs).toBeCloseTo(1.785714, 5);   // "<1" counts as 0.5 g
    expect(result.per100!.fiber).toBeNull();
    expect(result.notes).toEqual(['Total carbs "<1" counts as 0.5 g.']);
    expect(result.warning).toBeNull();
  });

  test("what's missing or wrong is pointed out", () => {
    expect(Object.keys(readLabel(EMPTY_LABEL).errors).sort()).toEqual(["carbs", "fat", "name", "protein", "serving"]);
    expect(readLabel({ ...CHEDDAR, fat: "lots" }).errors.fat).toBe("Enter a number, such as 5 or <1.");
    expect(readLabel({ ...CHEDDAR, serving: "0" }).errors.serving).toBeDefined();
    expect(readLabel({ ...CHEDDAR, carbs: "2", fiber: "5" }).errors.fiber).toContain("can't be more than total carbs");
    expect(readLabel({ ...CHEDDAR, serving: "10" }).errors.serving).toContain("more than the serving weighs");
    expect(readLabel({ ...CHEDDAR, serving: "12", unit: "ml" }).errors).toEqual({});   // 100 ml can weigh more than 100 g
  });

  test("calories: worked out when blank, a warning when they don't fit", () => {
    const blank = readLabel({ ...CHEDDAR, kcal: "" });
    expect(blank.per100!.kcal).toBeCloseTo((9 * 9 + 4 * 7.5) / 0.28, 6);
    expect(blank.notes).toContain("Calories are worked out from the fat, protein and carbs.");
    expect(readLabel({ ...CHEDDAR, kcal: "200" }).warning).toBe(
      "The calories (200 kcal) don't fit the fat, protein and carbs, which give about 111 kcal. Check the numbers against the label.");
    const impossible = readLabel({ ...CHEDDAR, kcal: "300" });   // over 950 kcal per 100 g
    expect(impossible.per100!.kcal).toBeCloseTo((9 * 9 + 4 * 7.5) / 0.28, 6);
    expect(impossible.warning).toContain("Until then, the app uses the calories worked out from them.");
  });
});

test("a form filled per serving from values per 100", () => {
  const form = labelFormFrom("Sour Cream", "Ahold", { kcal: 200, fat: 16.67, protein: 3.33, carbs: 6.67, fiber: null }, "g", 30);
  expect(form).toEqual({ name: "Sour Cream", brand: "Ahold", serving: "30", unit: "g", kcal: "60", fat: "5", protein: "1",
                         carbs: "2", fiber: "", labelCarbs: "total" });
  expect(labelFormFrom("Oil", null, { kcal: 884, fat: 100, protein: 0, carbs: 0, fiber: 0 }, "ml", null).serving).toBe("100");
});

describe("labels that list fiber apart from carbohydrate (Europe, Australia, New Zealand)", () => {
  // Wheat biscuits with a UK label, per 2-biscuit serving of 37.5 g: carbohydrate 25.9 g, fibre 3.8 g.
  const BISCUITS: LabelForm = { ...EMPTY_LABEL, name: "Wheat biscuits", serving: "37.5", kcal: "136", fat: "0.8",
                                protein: "4.5", carbs: "25.9", fiber: "3.8", labelCarbs: "available" };

  test("the fiber is added to the carbs, as US labels count them", () => {
    const result = readLabel(BISCUITS);
    expect(result.errors).toEqual({});
    expect(result.per100!.carbs).toBeCloseTo((25.9 + 3.8) / 0.375, 6);
    expect(result.per100!.fiber).toBeCloseTo(3.8 / 0.375, 6);
    expect(result.warning).toBeNull();
    expect(readLabel({ ...BISCUITS, fiber: "" }).per100!.carbs).toBeCloseTo(25.9 / 0.375, 6);   // no fiber listed
  });

  test("fiber can be more than the carbohydrate, and the carbohydrate is named as on the label", () => {
    expect(readLabel({ ...BISCUITS, carbs: "1", fiber: "5" }).errors).toEqual({});
    expect(readLabel({ ...BISCUITS, labelCarbs: "total", carbs: "1", fiber: "5" }).errors.fiber).toBeDefined();
    expect(readLabel({ ...BISCUITS, carbs: "" }).errors.carbs).toBe("Enter the carbohydrate (0 if the label says 0).");
    expect(readLabel({ ...BISCUITS, carbs: "<1" }).notes).toEqual(['Carbohydrate "<1" counts as 0.5 g.']);
  });

  test("a form shows the carbohydrate without the fiber, and reads back the same", () => {
    const per100 = { kcal: 362, fat: 2, protein: 12, carbs: 79, fiber: 10 };
    const form = labelFormFrom("Wheat biscuits", null, per100, "g", 37.5, "available");
    expect([form.carbs, form.fiber, form.labelCarbs]).toEqual(["26", "3.8", "available"]);   // (79 - 10) × 0.375 = 25.9
    expect(readLabel(form).per100!.carbs).toBeCloseTo((26 + 3.8) / 0.375, 6);
    expect(labelFormFrom("Wheat biscuits", null, per100, "g", 37.5).carbs).toBe("30");     // a US label's total
  });
});
