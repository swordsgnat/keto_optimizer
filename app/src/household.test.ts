/** Tests for household.ts: household measures for amounts, and the kitchen measures Balance rounds to. */

import { describe, expect, test } from "vitest";
import { householdAmount, householdStep, measureFor, ML_IN, volumePortion } from "./household";

type Portions = [string, number][];
const inMl = (portions: Portions = []) => ({ basis: "ml" as const, portions });
const inGrams = (portions: Portions) => ({ basis: "g" as const, portions });

// Portions as the food data lists them (SR Legacy, and USDA labels' household servings).
const EGG: Portions = [["1 cup (4.86 large eggs)", 243], ["1 medium", 44], ["1 extra large", 56], ["1 small", 38],
                       ["1 jumbo", 63], ["1 large", 50]];
const BUTTER: Portions = [["1 pat (1\" sq, 1/3\" high)", 5], ["1 stick", 113], ["1 cup", 227], ["1 tbsp", 14.2]];
const SPINACH: Portions = [["1 leaf", 10], ["Guideline amount in salad", 50], ["1 baby leaf", 0.6], ["1 cup", 25]];
const ALMONDS: Portions = [["1 oz (23 whole kernels)", 28.35], ["1 almond", 1.2], ["1 cup, whole", 143]];
const CHICKEN: Portions = [["1 cup, chopped or diced", 140], ["0.5 breast, bone and skin removed", 86]];

describe("householdAmount: spoons and cups", () => {
  test("by volume: teaspoons, then tablespoons, then cups", () => {
    const cream = inMl([["1 tbsp", 15]]);
    expect([5, 15, 30, 45].map((ml) => householdAmount(cream, ml))).toEqual(["1 tsp", "1 tbsp", "2 tbsp", "3 tbsp"]);
    expect([60, 120, 155, 240, 600].map((ml) => householdAmount(cream, ml)))
      .toEqual(["¼ cup", "½ cup", "⅔ cup", "1 cup", "2½ cups"]);
  });

  test("small amounts in quarter teaspoons, and nothing when they round to 0", () => {
    expect(householdAmount(inMl(), 2)).toBe("½ tsp");
    expect(householdAmount(inMl(), 1.2)).toBe("¼ tsp");
    expect(householdAmount(inMl(), 0.4)).toBeNull();
    expect(householdAmount(inMl(), 0)).toBeNull();
  });

  test("by weight, from a plain volume portion", () => {
    expect(householdAmount(inGrams(BUTTER), 28)).toBe("2 tbsp");           // not "¼ stick"
    expect(householdAmount(inGrams([["2 tbsp", 30]]), 60)).toBe("¼ cup");   // sour cream's label serving
    expect(householdAmount(inGrams(SPINACH), 60)).toBe("2⅓ cups");          // not leaves
    expect(householdAmount(inGrams([["1 1/2 tsp", 6]]), 12)).toBe("1 tbsp");
  });
});

describe("householdAmount: counts", () => {
  test("eggs in large eggs", () => {
    expect([100, 75, 20].map((grams) => householdAmount(inGrams(EGG), grams))).toEqual(["2 large", "1½ large", "½ large"]);
  });

  test("natural counts come before spoons and cups, and are pluralized", () => {
    expect(householdAmount(inGrams([["1 slice", 17], ["shredded", 105]]), 34)).toBe("2 slices");
    expect(householdAmount(inGrams([["2 SLICES", 16], ["1 cup", 80]]), 40)).toBe("5 slices");
    expect(householdAmount(inGrams([["1 patty", 113]]), 226)).toBe("2 patties");
  });

  test("other counts when there's nothing else, in whole numbers from 10", () => {
    expect(householdAmount(inGrams(ALMONDS), 28)).toBe("23 almonds");
    expect(householdAmount(inGrams([["3 cookies", 30]]), 15)).toBe("1½ cookies");
    expect(householdAmount(inGrams([["5 pcs", 20]]), 8)).toBe("2 pieces");
  });

  test("nothing for weights, packaging, servings and portions with more to them", () => {
    for (const portions of [CHICKEN, [["1 serving", 30]], [["1 container", 150]], [["1 ONZ", 28]], [["28 g", 28]]] as Portions[]) {
      expect(householdAmount(inGrams(portions), 60)).toBeNull();
    }
    expect(measureFor(inGrams([]))).toBeNull();
  });
});

test("volumePortion: the largest plain one that's accepted", () => {
  expect(volumePortion(BUTTER)).toEqual({ ml: 236.588, amount: 227 });
  expect(volumePortion(BUTTER, (ml) => ml < 100)).toEqual({ ml: 14.7868, amount: 14.2 });
  expect(volumePortion(EGG)).toBeNull();
});

describe("householdStep: what Balance rounds to without a scale", () => {
  test("spoons and cups by the amount, as they're shown: ¼ tsp, ½ tbsp, ¼ cup", () => {
    const cream = inMl([["1 tbsp", 15]]);
    expect(householdStep(cream, 5)).toBeCloseTo(ML_IN.tsp / 4, 9);
    expect(householdStep(cream, 15)).toBeCloseTo(ML_IN.tbsp / 2, 9);
    expect(householdStep(cream, 120)).toBeCloseTo(ML_IN.cup / 4, 9);
    expect(householdStep(cream, 0)).toBeCloseTo(ML_IN.tbsp / 2, 9);   // none yet: in tablespoons
    // Each step's multiples are shown exactly: 3 steps of ½ tbsp is "1½ tbsp".
    expect(householdAmount(cream, 3 * householdStep(cream, 15)!)).toBe("1½ tbsp");
    expect(householdAmount(cream, 3 * householdStep(cream, 120)!)).toBe("¾ cup");
    // Also past the next unit's start, below a cup: 11 half tablespoons is 5½ tbsp, not ⅓ cup
    // (5⅓ tbsp); from a cup on, cups.
    expect([8, 11, 30, 34].map((steps) => householdAmount(cream, steps * householdStep(cream, 15)!)))
      .toEqual(["¼ cup", "5½ tbsp", "15 tbsp", "1 cup"]);
    expect(householdAmount(cream, 13 * householdStep(cream, 5)!)).toBe("3¼ tsp");
    // Typed amounts aren't exactly on a spoon's steps, so they're shown as before.
    expect([81, 16].map((ml) => householdAmount(cream, ml))).toEqual(["⅓ cup", "1 tbsp"]);
  });

  test("by weight, through the food's volume portion", () => {
    expect(householdStep(inGrams(BUTTER), 14.2)).toBeCloseTo((ML_IN.tbsp / 2) * (227 / 236.588), 9);   // 7.09 g
    expect(householdStep(inGrams(SPINACH), 60)).toBeCloseTo((ML_IN.cup / 4) * (25 / ML_IN.cup), 9);    // 6.25 g
  });

  test("whole pieces, halves of big ones, and none for less than one", () => {
    expect([100, 40, 0].map((grams) => householdStep(inGrams(EGG), grams))).toEqual([50, 50, 50]);
    expect(householdStep(inGrams(EGG), 20)).toBeNull();   // half an egg: weighed instead
    expect(householdStep(inGrams([["1 slice", 17]]), 34)).toBe(17);
    expect(householdStep(inGrams([["1 steak", 266]]), 266)).toBe(133);
    expect(householdStep(inGrams([["1 head", 840]]), 100)).toBeNull();
  });

  test("none without a plain measure", () => {
    expect(householdStep(inGrams(CHICKEN), 100)).toBeNull();
    expect(householdStep(inGrams([]), 100)).toBeNull();
  });
});
