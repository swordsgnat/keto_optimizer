/** Tests for balanced.ts: taking Balance's answer, when it's out of date, and its totals and status. */

import { describe, expect, test } from "vitest";
import { balanceKey, balancedFrom, balancedMeal, isCurrent, mealToCook, summarizeBalanced } from "./balanced";
import type { BalanceResult, Strategy, Suggestion } from "./ketoBalance";
import { createIngredient, mealReducer, type Ingredient, type MealState } from "./meal";
import { DEFAULT_SETTINGS, type Settings } from "./settings";

const food = (name: string, amount: number, fat: number, protein: number, portions: [string, number][] = []): Ingredient =>
  createIngredient({ name, brand: null, basis: "g", per100: { kcal: 9 * fat + 4 * protein, fat, protein, carbs: 0, fiber: 0 }, amount,
                     portions, source: { kind: "label", key: null } });
const OIL = food("Oil", 10, 100, 0);
const CHICKEN = food("Chicken", 100, 0, 20);
const EGGS = food("Eggs", 100, 10, 12, [["1 large", 50]]);
const MEAL: MealState = { ingredients: [OIL, CHICKEN, EGGS], goals: { ratio: 2, netCarbs: true } };

const suggestion = (strategy: Strategy, amounts: number[]): Suggestion => ({
  strategy, amounts, exact: amounts, changed: [0], rounded: true, tolerance: 0.05, ratio: 2, totals: { kcal: 1, fat: 1, protein: 1, carbs: 0 },
});
const ok = (...suggestions: Suggestion[]): BalanceResult => ({ status: "ok", suggestions, problem: null });
const settings = (changes: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, ...changes });

describe("Balance's answer", () => {
  const fewest = suggestion("fewest", [54, 100, 100]);
  const spread = suggestion("spread", [50, 90, 95]);

  test("the method chosen is taken, or the only one there is", () => {
    expect(balancedFrom(MEAL, settings({}), ok(fewest, spread))).toEqual({
      ingredients: MEAL.ingredients, goals: MEAL.goals, amounts: [54, 100, 100], strategy: "fewest", rounded: true, tolerance: 0.05,
      method: "fewest", kitchenMeasures: false,
    });
    expect(balancedFrom(MEAL, settings({ method: "spread" }), ok(fewest, spread))).toMatchObject({ strategy: "spread", amounts: [50, 90, 95] });
    expect(balancedFrom(MEAL, settings({}), ok(spread))).toMatchObject({ strategy: "spread", method: "fewest" });
    expect(balancedFrom(MEAL, settings({ method: "spread" }), ok(fewest))).toMatchObject({ strategy: "fewest", method: "spread" });
  });

  test("a meal balanced already keeps its amounts, and one that can't be has no answer", () => {
    expect(balancedFrom(MEAL, settings({}), { status: "balanced", suggestions: [], problem: null }))
      .toMatchObject({ amounts: [10, 100, 100], strategy: null });
    expect(balancedFrom(MEAL, settings({}), { status: "unreachable", suggestions: [], problem: { code: "ratio-too-high" } })).toBeNull();
  });
});

describe("whether it's out of date", () => {
  const balanced = balancedFrom(MEAL, settings({}), ok(suggestion("fewest", [54, 100, 100])))!;
  const change = (meal: MealState, changes: Partial<Ingredient>) =>
    mealReducer(meal, { type: "update", id: CHICKEN.id, changes });

  test("after any change that counts for Balance, until it's changed back", () => {
    expect(isCurrent(balanced, MEAL, settings({}))).toBe(true);
    const more = change(MEAL, { amount: 120 });
    expect(isCurrent(balanced, more, settings({}))).toBe(false);
    expect(isCurrent(balanced, change(more, { amount: 100 }), settings({}))).toBe(true);
    expect(isCurrent(balanced, change(MEAL, { option: "up" }), settings({}))).toBe(false);
    expect(isCurrent(balanced, { ...MEAL, goals: { ratio: 3, netCarbs: true } }, settings({}))).toBe(false);
    expect(isCurrent(balanced, mealReducer(MEAL, { type: "remove", id: OIL.id }), settings({}))).toBe(false);
    expect(isCurrent(balanced, mealReducer(MEAL, { type: "name", name: "Lunch" }), settings({}))).toBe(true);
  });

  test("after a change to the settings, which a saved meal doesn't count", () => {
    expect(isCurrent(balanced, MEAL, settings({ method: "spread" }))).toBe(false);
    expect(isCurrent(balanced, MEAL, settings({ method: "proportional" }))).toBe(false);
    expect(isCurrent(balanced, MEAL, settings({ kitchenMeasures: true }))).toBe(false);
    expect(isCurrent(balanced, MEAL, settings({ theme: "light" }))).toBe(true);
    expect(isCurrent(balanced, MEAL)).toBe(true);
  });

  test("the method doesn't count when an ingredient is the most or the least", () => {
    const most = change(MEAL, { option: "most" });
    for (const method of ["spread", "proportional"] as const) {
      expect(balanceKey(most, settings({}))).toBe(balanceKey(most, settings({ method })));
    }
  });
});

test("the balanced amounts' totals and status", () => {
  const balanced = (amounts: number[]) => ({ ...balancedFrom(MEAL, settings({}), ok(suggestion("fewest", amounts)))! });
  expect(balancedMeal(balanced([54, 100, 100])).ingredients.map((item) => [item.name, item.amount]))
    .toEqual([["Oil", 54], ["Chicken", 100], ["Eggs", 100]]);
  expect(summarizeBalanced(balanced([54, 100, 100]))).toMatchObject({ status: "on-target", fat: 64, protein: 32, ratio: 2 });
  expect(summarizeBalanced(balanced([60, 100, 100]))).toMatchObject({ status: "close", ratio: 70 / 32 });
});

test("a meal is cooked with its balanced amounts while they're up to date", () => {
  const balanced = balancedFrom(MEAL, settings({ kitchenMeasures: true }), ok(suggestion("fewest", [54, 100, 100])))!;
  expect(mealToCook(MEAL)).toMatchObject({ meal: MEAL, summary: { status: "below" } });
  expect(mealToCook({ ...MEAL, balanced }).summary).toMatchObject({ status: "on-target", fat: 64 });
  const changed = mealReducer({ ...MEAL, balanced }, { type: "update", id: OIL.id, changes: { amount: 20 } });
  expect(mealToCook(changed).summary).toMatchObject({ status: "below", fat: 30 });
});
