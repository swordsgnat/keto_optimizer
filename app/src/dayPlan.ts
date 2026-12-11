/**
 * A day plan: saved meals for one day, and the day's totals. Balance works on each meal on its
 * own, not on the day: the day's fat, protein and carbs are the meals' added up, so a day of
 * meals at 2:1 is at 2:1 too. A meal counts with its balanced amounts if they're up to date, else
 * as it was typed. The plan refers to saved meals by id, which saving under the same
 * name keeps, so it always shows their latest version. A meal deleted from the saved meals is
 * left out, and is back if the delete is undone; the next change to the plan drops it for good.
 */

import { mealToCook } from "./balanced";
import { contribution, newId, type MealState, type MealStatus } from "./meal";
import type { SavedMeal } from "./savedMeals";

/** One meal of the day: a saved meal, by its id (the same meal can be in a day twice, as two snacks). */
export interface DayEntry {
  id: string;
  meal: string;
}

export interface DayPlan {
  entries: DayEntry[];
}

export const EMPTY_DAY: DayPlan = { entries: [] };

export interface Totals {
  kcal: number;
  fat: number;
  protein: number;
  carbs: number;          // net or total, as each meal's goals count them
  ratio: number | null;   // null without protein or carbs, as under the meal
}

export interface DayMeal {
  entry: DayEntry;
  saved: SavedMeal;
  totals: Totals;
  /** How the meal compares with its own goals, as shown under it when it's open. */
  status: MealStatus;
}

export interface DaySummary {
  /** The day's meals in order, leaving out any no longer saved. */
  meals: DayMeal[];
  totals: Totals;
  /** How the meals count carbs: all net, all total, or some of each; null without meals. */
  carbs: "net" | "total" | "mixed" | null;
  /** How many of the meals are on target. */
  onTarget: number;
}

function ratioOf(fat: number, rest: number): number | null {
  return rest > 0 ? fat / rest : null;
}

/**
 * A meal's totals, added up from its ingredients with carbs counted as its goals say. (Unlike
 * summarize's, they're there even when the meal's limits are the wrong way round.)
 */
export function mealTotals(meal: Pick<MealState, "ingredients" | "goals">): Totals {
  const totals = { kcal: 0, fat: 0, protein: 0, carbs: 0 };
  for (const item of meal.ingredients) {
    const share = contribution(item, meal.goals.netCarbs);
    totals.kcal += share.kcal;
    totals.fat += share.fat;
    totals.protein += share.protein;
    totals.carbs += share.carbs;
  }
  return { ...totals, ratio: ratioOf(totals.fat, totals.protein + totals.carbs) };
}

/** The day's meals, each with its totals and status, and the day's totals. */
export function summarizeDay(day: DayPlan, savedMeals: readonly SavedMeal[]): DaySummary {
  const byId = new Map(savedMeals.map((saved) => [saved.id, saved]));
  const meals = day.entries.flatMap((entry): DayMeal[] => {
    const saved = byId.get(entry.meal);
    if (saved === undefined) return [];
    const { meal, summary } = mealToCook(saved.meal);
    return [{ entry, saved, totals: mealTotals(meal), status: summary.status }];
  });
  const sum = (name: "kcal" | "fat" | "protein" | "carbs") => meals.reduce((total, meal) => total + meal.totals[name], 0);
  const totals = { kcal: sum("kcal"), fat: sum("fat"), protein: sum("protein"), carbs: sum("carbs") };
  const counting = new Set(meals.map((meal) => meal.saved.meal.goals.netCarbs));
  return {
    meals,
    totals: { ...totals, ratio: ratioOf(totals.fat, totals.protein + totals.carbs) },
    carbs: counting.size === 0 ? null : counting.size > 1 ? "mixed" : counting.has(true) ? "net" : "total",
    onTarget: meals.filter((meal) => meal.status === "on-target").length,
  };
}

/** The entries whose meals are still saved. */
function current(day: DayPlan, savedMeals: readonly SavedMeal[]): DayEntry[] {
  const ids = new Set(savedMeals.map((saved) => saved.id));
  return day.entries.filter((entry) => ids.has(entry.meal));
}

/** The day with a saved meal added at the end (and meals no longer saved dropped). */
export function addToDay(day: DayPlan, mealId: string, savedMeals: readonly SavedMeal[]): DayPlan {
  return { entries: [...current(day, savedMeals), { id: newId(), meal: mealId }] };
}

/** The day without one of its entries (and meals no longer saved dropped). */
export function removeFromDay(day: DayPlan, entryId: string, savedMeals: readonly SavedMeal[]): DayPlan {
  return { entries: current(day, savedMeals).filter((entry) => entry.id !== entryId) };
}

/** The saved meal to offer adding next: the first not in the day yet, else the first; null without saved meals. */
export function nextMeal(day: DayPlan, savedMeals: readonly SavedMeal[]): string | null {
  const inDay = new Set(day.entries.map((entry) => entry.meal));
  return (savedMeals.find((saved) => !inDay.has(saved.id)) ?? savedMeals[0])?.id ?? null;
}

// ----------------------------------------------------------------------------- keeping it on the device

const STORAGE_KEY = "keto-balance/day/v1";

type Store = Pick<Storage, "getItem" | "setItem">;

function isEntry(value: unknown): value is DayEntry {
  const entry = value as DayEntry;
  return typeof entry === "object" && entry !== null && typeof entry.id === "string" && typeof entry.meal === "string";
}

/** The day plan kept on the device; an empty one if there's none (entries that can't be read are left out). */
export function loadDay(storage: Store): DayPlan {
  try {
    const day = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null") as DayPlan | null;
    return Array.isArray(day?.entries) ? { entries: day.entries.filter(isEntry) } : EMPTY_DAY;
  } catch {
    return EMPTY_DAY;
  }
}

/** Keep the day plan on the device; false if it couldn't be stored (storage full or turned off). */
export function saveDay(storage: Store, day: DayPlan): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(day));
    return true;
  } catch {
    return false;
  }
}
