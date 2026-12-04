/**
 * The meal being built: its ingredients (with where their values came from), its goals, and
 * every change the screen can make, as a reducer so that the logic doesn't depend on the UI
 * library. Also turns the meal into Balance's input, and keeps it on the device.
 */

import { LIMITS, Meal, MealError, type LimitName, type MealInput, type Suggestion } from "./ketoBalance";
import type { Per100 } from "./foodData";
import { householdStep } from "./household";
import { netCarbs, type Basis } from "./nutrition";
import { DEFAULT_SETTINGS, type Settings } from "./settings";

/**
 * Amounts are rounded to this kitchen-scale step: grams, or ml for foods measured by volume.
 * With kitchen measures (settings.ts), each ingredient that has them gets its own step instead.
 */
export const STEP = 1;

export type Like = -1 | 0 | 1;

/** Where an ingredient's values came from, to show it and to check it later. */
export type Source =
  | {
      kind: "usda"; key: string; fdcId: number; updatedYear: number | null;
      /** Zeros on the label were filled in from USDA lab values: by the data build, or from `lab`. */
      precise: boolean;
      /** The lab-measured food the user matched the product with (see preciseMatch.ts). */
      lab?: { id: number; name: string };
    }
  | { kind: "off"; key: string; url: string; lastEdited: string | null }
  | { kind: "generic"; id: number; dataset: "sr" | "foundation" | "fndds" }
  | { kind: "label"; key: string | null };

export interface Ingredient {
  id: string;
  name: string;
  brand: string | null;
  /** The unit of `amount`, and what `per100` is per 100 of. */
  basis: Basis;
  per100: Per100;
  amount: number;
  /** Balance keeps this amount as it is. */
  locked: boolean;
  /** Liked (1) or disliked (-1): "favor what I like" adds or cuts it more readily. */
  like: Like;
  min: number | null;
  max: number | null;
  /** Household measures with their amounts, such as ["1 Tbsp", 15]. */
  portions: [label: string, amount: number][];
  source: Source;
}

export interface Goals {
  /** Target ketogenic ratio, fat : (protein + carbs) by weight. */
  ratio: number;
  /** Count net carbs (total minus fiber); false counts total carbs. */
  netCarbs: boolean;
  /** Optional limits for the whole meal, which Balance meets as well. */
  limits?: MealLimits;
}

/** [at least, at most] for the whole meal (null: no limit); carbs are counted as the goals say. */
export type MealLimits = Partial<Record<LimitName, [min: number | null, max: number | null]>>;

/** The limits that are set (at least one side), in Balance's order. */
export function limitsSet(limits: MealLimits | undefined): [LimitName, [number | null, number | null]][] {
  return LIMITS.flatMap((name) => {
    const bounds = limits?.[name];
    return bounds !== undefined && (bounds[0] !== null || bounds[1] !== null) ? [[name, bounds]] : [];
  });
}

export interface MealState {
  ingredients: Ingredient[];
  goals: Goals;
  /** The saved meal this one was opened from (saving it again updates that one). */
  name?: string;
}

/** The goal a new meal starts with; general keto, which the user can change in Goals. */
export const DEFAULT_GOALS: Goals = { ratio: 2, netCarbs: true };
export const EMPTY_MEAL: MealState = { ingredients: [], goals: DEFAULT_GOALS };

export type IngredientChanges = Partial<Pick<Ingredient, "name" | "amount" | "locked" | "like" | "min" | "max">>;

export type MealAction =
  | { type: "add"; ingredient: Ingredient }
  | { type: "remove"; id: string }
  | { type: "update"; id: string; changes: IngredientChanges }
  | { type: "values"; id: string; per100: Per100; source: Source }
  | { type: "apply"; amounts: readonly (readonly [id: string, amount: number])[] }
  | { type: "goals"; goals: Partial<Goals> }
  | { type: "name"; name: string }
  | { type: "load"; meal: MealState };

let made = 0;

/** An id unique on this device (crypto.randomUUID needs https, which a phone on the local network may not have). */
export function newId(): string {
  made += 1;
  return `${Date.now().toString(36)}-${made.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A new ingredient: nothing kept, no preference, no limits. */
export function createIngredient(fields: Omit<Ingredient, "id" | "locked" | "like" | "min" | "max">): Ingredient {
  return { ...fields, id: newId(), locked: false, like: 0, min: null, max: null };
}

export function mealReducer(meal: MealState, action: MealAction): MealState {
  switch (action.type) {
    case "add":
      return { ...meal, ingredients: [...meal.ingredients, action.ingredient] };
    case "remove":
      return { ...meal, ingredients: meal.ingredients.filter((item) => item.id !== action.id) };
    case "update":
      return {
        ...meal,
        ingredients: meal.ingredients.map((item) => (item.id === action.id ? { ...item, ...action.changes } : item)),
      };
    case "values":
      return {
        ...meal,
        ingredients: meal.ingredients.map((item) =>
          item.id === action.id ? { ...item, per100: action.per100, source: action.source } : item),
      };
    case "apply": {
      const amounts = new Map(action.amounts);
      return {
        ...meal,
        ingredients: meal.ingredients.map((item) => {
          const amount = amounts.get(item.id);
          return amount === undefined ? item : { ...item, amount };
        }),
      };
    }
    case "goals":
      return { ...meal, goals: { ...meal.goals, ...action.goals } };
    case "name":
      return { ...meal, name: action.name };
    case "load":
      return action.meal;
  }
}

/**
 * The meal in Balance's input format (that of test_vectors/meals.json). With kitchen measures,
 * ingredients that have them get their own step (householdStep); the others keep STEP.
 */
export function toMealInput(meal: MealState, settings: Settings = DEFAULT_SETTINGS): MealInput {
  return {
    ingredients: meal.ingredients.map((item) => {
      const step = settings.kitchenMeasures ? householdStep(item, item.amount) : null;
      return {
        name: item.name,
        per100: { fat: item.per100.fat, protein: item.per100.protein, carbs: item.per100.carbs, fiber: item.per100.fiber,
                  kcal: item.per100.kcal },
        amount: item.amount,
        min: item.min,
        max: item.max,
        locked: item.locked,
        like: item.like,
        ...(step !== null ? { step } : {}),
      };
    }),
    goals: {
      ratio: meal.goals.ratio,
      netCarbs: meal.goals.netCarbs,
      ...(limitsSet(meal.goals.limits).length > 0 ? { limits: Object.fromEntries(limitsSet(meal.goals.limits)) } : {}),
    },
    step: STEP,
  };
}

/** The amounts a suggestion sets, by ingredient id (the ids are those of the meal that was balanced). */
export function suggestionAmounts(ids: readonly string[], suggestion: Suggestion): [string, number][] {
  return ids.map((id, i) => [id, suggestion.amounts[i]]);
}

export type MealStatus = "empty" | "no-ratio" | "check-limits" | "below" | "above" | "outside-limits" | "on-target";

export interface MealSummary {
  kcal: number;
  fat: number;
  protein: number;
  carbs: number;    // net or total, as the goals count them
  ratio: number | null;
  status: MealStatus;
  tolerance: number;
}

/**
 * The meal's totals and how they compare with the goals, worked out the way Balance does,
 * so that "on target" here means Balance would find the meal already balanced.
 */
export function summarize(meal: MealState): MealSummary {
  const zero = { kcal: 0, fat: 0, protein: 0, carbs: 0, ratio: null, tolerance: 0 };
  if (meal.ingredients.length === 0) return { ...zero, status: "empty" };
  let checked: Meal;
  try {
    checked = new Meal(toMealInput(meal));
  } catch (error) {
    // The screen only lets limits be wrong: an "at least" above its "at most".
    if (error instanceof MealError) return { ...zero, status: "check-limits" };
    throw error;
  }
  const totals = checked.totals(checked.amount);
  const base = { ...totals, tolerance: checked.tolerance };
  if (totals.ratio === null) return { ...base, status: "no-ratio" };
  if (checked.meetsGoals(checked.amount, checked.tolerance)) return { ...base, status: "on-target" };
  if (Math.abs(totals.ratio - checked.ratio) <= checked.tolerance + 1e-6) return { ...base, status: "outside-limits" };
  return { ...base, status: totals.ratio < checked.ratio ? "below" : "above" };
}

/** What an ingredient adds to the meal at its amount (carbs net or total, as the goals count them). */
export function contribution(item: Ingredient, countNetCarbs: boolean): { kcal: number; fat: number; protein: number; carbs: number } {
  const share = item.amount / 100;
  const carbs = countNetCarbs ? netCarbs(item.per100.carbs, item.per100.fiber) : item.per100.carbs;
  return { kcal: item.per100.kcal * share, fat: item.per100.fat * share, protein: item.per100.protein * share,
           carbs: carbs * share };
}

/** A food's own ratio, fat : (protein + carbs); Infinity for pure fat, null with nothing at all. */
export function foodRatio(per100: Per100, countNetCarbs: boolean): number | null {
  const rest = per100.protein + (countNetCarbs ? netCarbs(per100.carbs, per100.fiber) : per100.carbs);
  if (rest > 0) return per100.fat / rest;
  return per100.fat > 0 ? Infinity : null;
}

// ----------------------------------------------------------------------------- keeping it on the device

const STORAGE_KEY = "keto-balance/meal/v1";

type Store = Pick<Storage, "getItem" | "setItem">;

export function saveMeal(storage: Store, meal: MealState): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(meal));
  } catch {
    // storage full or turned off: the meal just isn't kept
  }
}

/** The meal kept on the device, or null if there's none (or it can't be read). */
export function loadMeal(storage: Store): MealState | null {
  try {
    const meal: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
    return isMealState(meal) ? meal : null;
  } catch {
    return null;
  }
}

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isNumberOrNull = (value: unknown) => value === null || isNumber(value);

function isLimits(value: unknown): value is MealLimits {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && Object.entries(value).every(([name, bounds]) => (LIMITS as readonly string[]).includes(name)
      && Array.isArray(bounds) && bounds.length === 2 && bounds.every(isNumberOrNull));
}

function isIngredient(value: unknown): value is Ingredient {
  const item = value as Ingredient;
  const per100 = item?.per100;
  return typeof item === "object" && item !== null && typeof item.id === "string" && typeof item.name === "string"
    && (item.basis === "g" || item.basis === "ml") && isNumber(item.amount) && item.amount >= 0
    && typeof per100 === "object" && per100 !== null
    && isNumber(per100.kcal) && isNumber(per100.fat) && isNumber(per100.protein) && isNumber(per100.carbs)
    && isNumberOrNull(per100.fiber) && typeof item.locked === "boolean" && [-1, 0, 1].includes(item.like)
    && isNumberOrNull(item.min) && isNumberOrNull(item.max) && Array.isArray(item.portions)
    && typeof item.source === "object" && item.source !== null;
}

/** A meal as kept on the device (checked, since storage can hold anything). */
export function isMealState(value: unknown): value is MealState {
  const meal = value as MealState;
  return typeof meal === "object" && meal !== null && Array.isArray(meal.ingredients)
    && meal.ingredients.every(isIngredient) && typeof meal.goals === "object" && meal.goals !== null
    && isNumber(meal.goals.ratio) && meal.goals.ratio > 0 && typeof meal.goals.netCarbs === "boolean"
    && (meal.goals.limits === undefined || isLimits(meal.goals.limits))
    && (meal.name === undefined || typeof meal.name === "string");
}
