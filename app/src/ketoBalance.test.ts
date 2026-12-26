/**
 * Tests for ketoBalance.ts: the test meals in test_vectors/meals.json, which must give the
 * results of Balance's original Python version, and tests of its behaviour, ported one for one
 * from the Python version's.
 */

import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import {
  balance,
  combinations,
  DEFAULT_TOLERANCE,
  loadSolver,
  Meal,
  pySum,
  ratioRange,
  roundToSteps,
  stepWeights,
  type BalanceResult,
  type IngredientInput,
  type MealInput,
  type Suggestion,
} from "./ketoBalance";

interface Case {
  name: string;
  meal: MealInput;
  expected: BalanceResult;
}
const VECTORS: { cases: Case[] } = JSON.parse(
  readFileSync(new URL("../../test_vectors/meals.json", import.meta.url), "utf8"),
);

const PROTEIN = { fat: 0, protein: 100, carbs: 0 };   // pure protein, so the arithmetic is easy
const FAT = { fat: 100, protein: 0, carbs: 0 };       // pure fat

/** Pure protein and pure fat; without the calorie and amount ranges unless asked (null: the defaults). */
function twoFoods({ protein = 10, fat = 5, ratio = 2, step = null as number | null, proteinOptions = {}, fatOptions = {},
                    limits = undefined as MealInput["goals"]["limits"], calories = false as number | false | null,
                    amounts = false as number | false | null } = {}): MealInput {
  return {
    ingredients: [{ name: "P", per100: PROTEIN, amount: protein, ...proteinOptions },
                  { name: "F", per100: FAT, amount: fat, ...fatOptions }],
    goals: { ratio, ...(limits ? { limits } : {}) },
    step,
    calorieRange: calories,
    amountRange: amounts,
  };
}

function byStrategy(result: BalanceResult): Record<string, Suggestion> {
  return Object.fromEntries(result.suggestions.map((s) => [s.strategy, s]));
}

function expectAmounts(actual: number[], expected: number[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((a, i) => expect(a).toBeCloseTo(expected[i], 4));
}

/** Rounded amounts must match exactly; other numbers to within 1e-4 (see meals.json). */
function expectClose(actual: unknown, expected: unknown, where: string, exact = false): void {
  if (Array.isArray(expected)) {
    expect(Array.isArray(actual), where).toBe(true);
    const list = actual as unknown[];
    expect(list.length, where).toBe(expected.length);
    expected.forEach((e, i) => expectClose(list[i], e, `${where}[${i}]`, exact));
  } else if (typeof expected === "object" && expected !== null) {
    expect(typeof actual === "object" && actual !== null, where).toBe(true);
    const record = actual as Record<string, unknown>;
    expect(Object.keys(record).sort(), where).toEqual(Object.keys(expected).sort());
    const rounded = (expected as { rounded?: unknown }).rounded === true;
    for (const [key, value] of Object.entries(expected)) {
      expectClose(record[key], value, `${where}.${key}`, key === "amounts" && rounded);
    }
  } else if (typeof expected === "number" && !exact) {
    expect(typeof actual, where).toBe("number");
    expect(Math.abs((actual as number) - expected), where).toBeLessThanOrEqual(1e-4);
  } else {
    expect(actual, where).toBe(expected);
  }
}

beforeAll(async () => {
  await loadSolver();
});

describe("shared test meals", () => {
  test.each(VECTORS.cases.map((c) => [c.name, c] as const))("%s", (_, c) => {
    expectClose(balance(c.meal), c.expected, c.name);
  });

  test("the suggestions meet the goals", () => {
    for (const c of VECTORS.cases) {
      if (c.expected.status === "invalid") continue;
      const meal = new Meal(c.meal);
      if (meal.method !== null && meal.defaultKcal && meal.amount.some((_, i) => meal.mustChange(i))) {
        meal.limits.delete("kcal");   // a limit that asks for another size of the recipe
      }
      for (const suggestion of c.expected.suggestions) {
        const tolerance = suggestion.rounded ? suggestion.tolerance! : 1e-6;
        expect(meal.meetsGoals(suggestion.amounts, tolerance), c.name).toBe(true);
        suggestion.amounts.forEach((amount, i) => {
          if (meal.locked[i]) expect(amount).toBe(meal.amount[i]);
          if (suggestion.rounded && suggestion.changed.includes(i)) {
            let step = meal.steps[i]!;
            if (suggestion.strategy === "proportional" && step === meal.step && suggestion.exact[i] < 9.95 * step) step /= 10;
            expect(amount / step).toBeCloseTo(Math.round(amount / step), 7);
          }
        });
      }
    }
  });
});

describe("balance", () => {
  test("spread moves every food in proportion to its effect", () => {
    // fat - 2 * protein = 0: the closest point to (10, 5) is (4, 8), changes -6 and +3
    const result = balance(twoFoods());
    expect(result.status).toBe("ok");
    expectAmounts(byStrategy(result).spread.exact, [4, 8]);
    expect(byStrategy(result).spread.ratio).toBeCloseTo(2, 7);
  });

  test("fewest changes one food when it can", () => {
    // cutting protein to 2.5 (change 7.5) beats adding 15 g fat
    const fewest = byStrategy(balance(twoFoods())).fewest;
    expectAmounts(fewest.exact, [2.5, 5]);
    expect(fewest.changed).toEqual([0]);
  });

  test("rounding to steps keeps the ratio and breaks ties toward less", () => {
    // 2.5 g can't be rounded alone without breaking the ratio; (2, 4) and (3, 6) tie
    const fewest = byStrategy(balance(twoFoods({ step: 1 }))).fewest;
    expect(fewest.amounts).toEqual([2, 4]);
    expect(fewest.changed).toEqual([0, 1]);
    expect(fewest.rounded).toBe(true);
    expect(byStrategy(balance(twoFoods({ step: 1 }))).spread.amounts).toEqual([4, 8]);
  });

  test("ties go the same way every time", () => {
    // two pure proteins at 10 g and pure fat locked at 5 g: 5:13 needs 13 g of protein in all
    const meal: MealInput = {
      ingredients: [{ name: "P1", per100: PROTEIN, amount: 10 }, { name: "P2", per100: PROTEIN, amount: 10 },
                    { name: "F", per100: FAT, amount: 5, locked: true }],
      goals: { ratio: 5 / 13 }, step: 1, tolerance: 0.01, amountRange: false,
    };
    const result = byStrategy(balance(meal));
    // cutting either protein alone costs the same: the first is kept
    expect(result.fewest.amounts).toEqual([3, 10, 5]);
    // 6.5 g each; the tolerance rules out 6 + 6 and 7 + 7, and of 6 + 7 and 7 + 6,
    // the later ingredient is rounded down
    expectAmounts(result.spread.exact, [6.5, 6.5, 5]);
    expect(result.spread.amounts).toEqual([7, 6, 5]);
  });

  test("null means the default", () => {
    const food = { fat: 10, protein: 5, carbs: 10, fiber: null, kcal: null };
    const meal = new Meal({
      ingredients: [{ name: null, per100: food, amount: 1, min: null, max: null, locked: null, aim: null }],
      goals: { ratio: 1, netCarbs: null, limits: null }, step: null, tolerance: null,
    });
    expect([meal.names, meal.lower, meal.upper, meal.locked, meal.aim])
      .toEqual([["ingredient 1"], [0], [Infinity], [false], null]);
    expect([meal.netCarbs, meal.step, meal.tolerance]).toEqual([true, null, DEFAULT_TOLERANCE]);
  });

  test("a locked food never changes", () => {
    const result = balance(twoFoods({ proteinOptions: { locked: true } }));
    for (const suggestion of result.suggestions) expectAmounts(suggestion.exact, [10, 20]);
    expect(result.suggestions).toHaveLength(1);   // fewest and spread agree, shown once
  });

  test("a food outside its limits must change", () => {
    // already at 0.5:1, but protein is above its maximum of 8
    const fewest = byStrategy(balance(twoFoods({ ratio: 0.5, proteinOptions: { max: 8 } }))).fewest;
    expectAmounts(fewest.exact, [8, 4]);
    expect(fewest.changed).toEqual([0, 1]);
  });

  test("already balanced", () => {
    expect(balance(twoFoods({ protein: 5, fat: 10 })).status).toBe("balanced");
  });

  test("the most of a food", () => {
    // (10, 5) is 85 kcal, so 127.5 at most; 2:1 is 4 + 2 * 9 = 22 kcal per gram of protein
    const result = balance(twoFoods({ proteinOptions: { aim: "most" }, calories: null, amounts: null }));
    expect(result.suggestions.map((s) => s.strategy)).toEqual(["most"]);
    expectAmounts(result.suggestions[0].exact, [127.5 / 22, 127.5 / 11]);
    // whole grams: 5 g of protein, and the fat nearest to what it was
    const rounded = balance(twoFoods({ proteinOptions: { aim: "most" }, calories: null, amounts: null, step: 1 }));
    expect(rounded.suggestions[0].amounts).toEqual([5, 10]);
    // its own limits count, and a meal on target still changes
    const limited = twoFoods({ protein: 5, fat: 10, proteinOptions: { aim: "most", max: 5.5 }, calories: null, amounts: null });
    expectAmounts(balance(limited).suggestions[0].exact, [5.5, 11]);
  });

  test("the least of a food keeps half of the rest", () => {
    // half of the protein (5 g) needs 10 g of fat; without the amount range, only the calorie
    // range's least (42.5 kcal, at 22 kcal per gram of protein) stops them
    const half = balance(twoFoods({ fatOptions: { aim: "least" }, calories: null, amounts: null }));
    expectAmounts(half.suggestions[0].exact, [5, 10]);
    const free = balance(twoFoods({ fatOptions: { aim: "least" }, calories: null }));
    expectAmounts(free.suggestions[0].exact, [42.5 / 22, 42.5 / 11]);
  });

  test("an aim lets the rest go below half when it has to", () => {
    // the fat can't go above 6 g, so at 2:1 the protein can't stay at 5 g (half) or more
    const result = balance(twoFoods({ fatOptions: { max: 6, aim: "most" }, calories: null, amounts: null }));
    expectAmounts(result.suggestions[0].exact, [3, 6]);
  });

  test("an aim already met is balanced", () => {
    const meal = twoFoods({ protein: 5, fat: 10, proteinOptions: { aim: "most", max: 5 }, calories: null, amounts: null });
    expect(balance(meal)).toEqual({ status: "balanced", suggestions: [], problem: null });
  });

  test("no most", () => {
    // without any calorie limit, protein and fat could go up together for ever
    const most = balance(twoFoods({ proteinOptions: { aim: "most" } }));
    expect([most.status, most.problem]).toEqual(["unreachable", { code: "no-most", name: "P" }]);
    // there is always a least
    const least = balance(twoFoods({ proteinOptions: { aim: "least" }, limits: { fat: [3, null] } }));
    expectAmounts(least.suggestions[0].exact, [1.5, 3]);
  });

  test("one aim at most, and a locked food has none", () => {
    const both = balance(twoFoods({ proteinOptions: { aim: "most" }, fatOptions: { aim: "least" } }));
    expect(both.problem?.detail).toBe("only one ingredient can have an aim");
    const locked = { proteinOptions: { aim: "most", locked: true } };
    expect(new Meal(twoFoods({ ...locked, fatOptions: { aim: "least" } })).aim).toEqual([1, "least"]);
    expect(new Meal(twoFoods(locked)).aim).toBeNull();
  });

  test("ratio out of reach", () => {
    const result = balance(twoFoods({ fatOptions: { max: 15 }, proteinOptions: { locked: true } }));
    expect(result.status).toBe("unreachable");
    const problem = result.problem!;
    expect([problem.code, problem.highest, problem.limitsInTheWay]).toEqual(["ratio-too-high", 1.5, true]);
    expect(problem.fattiest).toBe("F");
    expect(problem.fattiestRatio).toBeNull();   // pure fat: no protein or carbs at all
  });

  test("a limit conflict names the limit and the closest value", () => {
    // protein locked at 10 g needs 20 g fat at 2:1: 40 + 180 = 220 kcal at least
    const problem = balance(twoFoods({ proteinOptions: { locked: true }, limits: { kcal: [null, 200] } })).problem!;
    expect(problem.code).toBe("limits-conflict");
    const conflicts = problem.conflicts as Record<string, unknown>[];
    expect(conflicts).toHaveLength(1);
    expect([conflicts[0].limit, conflicts[0].side, conflicts[0].value]).toEqual(["kcal", "max", 200]);
    expect(conflicts[0].closest).toBeCloseTo(220, 7);
  });

  test("amounts stay between half and double when they can", () => {
    // fat = 3 * protein from (10, 10): alone, protein would go to 3.3 or fat to 30; within
    // [5, 20] both change, to the closest point (5, 15), so both strategies agree
    const result = balance(twoFoods({ protein: 10, fat: 10, ratio: 3, amounts: null }));
    expect(result.suggestions.map((s) => s.strategy)).toEqual(["fewest"]);
    expectAmounts(result.suggestions[0].exact, [5, 15]);
    const loose = byStrategy(balance(twoFoods({ protein: 10, fat: 10, ratio: 3 })));
    expectAmounts(loose.fewest.exact, [10 / 3, 10]);
    expectAmounts(loose.spread.exact, [4, 12]);
  });

  test("amounts leave the range when the goal needs it", () => {
    // 10:1 needs fat at 10 times protein: impossible within [5, 20] each
    const spread = byStrategy(balance(twoFoods({ protein: 10, fat: 10, ratio: 10, amounts: null }))).spread;
    expectAmounts(spread.exact, [220 / 202, 2200 / 202]);
  });

  test("an ingredient at 0 has no amount range", () => {
    // fat from 0 to 20 alone; spread keeps protein at least 5 (from 10), so fat is 10
    const result = byStrategy(balance(twoFoods({ protein: 10, fat: 0, amounts: null })));
    expectAmounts(result.fewest.exact, [10, 20]);
    expectAmounts(result.spread.exact, [5, 10]);
  });

  test("calories stay within half of the meal's", () => {
    // (10, 1) is 49 kcal, so 24.5 to 73.5: fewest changes can't cut protein alone (to 1/3 g,
    // 10 kcal) or add fat alone (to 30 g, 310 kcal), so it changes both, as spread does
    const result = balance(twoFoods({ protein: 10, fat: 1, ratio: 3, calories: null }));
    expect(result.suggestions.map((s) => s.strategy)).toEqual(["fewest"]);
    expectAmounts(result.suggestions[0].exact, [1.3, 3.9]);
    expect([...new Meal(twoFoods({ protein: 10, fat: 1, calories: null })).limits]).toEqual([["kcal", [24.5, 73.5]]]);
  });

  test("calories out of range explained", () => {
    // with protein locked at 10 g, 3:1 needs 30 g fat: 310 kcal, over the range's 73.5
    const result = balance(twoFoods({ protein: 10, fat: 1, ratio: 3, proteinOptions: { locked: true }, calories: null }));
    expect(result.status).toBe("unreachable");
    expect(result.problem).toEqual({ code: "limits-conflict", conflicts: [
      { limit: "kcal", side: "max", value: 73.5, closest: 310, default: true }] });
    // the user's own calorie limits replace the range; so does turning it off
    for (const meal of [twoFoods({ protein: 10, fat: 1, ratio: 3, proteinOptions: { locked: true },
                                   limits: { kcal: [null, 400] }, calories: null }),
                        twoFoods({ protein: 10, fat: 1, ratio: 3, proteinOptions: { locked: true } })]) {
      const found = balance(meal);
      expect(found.status).toBe("ok");
      expectAmounts(found.suggestions[0].exact, [10, 30]);
    }
  });

  test("range options", () => {
    expect([new Meal(twoFoods({ calories: null })).limits.get("kcal"), new Meal(twoFoods({ amounts: null })).amountRange])
      .toEqual([[42.5, 127.5], 2]);
    expect(new Meal(twoFoods({ calories: 0.2, amounts: 3 })).amountRange).toBe(3);
    expect(new Meal(twoFoods({ protein: 10, fat: 0, calories: 0.2 })).limits.get("kcal")).toEqual([32, 48]);
    expect(new Meal(twoFoods({ protein: 0, fat: 0, calories: null })).limits.size).toBe(0);   // nothing to keep near
    for (const meal of [twoFoods({ calories: -0.1 }), twoFoods({ amounts: 0.5 }),
                        { ...twoFoods(), calorieRange: true } as unknown as MealInput]) {
      expect(balance(meal).status, JSON.stringify(meal)).toBe("invalid");
    }
  });

  test("each ingredient can have its own step", () => {
    // protein by 3 g, fat by 4 g: 2:1 needs fat = 2 * protein, and the closest such amounts on
    // both steps are 6 and 12 (3 and 8 would be 2.67:1, outside even 4 times the tolerance);
    // both strategies come to them, so they're suggested once
    const result = balance(twoFoods({ step: 1, proteinOptions: { step: 3 }, fatOptions: { step: 4 } }));
    expect(result.suggestions.map((s) => [s.amounts, s.rounded])).toEqual([[[6, 12], true]]);
    // without the meal's step, only ingredients with their own are rounded: spread's exact
    // (4, 8) becomes (4, 9), 2.25:1, within the meal's tolerance of 0.3
    const meal = { ...twoFoods({ fatOptions: { step: 3 } }), tolerance: 0.3 };
    expect(new Meal(meal).steps).toEqual([null, 3]);
    expect(byStrategy(balance(meal)).spread.amounts).toEqual([4, 9]);
    for (const bad of [{ step: 0 }, { step: -1 }, { step: true }]) {
      expect(balance(twoFoods({ proteinOptions: bad })).status).toBe("invalid");
    }
  });

  test("rounding keeps what the exact amounts keep", () => {
    // 5 g of egg is a tenth of an egg: rounded to whole eggs, it's one egg, not none, and
    // the protein and fat move to keep 2:1
    const egg = { fat: 10, protein: 13, carbs: 0, fiber: 0, kcal: 142 };
    const data = twoFoods({ protein: 30, fat: 60.8, step: 1 });
    data.ingredients.push({ name: "Egg", per100: egg, amount: 5, step: 50 });
    const meal = new Meal(data);
    const everything = new Set([0, 1, 2]);
    expect(roundToSteps(meal, [30, 60.8, 5], everything, meal.tolerance)![2]).toBe(50);
    // none when the exact amounts have none, or when its limits allow less than one egg
    expect(roundToSteps(meal, [30, 61.3, 0], everything, meal.tolerance)![2]).toBe(0);
    data.ingredients[2].max = 30;
    expect(roundToSteps(new Meal(data), [30, 60.8, 5], everything, meal.tolerance)![2]).toBe(0);
  });

  test("ratio range", () => {
    expect(ratioRange(new Meal(twoFoods()))).toEqual([0, Infinity]);
    const [lowest, highest] = ratioRange(new Meal(twoFoods({ proteinOptions: { locked: true },
                                                             fatOptions: { min: 5, max: 30 } })))!;
    expect(lowest).toBeCloseTo(0.5, 7);
    expect(highest).toBeCloseTo(3.0, 7);
  });

  test("net and total carbs", () => {
    const food = { fat: 10, protein: 5, carbs: 10, fiber: 4 };
    const net = new Meal({ ingredients: [{ per100: food, amount: 1 }], goals: { ratio: 1 } });
    const total = new Meal({ ingredients: [{ per100: food, amount: 1 }], goals: { ratio: 1, netCarbs: false } });
    expect(net.den[0]).toBeCloseTo(0.11, 7);
    expect(total.den[0]).toBeCloseTo(0.15, 7);
    expect(net.values.kcal[0]).toBeCloseTo(1.5, 7);   // 9-4-4 estimate when kcal is missing
  });

  test("invalid meals", () => {
    const cases: [string, unknown][] = [
      ["no-ingredients", { ingredients: [], goals: { ratio: 3 } }],
      ["bad-value", twoFoods({ protein: -1 })],
    ];
    for (const [code, meal] of cases) {
      const result = balance(meal as MealInput);
      expect([result.status, result.problem?.code]).toEqual(["invalid", code]);
    }
    for (const meal of [twoFoods({ ratio: 0 }), twoFoods({ proteinOptions: { max: 5, min: 6 } }),
                        twoFoods({ proteinOptions: { aim: "more" } }), twoFoods({ proteinOptions: { aim: true } }),
                        twoFoods({ limits: { kcal: [300, 200] } }), twoFoods({ limits: { sugar: [0, 5] } as object }),
                        twoFoods({ step: 0 }), { ...twoFoods(), method: "fewest" } as unknown as MealInput]) {
      expect(balance(meal).status, JSON.stringify(meal)).toBe("invalid");
    }
  });
});

describe("in proportion", () => {
  /** Two pure proteins and pure fat, 10, 20 and 15 g (0.5:1 and 255 kcal), in proportion. */
  function recipe(goals: Partial<MealInput["goals"]> = {}, options: Record<string, Partial<IngredientInput>> = {}): MealInput {
    const foods = [["P1", PROTEIN, 10], ["P2", PROTEIN, 20], ["F", FAT, 15]] as const;
    return { ingredients: foods.map(([name, per100, amount]) => ({ name, per100, amount, ...options[name] })),
             goals: { ratio: 2, ...goals }, method: "proportional" };
  }

  function proportional(data: MealInput): Suggestion {
    const result = balance(data);
    expect(result.suggestions.map((s) => s.strategy)).toEqual(["proportional"]);
    return result.suggestions[0];
  }

  const p = 255 / 66;

  test("shifts no two foods more than the goal takes", () => {
    // 2:1 takes 4 times the fat for the protein; both proteins keep their 1 to 2, and the
    // calories stay at 255: 4 * 3p + 9 * 6p = 66p
    expectAmounts(proportional(recipe()).exact, [p, 2 * p, 6 * p]);
  });

  test("scales by the limits", () => {
    // calories of at least twice what it has, or at most half
    expectAmounts(proportional(recipe({ limits: { kcal: [510, null] } })).exact, [2 * p, 4 * p, 12 * p]);
    expectAmounts(proportional(recipe({ limits: { kcal: [null, 127.5] } })).exact, [p / 2, p, 3 * p]);
    // 40 g of one food, which takes 10 times the recipe: the default calorie range doesn't stop it
    expectAmounts(proportional(recipe({}, { P1: { min: 40 } })).exact, [40, 80, 240]);
    expectAmounts(proportional(recipe({}, { F: { max: 3 } })).exact, [0.5, 1, 3]);
  });

  test("keeps the calorie range around a locked food", () => {
    // with 10 g of P1, in proportion, the meal would be 20 and 60 g, at 660 kcal; its range ends
    // at 382.5, so P2 goes down and the fat up: 10 + p and twice that, 22 * (10 + p) = 382.5
    const total = 382.5 / 22;
    expectAmounts(proportional(recipe({}, { P1: { locked: true } })).exact, [10, total - 10, 2 * total]);
  });

  test("scaling keeps a ratio within the tolerance", () => {
    expectAmounts(proportional(recipe({ ratio: 0.52, limits: { kcal: [510, null] } })).exact, [20, 40, 30]);
  });

  test("adds a food at 0 only when it must", () => {
    const data = recipe();
    data.ingredients.push({ name: "Oil", per100: FAT, amount: 0 });
    expect(proportional(data).exact[3]).toBe(0);
    data.ingredients[2].locked = true;   // 15 g of fat, so the proteins go down
    expectAmounts(proportional({ ...data, calorieRange: false }).exact, [2.5, 5, 15, 0]);
    data.ingredients.splice(2, 1);   // the proteins and oil at 0: in proportion, with the oil they take
    const q = 120 / 66;
    expectAmounts(proportional(data).exact, [q, 2 * q, 6 * q]);
  });

  test("keeps water with most of the rest", () => {
    // it doesn't move the ratio, so any amount would do: it goes with the two proteins
    const water: IngredientInput = { name: "Water", per100: { fat: 0, protein: 0, carbs: 0 }, amount: 30 };
    const data = recipe();
    data.ingredients.push(water);
    expectAmounts(proportional(data).exact, [p, 2 * p, 6 * p, 3 * p]);
    // with one protein and the fat, with the leaner one
    data.ingredients.shift();   // 20 g of protein and 15 g of fat, 215 kcal
    const q = 215 / 22;
    expectAmounts(proportional(data).exact, [q, 2 * q, 1.5 * q]);
    // a limit on it scales everything
    water.max = 3 * q / 4;
    expectAmounts(proportional(data).exact, [q / 2, q, 3 * q / 4]);
  });

  test("rounds small amounts to tenths", () => {
    // under 10 g to 0.1 g, the rest to whole grams; an ingredient's own step stays
    expect(proportional({ ...recipe(), step: 1 }).amounts).toEqual([3.9, 7.7, 23]);   // exactly 3.86, 7.73 and 23.18
    expect(proportional({ ...recipe({}, { P1: { step: 2 } }), step: 1 }).amounts[0]).toBe(4);
  });

  test("resizes for whole pieces", () => {
    // 7.73 g of P2 is 1.55 pieces of 5 g: one piece off by itself would be a third off, so
    // the recipe is made a third larger, for 2 pieces, with the rest in proportion
    const pieces = { P2: { step: 5 } };
    expect(proportional({ ...recipe({}, pieces), step: 1 }).amounts).toEqual([5, 10, 30]);
    // the size stays with the kitchen scale's steps alone, or when an amount can't follow
    const exact = [10 / 3, 20 / 3, 20];
    const resize = (data: MealInput) => stepWeights(new Meal(data), exact)[1];
    expect(resize({ ...recipe({}, pieces), step: 1 })).not.toBeNull();
    expect(resize({ ...recipe(), step: 1 })).toBeNull();
    expect(resize({ ...recipe({}, { P1: { locked: true }, ...pieces }), step: 1 })).toBeNull();
    expect(resize(recipe({}, pieces))).toBeNull();
  });

  test("leaves a food out only when it must", () => {
    // only the mix alone is at 2:1, so the changes are spread out instead
    const data: MealInput = {
      ingredients: [{ name: "Mix", per100: { fat: 50, protein: 25, carbs: 0 }, amount: 50 }, { name: "P", per100: PROTEIN, amount: 10 }],
      goals: { ratio: 2 }, method: "proportional",
    };
    const result = balance(data);
    expect(result.suggestions.map((s) => s.strategy)).toEqual(["spread"]);
    expectAmounts(result.suggestions[0].exact, [50, 0]);
    data.goals.ratio = 3;
    expect(balance(data).problem?.code).toBe("ratio-too-high");
  });

  test("an aim comes before the method", () => {
    expect(balance(recipe({}, { P1: { aim: "most" } })).suggestions.map((s) => s.strategy)).toEqual(["most"]);
  });
});

describe("helpers that mirror Python", () => {
  test("combinations come in itertools order", () => {
    expect([...combinations([0, 1, 2, 3], 2)]).toEqual([[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]]);
    expect([...combinations([5, 6], 0)]).toEqual([[]]);
    expect([...combinations([5], 2)]).toEqual([]);
  });

  test("sums compensate for rounding like Python's", () => {
    expect(pySum([0.1, 0.2, 0.3])).toBe(0.6);   // a plain left-to-right sum gives 0.6000000000000001
    expect(pySum([1e100, 1.0, -1e100])).toBe(1.0);
    expect(pySum([])).toBe(0);
  });
});
