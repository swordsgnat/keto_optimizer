/** Tests for savedMeals.ts: saving meals by name, deleting and restoring them, and damaged or full storage. */

import { expect, test } from "vitest";
import { createIngredient, EMPTY_MEAL, type BalancedMeal, type MealState } from "./meal";
import { deleteSavedMeal, loadSavedMeals, restoreSavedMeal, saveMealAs } from "./savedMeals";

function storage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), items };
}

const BREAKFAST: MealState = {
  ingredients: [createIngredient({ name: "Egg", brand: null, basis: "g", amount: 100, portions: [],
                                   per100: { kcal: 143, fat: 9.5, protein: 12.6, carbs: 0.7, fiber: 0 },
                                   source: { kind: "generic", id: 171287, dataset: "sr" } })],
  goals: { ratio: 2, netCarbs: true },
};

test("save, list newest first, replace by name, delete and restore", () => {
  const store = storage();
  expect(loadSavedMeals(store)).toEqual([]);
  const first = saveMealAs(store, " Breakfast ", BREAKFAST, new Date("2026-12-03T08:00:00Z"))!;
  expect(first).toMatchObject({ name: "Breakfast", saved: "2026-12-03T08:00:00.000Z", meal: { ...BREAKFAST, name: "Breakfast" } });
  saveMealAs(store, "Lunch", EMPTY_MEAL, new Date("2026-12-03T12:00:00Z"));
  expect(loadSavedMeals(store).map((saved) => saved.name)).toEqual(["Lunch", "Breakfast"]);

  const again = saveMealAs(store, "breakfast", { ...BREAKFAST, goals: { ratio: 3, netCarbs: true } }, new Date("2026-12-03T13:00:00Z"))!;
  expect(again.id).toBe(first.id);   // the same name replaces the meal
  expect(loadSavedMeals(store).map((saved) => [saved.name, saved.meal.goals.ratio])).toEqual([["breakfast", 3], ["Lunch", 2]]);

  deleteSavedMeal(store, first.id);
  expect(loadSavedMeals(store).map((saved) => saved.name)).toEqual(["Lunch"]);
  restoreSavedMeal(store, again);
  expect(loadSavedMeals(store).map((saved) => saved.name)).toEqual(["breakfast", "Lunch"]);
});

test("a meal is saved with its balanced amounts", () => {
  const store = storage();
  const balanced: BalancedMeal = { ...BREAKFAST, amounts: [150], strategy: "fewest", rounded: true, tolerance: 0.05,
                                   method: "fewest", kitchenMeasures: false };
  saveMealAs(store, "Breakfast", { ...BREAKFAST, balanced });
  expect(loadSavedMeals(store)[0].meal).toEqual({ ...BREAKFAST, name: "Breakfast", balanced });
});

test("damaged entries are left out, and a full storage is reported", () => {
  const store = storage();
  store.items.set("keto-balance/saved-meals/v1", JSON.stringify([{ id: "x", name: "Broken" }, "nonsense"]));
  expect(loadSavedMeals(store)).toEqual([]);
  store.items.set("keto-balance/saved-meals/v1", "{");
  expect(loadSavedMeals(store)).toEqual([]);
  const full = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } };
  expect(saveMealAs(full, "Dinner", BREAKFAST)).toBeNull();
});
