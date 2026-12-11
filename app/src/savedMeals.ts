/**
 * Saved meals, kept on the device: the current meal can be saved by name, with its balanced
 * amounts if it has them, and opened again later. Saving under a name already used replaces
 * that meal.
 */

import { newId, readMeal, type MealState } from "./meal";

export interface SavedMeal {
  id: string;
  name: string;
  saved: string;   // when, as an ISO date and time
  meal: MealState;
}

const STORAGE_KEY = "keto-balance/saved-meals/v1";

type Store = Pick<Storage, "getItem" | "setItem">;

/** A saved meal as an array of one, or an empty one if it can't be read. */
function readSavedMeal(value: unknown): SavedMeal[] {
  const saved = value as SavedMeal;
  if (typeof saved !== "object" || saved === null || typeof saved.id !== "string" || typeof saved.name !== "string"
      || typeof saved.saved !== "string") return [];
  const meal = readMeal(saved.meal);
  return meal === null ? [] : [{ ...saved, meal }];
}

/** The saved meals, most recently saved first; any that can't be read are left out. */
export function loadSavedMeals(storage: Store): SavedMeal[] {
  try {
    const meals: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(meals) ? meals.flatMap(readSavedMeal).sort((a, b) => b.saved.localeCompare(a.saved)) : [];
  } catch {
    return [];
  }
}

function store(storage: Store, meals: SavedMeal[]): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(meals));
    return true;
  } catch {
    return false;   // storage full or turned off
  }
}

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** Save a meal by name, replacing one with the same name. Null if it couldn't be stored. */
export function saveMealAs(storage: Store, name: string, meal: MealState, now = new Date()): SavedMeal | null {
  const meals = loadSavedMeals(storage);
  const existing = meals.find((saved) => sameName(saved.name, name));
  const saved: SavedMeal = {
    id: existing?.id ?? newId(),
    name: name.trim(),
    saved: now.toISOString(),
    meal: { ...meal, name: name.trim() },
  };
  return store(storage, [saved, ...meals.filter((other) => other.id !== saved.id)]) ? saved : null;
}

/** Put a saved meal back as it was (to undo deleting it). */
export function restoreSavedMeal(storage: Store, saved: SavedMeal): void {
  store(storage, [saved, ...loadSavedMeals(storage).filter((other) => other.id !== saved.id)]);
}

export function deleteSavedMeal(storage: Store, id: string): void {
  store(storage, loadSavedMeals(storage).filter((saved) => saved.id !== id));
}
