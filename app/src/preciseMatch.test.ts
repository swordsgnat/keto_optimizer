/** Tests for preciseMatch.ts: which products can be matched, the search it starts with, and the zeros it fills in. */

import { describe, expect, test } from "vitest";
import type { GenericFood } from "./foodData";
import { createIngredient, type Ingredient } from "./meal";
import { canMatchPrecisely, fillLabelZeros, gramsPerMl, suggestedQuery } from "./preciseMatch";

const food = (id: number, name: string, values: number[], portions: [string, number][] = []): GenericFood => {
  const [kcal, fat, protein, carbs, fiber] = values;
  return { id, name, source: "sr", kcal, fat, protein, carbs, fiber, portions };
};
// Values per 100 g from SR Legacy, with their portions.
const LEMON = food(167747, "Lemon juice, raw", [22, 0.24, 0.35, 6.9, 0.3],
                   [["1 wedge yields", 5.9], ["1 lemon yields", 48], ["1 cup", 244], ["1 fl oz", 30.5]]);
const CREAM = food(170859, "Cream, fluid, heavy whipping", [340, 36.08, 2.84, 2.79, 0],
                   [["1 cup, whipped", 120], ["1 cup, fluid (yields 2 cups whipped)", 238], ["1 tbsp", 15], ["1 fl oz", 29.8]]);
const CANOLA = food(172336, "Oil, canola", [884, 100, 0, 0, 0], [["1 tsp", 4.5], ["1 cup", 218], ["1 tbsp", 14]]);
const HONEY = food(169640, "Honey", [304, 0, 0.3, 82.4, 0.2], [["1 cup", 339], ["1 tbsp", 21]]);
const VINEGAR = food(173469, "Vinegar, cider", [21, 0, 0, 0.93, 0], [["1 tbsp", 14.9], ["1 cup", 239]]);

/** A USDA product per 100 of `basis`, with its label's serving. */
function product(name: string, basis: "g" | "ml", serving: number | null, values: number[],
                 precise = false): Ingredient {
  const [kcal, fat, protein, carbs, fiber] = values;
  return createIngredient({
    name, brand: null, basis, per100: { kcal, fat, protein, carbs, fiber: fiber ?? null },
    amount: serving ?? 100, portions: serving === null ? [] : [["1 serving", serving]],
    source: { kind: "usda", key: "00000000000000", fdcId: 1, updatedYear: 2024, precise },
  });
}

describe("gramsPerMl", () => {
  test("from the largest plain volume portion", () => {
    expect(gramsPerMl(CANOLA)).toBeCloseTo(218 / 236.588, 6);
    expect(gramsPerMl(LEMON)).toBeCloseTo(244 / 236.588, 6);
  });

  test("portions with more words don't count, and fractions do", () => {
    expect(gramsPerMl(CREAM)).toBeCloseTo(29.8 / 29.5735, 6);   // not "1 cup, whipped"
    expect(gramsPerMl(food(1, "x", [0, 0, 0, 0, 0], [["1/2 cup", 120]]))).toBeCloseTo(120 / 118.294, 6);
  });

  test("null without one", () => {
    expect(gramsPerMl(food(1, "Egg, whole, raw, fresh", [143, 9.5, 12.6, 0.7, 0], [["1 large", 50]]))).toBeNull();
  });
});

describe("canMatchPrecisely", () => {
  test("a USDA product with a label zero and a serving", () => {
    expect(canMatchPrecisely(product("Lemon juice", "ml", 5, [0, 0, 0, 0]))).toBe(true);
  });

  test("not with lab values already, without a serving, or without zeros", () => {
    expect(canMatchPrecisely(product("Lemon juice", "ml", 5, [0, 0, 0, 0], true))).toBe(false);
    expect(canMatchPrecisely(product("Lemon juice", "ml", null, [0, 0, 0, 0]))).toBe(false);
    expect(canMatchPrecisely(product("Syrup", "ml", 30, [133, 1, 1, 33]))).toBe(false);
  });

  test("not for other sources", () => {
    const egg = createIngredient({ name: "Egg", brand: null, basis: "g", per100: { kcal: 143, fat: 9.5, protein: 12.6, carbs: 0, fiber: 0 },
                                   amount: 50, portions: [["1 large", 50]], source: { kind: "generic", id: 1, dataset: "sr" } });
    expect(canMatchPrecisely(egg)).toBe(false);
  });
});

describe("fillLabelZeros, as food_data.fill_label_zeros", () => {
  test("lemon juice by the teaspoon: every zero filled in, per 100 ml", () => {
    const match = fillLabelZeros(product("Lemon juice", "ml", 5, [0, 0, 0, 0]), LEMON);
    if (match.kind !== "fills") throw new Error(match.kind);
    const density = 244 / 236.588;
    expect(match.filled).toEqual(["kcal", "fat", "protein", "carbs", "fiber"]);
    expect(match.per100.carbs).toBeCloseTo(6.9 * density, 9);
    expect(match.per100.fiber).toBeCloseTo(0.3 * density, 9);
    expect(match.gramsPerMl).toBeCloseTo(density, 9);
    expect(match.differs).toEqual([]);
  });

  test("heavy cream: the label's zero protein and carbs, keeping its fat and calories", () => {
    const match = fillLabelZeros(product("Heavy cream", "ml", 15, [333, 33.3, 0, 0, 0]), CREAM);
    expect(match).toMatchObject({ kind: "fills", filled: ["protein", "carbs"], differs: [] });
    if (match.kind !== "fills") throw new Error(match.kind);
    expect(match.per100).toMatchObject({ kcal: 333, fat: 33.3, fiber: 0 });
    expect(match.per100.protein).toBeCloseTo(2.84 * (29.8 / 29.5735), 9);
  });

  test("a lab food the label would show isn't a match", () => {
    // By the tablespoon, lemon juice's carbs (about 1 g) would show on the label.
    expect(fillLabelZeros(product("Lemon juice", "ml", 15, [0, 0, 0, 0]), LEMON)).toMatchObject({
      kind: "label-shows", nutrient: "carbs", serving: 15,
    });
  });

  test("nothing to fill in when the lab food has none either", () => {
    expect(fillLabelZeros(product("Rice vinegar", "ml", 15, [0, 0, 0, 0]), CANOLA)).toMatchObject({ kind: "label-shows", nutrient: "kcal" });
    expect(fillLabelZeros(product("Apple cider vinegar", "ml", 15, [3, 0, 0, 0.9]), VINEGAR)).toEqual({
      kind: "nothing", zeros: ["fat", "protein"],
    });
  });

  test("the label's other values that would print differently are pointed out", () => {
    // A sugar-free syrup matched with honey: the protein fits, but honey's carbs and calories don't.
    const match = fillLabelZeros(product("Sugar-free syrup", "ml", 30, [133, 0, 0, 33]), HONEY);
    expect(match).toMatchObject({ kind: "fills", filled: ["protein"], differs: ["kcal", "carbs"] });
  });

  test("products measured in grams use the lab values as they are", () => {
    const match = fillLabelZeros(product("Dijon mustard", "g", 5, [60, 0, 0, 0]),
                                 food(172234, "Mustard, prepared, yellow", [60, 3.34, 3.74, 5.83, 4], [["1 teaspoon", 6]]));
    expect(match).toMatchObject({ kind: "fills", filled: ["fat", "protein", "carbs", "fiber"], gramsPerMl: null,
                                  per100: { fat: 3.34, protein: 3.74, carbs: 5.83, fiber: 4 } });
  });
});

describe("suggestedQuery", () => {
  const foods = [CREAM, LEMON, CANOLA, HONEY, food(172234, "Mustard, prepared, yellow", [60, 3.3, 3.7, 5.8, 4])];

  test("the whole name when it finds something", () => {
    expect(suggestedQuery("Heavy Whipping Cream", foods)).toBe("heavy whipping cream");
  });

  test("otherwise the longest run of its words that does, later words first", () => {
    expect(suggestedQuery("Organic Lemon Juice From Concentrate", foods)).toBe("lemon juice");
    expect(suggestedQuery("Dijon Mustard", foods)).toBe("mustard");
  });

  test("the name's words when nothing matches", () => {
    expect(suggestedQuery("Xylo Bar", foods)).toBe("xylo bar");
  });
});
