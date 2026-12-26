/** Tests for explain.ts: every problem in the test meals (test_vectors/meals.json) in plain words, and notes about the answer. */

import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { balancedNotes, balanceSummary, explainProblem } from "./explain";
import type { Problem } from "./ketoBalance";
import { createIngredient, type BalancedMeal, type Option } from "./meal";
import { DEFAULT_SETTINGS } from "./settings";

const cases: { name: string; meal: { goals: { ratio: number } }; expected: { problem: Problem | null } }[] = JSON.parse(
  readFileSync(new URL("../../test_vectors/meals.json", import.meta.url), "utf8"),
).cases;

describe("every problem in the shared meals is explained", () => {
  const problems = cases.filter((c) => c.expected.problem !== null);
  test.each(problems.map((c) => [c.name, c] as const))("%s", (_, c) => {
    const explanation = explainProblem(c.expected.problem!, c.meal.goals.ratio);
    expect(explanation.headline).not.toBe("This meal can't be balanced.");
    expect(`${explanation.headline} ${explanation.advice} ${explanation.details.join(" ")}`).not.toMatch(/undefined|null|NaN/);
  });
});

test("the wording names the foods and numbers", () => {
  const byName = (name: string) => {
    const found = cases.find((c) => c.name === name)!;
    return explainProblem(found.expected.problem!, found.meal.goals.ratio);
  };
  expect(byName("no fat source")).toMatchObject({
    headline: "This meal can't reach 3:1.",
    advice: expect.stringContaining("the fattiest here is Chicken at 0.12:1"),
  });
  expect(byName("too fatty").advice).toContain("the leanest here is Cream at 6.36:1");
  expect(byName("calorie cap too low")).toMatchObject({
    advice: "Loosen this limit:",
    details: ["Calories of at most 500 kcal: the closest this meal can come at 3:1 is 983 kcal."],
  });
  expect(byName("dinner to 3:1, chicken locked")).toEqual({
    headline: "Reaching 3:1 would take this meal to at least 983 kcal.",
    advice: "Balance keeps calories within 50% of what the meal has now, so at most 406 kcal here. Let more amounts "
      + "change or loosen their limits, choose a goal closer to the meal's ratio, or set your own calorie limits in Balance's options.",
    details: [],
  });
  expect(explainProblem({ code: "limits-conflict", conflicts: [
    { limit: "protein", side: "min", value: 30, closest: 12 },
    { limit: "kcal", side: "min", value: 230, closest: 120, default: true },
  ] }, 1.5).details).toEqual([
    "Protein of at least 30 g: the closest this meal can come at 1.5:1 is 12 g.",
    "Calories within 50% of what the meal has now, so at least 230 kcal (or set your own limits in Balance's options): the "
      + "closest this meal can come at 1.5:1 is 120 kcal.",
  ]);
  expect(explainProblem({ code: "ratio-too-high", target: 3, highest: 2.4, fattiest: "Butter", fattiestRatio: 80,
                          limitsInTheWay: true }).advice).toBe(
    "The highest it can reach is 2.4:1. Let more amounts change or loosen their limits, or lower your goal.");
  expect(explainProblem({ code: "something-new" }).headline).toBe("This meal can't be balanced.");
});

test("a carbs limit is called as the goals count carbs", () => {
  const problem: Problem = { code: "limits-conflict", conflicts: [{ limit: "carbs", side: "max", value: 20, closest: 26 }] };
  expect(explainProblem(problem, 2, true).details).toEqual(["Net carbs of at most 20 g: the closest this meal can come at 2:1 is 26 g."]);
  expect(explainProblem(problem, 2).details).toEqual(["Carbs of at most 20 g: the closest this meal can come at 2:1 is 26 g."]);
});

const food = (name: string, amount: number, option: Option = "free") => ({
  ...createIngredient({ name, brand: null, basis: "g", per100: { kcal: 400, fat: 40, protein: 20, carbs: 0, fiber: 0 }, amount, portions: [],
                        source: { kind: "label", key: null } }),
  option,
});

test("what Balance will do, under its button", () => {
  const goals = { ratio: 2, netCarbs: true };
  expect(balanceSummary({ ingredients: [food("Eggs", 100)], goals }, DEFAULT_SETTINGS)).toBe("Fewest changes, whole grams");
  expect(balanceSummary({ ingredients: [], goals }, { ...DEFAULT_SETTINGS, method: "spread", kitchenMeasures: true }))
    .toBe("Spread it out, kitchen measures");
  expect(balanceSummary({ ingredients: [], goals }, { ...DEFAULT_SETTINGS, method: "proportional" })).toBe("Keep proportions, whole grams");
  expect(balanceSummary({ ingredients: [food("Eggs", 100, "up"), food("Ham", 50, "most")], goals }, DEFAULT_SETTINGS))
    .toBe("Maximize Ham, whole grams");
});

test("notes about the balanced amounts", () => {
  const balanced: BalancedMeal = {
    ingredients: [food("Eggs", 100), food("Ham", 50), food("Butter", 10), food("Cheese", 30)], goals: { ratio: 2, netCarbs: true },
    amounts: [100, 60, 12, 30], strategy: "fewest", rounded: true, tolerance: 0.05, method: "fewest", kitchenMeasures: false,
  };
  expect(balancedNotes(balanced)).toEqual([]);
  expect(balancedNotes({ ...balanced, tolerance: 0.1 })).toEqual(["Rounding to whole grams moves the ratio a little, to 2:1."]);
  expect(balancedNotes({ ...balanced, rounded: false, tolerance: null, kitchenMeasures: true }))
    .toEqual([expect.stringContaining("can't be rounded to kitchen measures")]);
  expect(balancedNotes({ ...balanced, strategy: "spread", amounts: [101, 51, 11, 31] }))
    .toEqual(["Your goal takes changes to more than 3 ingredients, so they're spread out."]);
  expect(balancedNotes({ ...balanced, strategy: "spread", method: "spread", amounts: [101, 51, 11, 31] })).toEqual([]);
  // in proportion, also with whole eggs that make less of it, unless that may be the user's doing
  const proportional = { ...balanced, strategy: "proportional" as const, method: "proportional" as const, amounts: [60, 30, 6, 18] };
  expect(balancedNotes(proportional)).toEqual([]);
  expect(balancedNotes({ ...proportional, kitchenMeasures: true }))
    .toEqual(["This makes about 60% of your meal, so that its measures come out in proportion."]);
  expect(balancedNotes({ ...proportional, kitchenMeasures: true, amounts: [100, 52, 10, 30] })).toEqual([]);
  expect(balancedNotes({ ...proportional, kitchenMeasures: true, ingredients: [food("Eggs", 100, "down"), ...balanced.ingredients.slice(1)] }))
    .toEqual([]);
  expect(balancedNotes({ ...proportional, strategy: "spread" }))
    .toEqual(["Your goal can't be reached in proportion, so the changes are spread out."]);
  expect(balancedNotes({ ...balanced, strategy: null, tolerance: null }))
    .toEqual(["Already balanced: the ratio is within 0.05 of your goal."]);
  const most = { ...balanced, ingredients: [food("Eggs", 100, "most"), ...balanced.ingredients.slice(1)] };
  expect(balancedNotes({ ...most, strategy: "most" })).toEqual(["As much Eggs as your goal allows, keeping the calories within 50% of your meal's."]);
  const limited = { ...most, goals: { ...most.goals, limits: { kcal: [null, 900] as [null, number] } } };
  expect(balancedNotes({ ...limited, strategy: null })).toEqual(["Already balanced: this is as much Eggs as your goal and limits allow."]);
});
