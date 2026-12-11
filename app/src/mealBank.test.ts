/**
 * Tests for mealBank.ts, the meals that come with the app: their credit and links, that their
 * food values hold together, and that Balance can bring each one to its recipe's ratio.
 */

import { beforeAll, describe, expect, test } from "vitest";
import { balance, loadSolver } from "./ketoBalance";
import { loadMeal, readMeal, saveMeal, summarize, toMealInput } from "./meal";
import { RAISING_KETO, raisingKetoMeals } from "./mealBank";
import { describeSource } from "./sources";

const MEALS = raisingKetoMeals();

beforeAll(async () => {
  await loadSolver();
});

test("the folder's title, and its credit to Laura Trueman with a link to each recipe", () => {
  expect(RAISING_KETO).toEqual({
    title: "Raising Keto Meals, by Laura Trueman", author: "Laura Trueman", site: "https://www.raisingketo.com/",
    siteName: "Raising Keto", count: 35,
  });
  expect(MEALS).toHaveLength(RAISING_KETO.count);
  expect(new Set(MEALS.map((entry) => entry.id)).size).toBe(MEALS.length);
  expect(MEALS.map((entry) => entry.name)).toEqual(MEALS.map((entry) => entry.name).sort((a, b) => a.localeCompare(b)));
  for (const { name, recipe, meal } of MEALS) {
    expect(recipe).toMatch(/^https:\/\/www\.raisingketo\.com\/[a-z0-9-]+\/$/);
    expect(meal.credit).toEqual({ recipe: name, author: "Laura Trueman", site: "Raising Keto", link: recipe });
  }
});

describe.each(MEALS)("$name", ({ meal }) => {
  test("its foods have values that hold together, and say where they're from", () => {
    for (const { name, per100, amount, source } of meal.ingredients) {
      expect(amount, name).toBeGreaterThan(0);
      const { kcal, fat, protein, carbs, fiber } = per100;
      for (const value of [kcal, fat, protein, carbs, fiber ?? 0]) expect(value, name).toBeGreaterThanOrEqual(0);
      expect(fat + protein + carbs, name).toBeLessThan(103);   // per 100 g, with what rounding on a label can add
      expect(fiber ?? 0, name).toBeLessThanOrEqual(carbs);
      expect(describeSource(source).link, name).toMatch(/^https:\/\//);
    }
  });

  test("Balance reaches its recipe's ratio from the recipe's amounts", () => {
    const { ratio } = summarize(meal);
    expect(Math.abs(ratio! - meal.goals.ratio)).toBeLessThan(1);
    const result = balance(toMealInput(meal));
    expect(["ok", "balanced"]).toContain(result.status);
    for (const suggestion of result.suggestions) expect(suggestion.tolerance).toBe(0.05);
  });
});

test("each time they're made they have ingredients of their own", () => {
  const ids = [...MEALS, ...raisingKetoMeals()].flatMap((entry) => entry.meal.ingredients.map((item) => item.id));
  expect(new Set(ids).size).toBe(ids.length);
});

test("an opened one is kept on the device with its credit", () => {
  const [{ meal }] = MEALS;
  const kept = new Map<string, string>();
  const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
  saveMeal(storage, meal);
  expect(loadMeal(storage)).toEqual(meal);
  expect(readMeal({ ...meal, credit: { ...meal.credit, link: "javascript:alert(1)" } })?.credit).toBeUndefined();
  expect(readMeal({ ...meal, credit: "Laura Trueman" })?.credit).toBeUndefined();
});
