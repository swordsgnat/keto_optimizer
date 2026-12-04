/** Tests for meal.ts: changes to the meal, its totals and status, Balance's input, and keeping it on the device. */

import { describe, expect, test } from "vitest";
import {
  contribution, createIngredient, EMPTY_MEAL, foodRatio, loadMeal, mealReducer, saveMeal, suggestionAmounts, summarize,
  toMealInput, type Ingredient, type MealState,
} from "./meal";

function food(name: string, per100: Ingredient["per100"], amount: number): Ingredient {
  return createIngredient({ name, brand: null, basis: "g", per100, amount, portions: [], source: { kind: "label", key: null } });
}

const BUTTER = food("Butter", { kcal: 717, fat: 81.1, protein: 0.85, carbs: 0.06, fiber: 0 }, 10);
const CHICKEN = food("Chicken", { kcal: 165, fat: 3.57, protein: 31, carbs: 0, fiber: 0 }, 100);
const SPINACH = food("Spinach", { kcal: 23, fat: 0.39, protein: 2.86, carbs: 3.63, fiber: 2.2 }, 50);
const OIL = food("Oil", { kcal: 884, fat: 100, protein: 0, carbs: 0, fiber: null }, 10);

const meal = (...ingredients: Ingredient[]): MealState => ({ ingredients, goals: { ratio: 2, netCarbs: true } });

describe("mealReducer", () => {
  test("add, update, apply, remove, goals and load", () => {
    let state = mealReducer(EMPTY_MEAL, { type: "add", ingredient: BUTTER });
    state = mealReducer(state, { type: "add", ingredient: CHICKEN });
    expect(state.ingredients.map((item) => item.name)).toEqual(["Butter", "Chicken"]);
    state = mealReducer(state, { type: "update", id: BUTTER.id, changes: { locked: true, like: 1 } });
    expect(state.ingredients[0]).toMatchObject({ locked: true, like: 1, amount: 10 });
    state = mealReducer(state, { type: "apply", amounts: [[CHICKEN.id, 80], ["gone", 5]] });
    expect(state.ingredients.map((item) => item.amount)).toEqual([10, 80]);
    state = mealReducer(state, { type: "goals", goals: { netCarbs: false } });
    expect(state.goals).toEqual({ ratio: 2, netCarbs: false });
    state = mealReducer(state, { type: "name", name: "Lunch" });
    expect(state.name).toBe("Lunch");
    state = mealReducer(state, { type: "remove", id: BUTTER.id });
    expect(state.ingredients.map((item) => item.name)).toEqual(["Chicken"]);
    expect(mealReducer(state, { type: "load", meal: EMPTY_MEAL })).toBe(EMPTY_MEAL);
    expect(EMPTY_MEAL.ingredients).toEqual([]);   // never changed in place
  });

  test("values: new values and where they came from, the rest kept", () => {
    const state = mealReducer(meal(BUTTER, CHICKEN), {
      type: "values", id: CHICKEN.id, per100: { ...CHICKEN.per100, carbs: 0.2 },
      source: { kind: "generic", id: 7, dataset: "sr" },
    });
    expect(state.ingredients[1]).toMatchObject({ name: "Chicken", amount: 100, per100: { carbs: 0.2, fat: 3.57 },
                                                 source: { kind: "generic", id: 7 } });
    expect(state.ingredients[0]).toBe(BUTTER);
  });

  test("new ingredients get their own ids", () => {
    expect(new Set([BUTTER.id, CHICKEN.id, SPINACH.id, OIL.id]).size).toBe(4);
  });
});

test("with kitchen measures, each ingredient that has them gets its own step", () => {
  const eggs = createIngredient({ name: "Eggs", brand: null, basis: "g", per100: { kcal: 143, fat: 9.51, protein: 12.6, carbs: 0.72, fiber: 0 },
                                  amount: 100, portions: [["1 large", 50]], source: { kind: "label", key: null } });
  const cream = createIngredient({ name: "Cream", brand: null, basis: "ml", per100: { kcal: 333, fat: 33.3, protein: 3.3, carbs: 3.3, fiber: 0 },
                                   amount: 15, portions: [], source: { kind: "label", key: null } });
  const steps = (settings?: { kitchenMeasures: boolean }) =>
    toMealInput(meal(eggs, cream, CHICKEN), settings).ingredients.map((item) => item.step);
  expect(steps({ kitchenMeasures: true })).toEqual([50, expect.closeTo(7.3934, 4), undefined]);
  // Without the setting, the input is as it always was (the meal's 1 g step, and no "step" for each).
  expect(steps({ kitchenMeasures: false })).toEqual([undefined, undefined, undefined]);
  expect(steps()).toEqual([undefined, undefined, undefined]);
  expect(Object.keys(toMealInput(meal(eggs)).ingredients[0])).not.toContain("step");
});

test("Balance's input, and a suggestion's amounts by id", () => {
  const input = toMealInput(meal(BUTTER, SPINACH));
  expect(input).toEqual({
    ingredients: [
      { name: "Butter", per100: { fat: 81.1, protein: 0.85, carbs: 0.06, fiber: 0, kcal: 717 }, amount: 10, min: null, max: null,
        locked: false, like: 0 },
      { name: "Spinach", per100: { fat: 0.39, protein: 2.86, carbs: 3.63, fiber: 2.2, kcal: 23 }, amount: 50, min: null,
        max: null, locked: false, like: 0 },
    ],
    goals: { ratio: 2, netCarbs: true },
    step: 1,
  });
  // Meal limits go to Balance only when set, in Balance's order.
  const limited = { ...meal(BUTTER), goals: { ratio: 2, netCarbs: true, limits: { protein: [20, null], kcal: [null, 800],
                                                                                   fat: [null, null] } } } as MealState;
  expect(toMealInput(limited).goals).toEqual({ ratio: 2, netCarbs: true, limits: { kcal: [null, 800], protein: [20, null] } });
  expect(toMealInput({ ...limited, goals: { ratio: 2, netCarbs: true, limits: {} } }).goals).toEqual({ ratio: 2, netCarbs: true });
  const suggestion = { strategy: "fewest" as const, amounts: [12, 40], exact: [12, 40], changed: [0, 1], rounded: true,
                       tolerance: 0.05, ratio: 2, totals: { kcal: 0, fat: 0, protein: 0, carbs: 0 } };
  expect(suggestionAmounts([BUTTER.id, SPINACH.id], suggestion)).toEqual([[BUTTER.id, 12], [SPINACH.id, 40]]);
});

describe("summarize", () => {
  test("empty and without a ratio", () => {
    expect(summarize(EMPTY_MEAL).status).toBe("empty");
    expect(summarize(meal(OIL))).toMatchObject({ status: "no-ratio", ratio: null, fat: 10 });
  });

  test("below, above, on target and outside limits", () => {
    expect(summarize(meal(BUTTER, CHICKEN)).status).toBe("below");
    expect(summarize(meal({ ...BUTTER, amount: 100 }, CHICKEN)).status).toBe("above");
    const balanced = meal({ ...BUTTER, amount: 74 }, { ...CHICKEN, amount: 100 });   // 2.0075:1
    const ratio = summarize(balanced).ratio!;
    expect(Math.abs(ratio - 2)).toBeLessThan(0.05);
    expect(summarize(balanced).status).toBe("on-target");
    expect(summarize(meal({ ...BUTTER, amount: 74, max: 50 }, { ...CHICKEN, amount: 100 })).status).toBe("outside-limits");
    expect(summarize(meal({ ...BUTTER, amount: 74, max: 50, locked: true }, { ...CHICKEN, amount: 100 })).status).toBe("on-target");
  });

  test("limits for the whole meal", () => {
    const balanced = meal({ ...BUTTER, amount: 74 }, { ...CHICKEN, amount: 100 });   // 2.0075:1, about 696 kcal
    const withLimits = (limits: MealState["goals"]["limits"]) => ({ ...balanced, goals: { ...balanced.goals, limits } });
    expect(summarize(withLimits({ kcal: [null, 800] })).status).toBe("on-target");
    expect(summarize(withLimits({ kcal: [null, 600] })).status).toBe("outside-limits");
    expect(summarize(withLimits({ protein: [40, null] })).status).toBe("outside-limits");
  });

  test("an \"at least\" above its \"at most\" asks to check the limits", () => {
    const balanced = meal({ ...BUTTER, amount: 74 }, { ...CHICKEN, amount: 100 });
    expect(summarize({ ...balanced, goals: { ...balanced.goals, limits: { kcal: [900, 600] } } }).status).toBe("check-limits");
    expect(summarize(meal({ ...BUTTER, min: 20, max: 10 }, CHICKEN)).status).toBe("check-limits");
  });

  test("net or total carbs", () => {
    const withFiber = meal(SPINACH);
    expect(summarize(withFiber).carbs).toBeCloseTo(0.715, 9);
    expect(summarize({ ...withFiber, goals: { ratio: 2, netCarbs: false } }).carbs).toBeCloseTo(1.815, 9);
    expect(contribution(SPINACH, true)).toEqual({ kcal: 11.5, fat: 0.195, protein: 1.43, carbs: expect.closeTo(0.715, 9) });
  });
});

test("a food's own ratio", () => {
  expect(foodRatio(CHICKEN.per100, true)).toBeCloseTo(0.11516, 5);
  expect(foodRatio(OIL.per100, true)).toBe(Infinity);
  expect(foodRatio({ kcal: 0, fat: 0, protein: 0, carbs: 0, fiber: null }, true)).toBeNull();
});

describe("keeping the meal on the device", () => {
  const storage = () => {
    const items = new Map<string, string>();
    return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), items };
  };

  test("round trip", () => {
    const store = storage();
    const kept = meal(BUTTER, SPINACH);
    saveMeal(store, kept);
    expect(loadMeal(store)).toEqual(kept);
  });

  test("meal limits are kept, and must have the right shape", () => {
    const store = storage();
    const kept = { ...meal(BUTTER), goals: { ratio: 2, netCarbs: true, limits: { kcal: [null, 800] } } } as MealState;
    saveMeal(store, kept);
    expect(loadMeal(store)).toEqual(kept);
    for (const limits of [{ sugar: [null, 10] }, { kcal: [800] }, { kcal: ["800", null] }, [1, 2]]) {
      store.items.set("keto-balance/meal/v1", JSON.stringify({ ingredients: [], goals: { ratio: 2, netCarbs: true, limits } }));
      expect(loadMeal(store)).toBeNull();
    }
  });

  test("nothing kept, damaged or from an older shape reads as null", () => {
    const store = storage();
    expect(loadMeal(store)).toBeNull();
    store.items.set("keto-balance/meal/v1", "{not json");
    expect(loadMeal(store)).toBeNull();
    store.items.set("keto-balance/meal/v1", JSON.stringify({ ingredients: [{ name: "Butter" }], goals: { ratio: 2, netCarbs: true } }));
    expect(loadMeal(store)).toBeNull();
    store.items.set("keto-balance/meal/v1", JSON.stringify({ ingredients: [], goals: { ratio: 0, netCarbs: true } }));
    expect(loadMeal(store)).toBeNull();
  });

  test("a full or blocked storage doesn't break the app", () => {
    expect(() => saveMeal({ getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } }, EMPTY_MEAL)).not.toThrow();
  });
});
