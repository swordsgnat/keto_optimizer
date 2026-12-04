import { describe, expect, test } from "vitest";
import { householdAmount, measureFor, volumePortion } from "./household";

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
