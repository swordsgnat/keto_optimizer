/**
 * The meal being built: its ingredients (with where their values came from, and what Balance may
 * do with each), its goals, and the amounts Balance found last (balanced.ts); with every change
 * the screen can make, as a reducer so that the logic doesn't depend on the UI library. Also
 * turns the meal into Balance's input, and keeps it on the device.
 */

import { AIMS, LIMITS, Meal, MealError, type LimitName, type MealInput, type Strategy } from "./ketoBalance";
import type { Per100 } from "./foodData";
import { householdStep } from "./household";
import { netCarbs, type Basis } from "./nutrition";
import { DEFAULT_SETTINGS, METHODS, type Method, type Settings } from "./settings";

/**
 * Amounts are rounded to this kitchen-scale step: grams, or ml for foods measured by volume.
 * With kitchen measures (settings.ts), each ingredient that has them gets its own step instead.
 */
export const STEP = 1;

/**
 * What Balance may do with an ingredient's amount: change it either way, keep it, only add to it
 * ("up"), only cut it ("down"), or make it the most or the least the goals allow (one ingredient
 * of the meal at most has one of these two).
 */
export const OPTIONS = ["free", "fixed", "up", "down", "most", "least"] as const;
export type Option = (typeof OPTIONS)[number];

/** Whether an option asks for the most or the least of an ingredient, which then decides how the meal changes. */
export const isAim = (option: Option): option is "most" | "least" => option === "most" || option === "least";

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
  | { kind: "label"; key: string | null }
  /** A food of the meals that come with the app (mealBank.ts) that isn't USDA's own: where its values are from. */
  | { kind: "other"; text: string; link: string | null };

export interface Ingredient {
  id: string;
  name: string;
  brand: string | null;
  /** The unit of `amount`, and what `per100` is per 100 of. */
  basis: Basis;
  per100: Per100;
  amount: number;
  option: Option;
  /** Limits for Balance, in the unit of `amount`. */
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

/**
 * The amounts Balance found, with the meal they were found for, as it was then: the screen's
 * right side, which stays (marked out of date) when the meal is changed (see balanced.ts).
 */
export interface BalancedMeal {
  ingredients: Ingredient[];
  goals: Goals;
  /** Balance's amount for each of them. */
  amounts: number[];
  /** How the amounts were found; null when the meal was balanced already. */
  strategy: Strategy | null;
  /** Whether the amounts are on their steps (whole grams, or kitchen measures), and how far that may move the ratio. */
  rounded: boolean;
  tolerance: number | null;
  /** The settings they were found with. */
  method: Method;
  kitchenMeasures: boolean;
}

/** Whose recipe the meal was opened from (mealBank.ts), to credit it wherever the meal goes. */
export interface Credit {
  recipe: string;
  author: string;
  site: string;
  /** The recipe's page. */
  link: string;
}

export interface MealState {
  ingredients: Ingredient[];
  goals: Goals;
  balanced?: BalancedMeal;
  /** The saved meal this one was opened from (saving it again updates that one). */
  name?: string;
  credit?: Credit;
}

/** The goal a new meal starts with; general keto, which the user can change in Balance's options. */
export const DEFAULT_GOALS: Goals = { ratio: 2, netCarbs: true };
export const EMPTY_MEAL: MealState = { ingredients: [], goals: DEFAULT_GOALS };

export type IngredientChanges = Partial<Pick<Ingredient, "amount" | "option" | "min" | "max">>;

export type MealAction =
  | { type: "add"; ingredient: Ingredient }
  | { type: "remove"; id: string }
  | { type: "update"; id: string; changes: IngredientChanges }
  | { type: "values"; id: string; per100: Per100; source: Source }
  | { type: "goals"; goals: Partial<Goals> }
  | { type: "balanced"; balanced: BalancedMeal | null }
  | { type: "name"; name: string }
  | { type: "load"; meal: MealState };

let made = 0;

/** An id unique on this device (crypto.randomUUID needs https, which a phone on the local network may not have). */
export function newId(): string {
  made += 1;
  return `${Date.now().toString(36)}-${made.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A new ingredient: free to change, without limits. */
export function createIngredient(fields: Omit<Ingredient, "id" | "option" | "min" | "max">): Ingredient {
  return { ...fields, id: newId(), option: "free", min: null, max: null };
}

/** The ingredients with at most one the most or the least: the one given, else the first; the others are free to change. */
function withOneAim(ingredients: Ingredient[], id = ingredients.find((item) => isAim(item.option))?.id): Ingredient[] {
  return ingredients.map((item) => (isAim(item.option) && item.id !== id ? { ...item, option: "free" } : item));
}

export function mealReducer(meal: MealState, action: MealAction): MealState {
  switch (action.type) {
    case "add":
      return { ...meal, ingredients: [...meal.ingredients, action.ingredient] };
    case "remove": {
      const ingredients = meal.ingredients.filter((item) => item.id !== action.id);
      const { credit: _, ...rest } = meal;
      return ingredients.length === 0 ? { ...rest, ingredients } : { ...meal, ingredients };   // nothing of the recipe is left
    }
    case "update": {
      const ingredients = meal.ingredients.map((item) => (item.id === action.id ? { ...item, ...action.changes } : item));
      const aimed = action.changes.option !== undefined && isAim(action.changes.option);
      return { ...meal, ingredients: aimed ? withOneAim(ingredients, action.id) : ingredients };
    }
    case "values":
      return {
        ...meal,
        ingredients: meal.ingredients.map((item) =>
          item.id === action.id ? { ...item, per100: action.per100, source: action.source } : item),
      };
    case "goals":
      return { ...meal, goals: { ...meal.goals, ...action.goals } };
    case "balanced": {
      const { balanced: _, ...rest } = meal;
      return action.balanced === null ? rest : { ...rest, balanced: action.balanced };
    }
    case "name":
      return { ...meal, name: action.name };
    case "load":
      return action.meal;
  }
}

/**
 * An ingredient's limits for Balance: its own, with "only increase" keeping at least its amount
 * and "only decrease" at most its amount, unless its own limits ask for more or less than that.
 * (Limits the wrong way round are kept, for Balance to say so.)
 */
function limitsFor({ option, amount, min, max }: Ingredient): { min: number | null; max: number | null } {
  if (min !== null && max !== null && min > max) return { min, max };
  const now = Math.max(min ?? 0, Math.min(amount, max ?? Infinity));
  return { min: option === "up" ? now : min, max: option === "down" ? now : max };
}

/**
 * The meal in Balance's input format (that of test_vectors/meals.json). With kitchen measures,
 * ingredients that have them get their own step (householdStep); the others keep STEP. Keeping
 * the proportions is the one method Balance is asked for: it answers with both of the others.
 */
export function toMealInput(meal: Pick<MealState, "ingredients" | "goals">,
                            settings: Pick<Settings, "kitchenMeasures"> & Partial<Pick<Settings, "method">> = DEFAULT_SETTINGS): MealInput {
  const proportional = settings.method === "proportional" && !meal.ingredients.some((item) => isAim(item.option));
  return {
    ingredients: meal.ingredients.map((item) => {
      const step = settings.kitchenMeasures ? householdStep(item, item.amount) : null;
      return {
        name: item.name,
        per100: { fat: item.per100.fat, protein: item.per100.protein, carbs: item.per100.carbs, fiber: item.per100.fiber,
                  kcal: item.per100.kcal },
        amount: item.amount,
        ...limitsFor(item),
        locked: item.option === "fixed",
        ...(isAim(item.option) ? { aim: item.option } : {}),
        ...(step !== null ? { step } : {}),
      };
    }),
    goals: {
      ratio: meal.goals.ratio,
      netCarbs: meal.goals.netCarbs,
      ...(limitsSet(meal.goals.limits).length > 0 ? { limits: Object.fromEntries(limitsSet(meal.goals.limits)) } : {}),
    },
    step: STEP,
    ...(proportional ? { method: "proportional" } : {}),
  };
}

/** "close" is only for amounts Balance had to round further from the goal (balanced.ts). */
export type MealStatus =
  | "empty" | "no-ratio" | "check-limits" | "below" | "above" | "close" | "outside-limits" | "on-target";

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
export function summarize(meal: Pick<MealState, "ingredients" | "goals">): MealSummary {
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
    return readMeal(JSON.parse(storage.getItem(STORAGE_KEY) ?? "null"));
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
    && isNumberOrNull(per100.fiber) && OPTIONS.includes(item.option)
    && isNumberOrNull(item.min) && isNumberOrNull(item.max) && Array.isArray(item.portions)
    && typeof item.source === "object" && item.source !== null;
}

/**
 * Ingredients as kept on the device, or null if any can't be read. Those kept before 10 Dec 2026
 * had `locked` (now "fixed") and `like` (dropped with the suggestion that used it).
 */
function readIngredients(value: unknown): Ingredient[] | null {
  if (!Array.isArray(value)) return null;
  const items: unknown[] = value.map((item: unknown) => {
    if (typeof item !== "object" || item === null || "option" in item || !("locked" in item)) return item;
    const { locked, like: _, ...rest } = item as { locked: unknown; like?: unknown };
    return { ...rest, option: locked === true ? "fixed" : "free" };
  });
  return items.every(isIngredient) ? withOneAim(items) : null;
}

function isGoals(value: unknown): value is Goals {
  const goals = value as Goals;
  return typeof goals === "object" && goals !== null && isNumber(goals.ratio) && goals.ratio > 0
    && typeof goals.netCarbs === "boolean" && (goals.limits === undefined || isLimits(goals.limits));
}

const isCredit = (value: unknown): value is Credit => {
  const credit = value as Credit;
  return typeof credit === "object" && credit !== null
    && [credit.recipe, credit.author, credit.site, credit.link].every((text) => typeof text === "string")
    && credit.link.startsWith("https://");
};

/** The balanced side of a meal kept on the device; undefined if there's none, or it can't be read. */
function readBalanced(value: unknown): BalancedMeal | undefined {
  const balanced = value as BalancedMeal;
  if (typeof balanced !== "object" || balanced === null) return undefined;
  const ingredients = readIngredients(balanced.ingredients);
  const readable = ingredients !== null && isGoals(balanced.goals) && Array.isArray(balanced.amounts)
    && balanced.amounts.length === ingredients.length && balanced.amounts.every((amount) => isNumber(amount) && amount >= 0)
    && (balanced.strategy === null || [...METHODS, ...AIMS].includes(balanced.strategy))
    && typeof balanced.rounded === "boolean" && isNumberOrNull(balanced.tolerance)
    && METHODS.includes(balanced.method) && typeof balanced.kitchenMeasures === "boolean";
  return readable ? { ...balanced, ingredients } : undefined;
}

/** A meal as kept on the device, or null if it can't be read (checked, since storage can hold anything). */
export function readMeal(value: unknown): MealState | null {
  const meal = value as MealState;
  if (typeof meal !== "object" || meal === null || !isGoals(meal.goals)) return null;
  if (meal.name !== undefined && typeof meal.name !== "string") return null;
  const ingredients = readIngredients(meal.ingredients);
  if (ingredients === null) return null;
  const { balanced: kept, credit, ...rest } = meal;
  const balanced = readBalanced(kept);
  return { ...rest, ingredients, ...(isCredit(credit) ? { credit } : {}), ...(balanced !== undefined ? { balanced } : {}) };
}
