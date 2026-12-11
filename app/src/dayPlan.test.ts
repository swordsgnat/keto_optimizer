/** Tests for dayPlan.ts: meals in a day, the day's totals, and saved meals deleted since. */

import { expect, test } from "vitest";
import { addToDay, EMPTY_DAY, loadDay, mealTotals, nextMeal, removeFromDay, saveDay, summarizeDay, type DayPlan } from "./dayPlan";
import type { Per100 } from "./foodData";
import { createIngredient, type Goals, type MealState } from "./meal";
import type { SavedMeal } from "./savedMeals";

function storage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), items };
}

const OIL: Per100 = { kcal: 900, fat: 100, protein: 0, carbs: 0, fiber: null };
const CHICKEN: Per100 = { kcal: 80, fat: 0, protein: 20, carbs: 0, fiber: null };
const GREENS: Per100 = { kcal: 30, fat: 0, protein: 2, carbs: 6, fiber: 4 };

function meal(foods: [Per100, number][], goals: Goals = { ratio: 2, netCarbs: true }): MealState {
  return {
    ingredients: foods.map(([per100, amount], i) => createIngredient({
      name: `Food ${i}`, brand: null, basis: "g", per100, amount, portions: [], source: { kind: "label", key: null },
    })),
    goals,
  };
}

function saved(id: string, name: string, state: MealState): SavedMeal {
  return { id, name, saved: "2026-12-04T08:00:00.000Z", meal: { ...state, name } };
}

const BREAKFAST = saved("b", "Breakfast", meal([[OIL, 40], [CHICKEN, 100]]));            // 40 g fat : 20 g protein
const LUNCH = saved("l", "Lunch", meal([[OIL, 60], [CHICKEN, 150]]));                     // 60 : 30
const DINNER = saved("d", "Dinner", meal([[OIL, 30], [CHICKEN, 50], [GREENS, 100]],       // 30 : (10 + 6 total carbs)
                                         { ratio: 3, netCarbs: false }));
const day = (...meals: string[]): DayPlan => ({ entries: meals.map((id, i) => ({ id: `e${i}`, meal: id })) });

test("meals at 2:1 make a day at 2:1, and each meal keeps its own status", () => {
  const summary = summarizeDay(day("b", "l"), [LUNCH, BREAKFAST]);
  expect(summary.meals.map((m) => [m.saved.name, m.totals.ratio, m.status])).toEqual([["Breakfast", 2, "on-target"], ["Lunch", 2, "on-target"]]);
  expect(summary.totals).toEqual({ kcal: 440 + 660, fat: 100, protein: 50, carbs: 0, ratio: 2 });
  expect(summary).toMatchObject({ carbs: "net", onTarget: 2 });
});

test("carbs are counted as each meal's goals say", () => {
  const net = saved("n", "Greens, net", meal([[GREENS, 100]]));
  expect(mealTotals(net.meal)).toMatchObject({ carbs: 2, protein: 2 });
  expect(mealTotals(DINNER.meal)).toMatchObject({ fat: 30, protein: 12, carbs: 6, ratio: 30 / 18 });
  const summary = summarizeDay(day("n", "d"), [net, DINNER]);
  expect(summary.totals).toMatchObject({ carbs: 8, protein: 14 });
  expect(summary.carbs).toBe("mixed");
  expect(summarizeDay(day("d"), [DINNER])).toMatchObject({ carbs: "total", onTarget: 0 });
  expect(summarizeDay(day("d"), [DINNER]).meals[0].status).toBe("below");   // 1.67:1 against its goal of 3:1
});

test("a meal can be in a day twice, and an empty day has no ratio", () => {
  const summary = summarizeDay(day("b", "b"), [BREAKFAST]);
  expect(summary.meals.map((m) => m.entry.id)).toEqual(["e0", "e1"]);
  expect(summary.totals).toMatchObject({ fat: 80, protein: 40, ratio: 2 });
  expect(summarizeDay(EMPTY_DAY, [BREAKFAST])).toEqual({
    meals: [], totals: { kcal: 0, fat: 0, protein: 0, carbs: 0, ratio: null }, carbs: null, onTarget: 0,
  });
});

test("meals no longer saved are left out, until the plan is changed", () => {
  const plan = day("b", "gone", "l");
  expect(summarizeDay(plan, [BREAKFAST, LUNCH]).meals.map((m) => m.saved.name)).toEqual(["Breakfast", "Lunch"]);
  const added = addToDay(plan, "d", [BREAKFAST, LUNCH, DINNER]);
  expect(added.entries.map((entry) => entry.meal)).toEqual(["b", "l", "d"]);
  expect(new Set(added.entries.map((entry) => entry.id)).size).toBe(3);
  expect(removeFromDay(plan, "e0", [BREAKFAST, LUNCH]).entries).toEqual([{ id: "e2", meal: "l" }]);
});

test("a meal counts with its balanced amounts, until it's changed", () => {
  const typed = meal([[OIL, 10], [CHICKEN, 100]]);   // 10 g fat : 20 g protein
  const balanced = { ...typed, amounts: [40, 100], strategy: "fewest" as const, rounded: true, tolerance: 0.05,
                     method: "fewest" as const, kitchenMeasures: false };
  const [cooked] = summarizeDay(day("s"), [saved("s", "Supper", { ...typed, balanced })]).meals;
  expect(cooked).toMatchObject({ status: "on-target", totals: { fat: 40, protein: 20, ratio: 2 } });
  const changed = { ...typed, goals: { ratio: 3, netCarbs: true }, balanced };
  const [uncooked] = summarizeDay(day("s"), [saved("s", "Supper", changed)]).meals;
  expect(uncooked).toMatchObject({ status: "below", totals: { fat: 10, protein: 20, ratio: 0.5 } });
});

test("totals are there even when a meal's limits are the wrong way round", () => {
  const reversed = saved("r", "Reversed", { ...BREAKFAST.meal, goals: { ratio: 2, netCarbs: true, limits: { kcal: [900, 100] } } });
  const [only] = summarizeDay(day("r"), [reversed]).meals;
  expect(only.status).toBe("check-limits");
  expect(only.totals).toMatchObject({ fat: 40, protein: 20, ratio: 2 });
});

test("the meal offered next is the first not in the day yet", () => {
  expect(nextMeal(EMPTY_DAY, [])).toBeNull();
  expect(nextMeal(EMPTY_DAY, [LUNCH, BREAKFAST])).toBe("l");
  expect(nextMeal(day("l"), [LUNCH, BREAKFAST])).toBe("b");
  expect(nextMeal(day("l", "b"), [LUNCH, BREAKFAST])).toBe("l");
});

test("the day plan is kept on the device", () => {
  const store = storage();
  expect(loadDay(store)).toEqual(EMPTY_DAY);
  expect(saveDay(store, day("b", "l"))).toBe(true);
  expect(loadDay(store)).toEqual(day("b", "l"));
  store.items.set("keto-balance/day/v1", JSON.stringify({ entries: [{ id: "e0", meal: "b" }, { id: 1 }, "x"] }));
  expect(loadDay(store)).toEqual(day("b"));
  for (const damaged of ["{", "[]", "null", JSON.stringify({ entries: "b" })]) {
    store.items.set("keto-balance/day/v1", damaged);
    expect(loadDay(store)).toEqual(EMPTY_DAY);
  }
  const full = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } };
  expect(saveDay(full, day("b"))).toBe(false);
});
