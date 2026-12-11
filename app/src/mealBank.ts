/**
 * The meals that come with the app: "Raising Keto Meals, by Laura Trueman", from the recipes on
 * her site (raisingKeto.json, which scripts/makeRaisingKeto.mjs makes). Each opens as a meal of
 * the recipe's ingredients and amounts, with the recipe's ratio as its goal, and keeps the credit
 * to the recipe, also when it's saved.
 */

import type { Per100 } from "./foodData";
import { createIngredient, type MealState, type Source } from "./meal";
import type { Basis } from "./nutrition";
import bank from "./raisingKeto.json";

interface BankFood {
  name: string;
  brand: string | null;
  basis: Basis;
  per100: Per100;
  portions: [label: string, amount: number][];
  source: Source;
}

interface BankFile {
  title: string;
  author: string;
  site: string;
  foods: Record<string, BankFood>;
  /** Each meal's ingredients are foods by their key, with their amounts. */
  meals: { id: string; name: string; recipe: string; ratio: number; ingredients: [food: string, amount: number][] }[];
}

export interface BankMeal {
  id: string;
  name: string;
  /** The recipe's page. */
  recipe: string;
  meal: MealState;
}

const { title, author, site, foods, meals } = bank as unknown as BankFile;

/** The site's name, for credits. */
export const RAISING_KETO = { title, author, site, siteName: "Raising Keto", count: meals.length };

/** The meals, by name, made anew each time, so that each opened one has ingredients of its own. */
export function raisingKetoMeals(): BankMeal[] {
  return meals.map(({ id, name, recipe, ratio, ingredients }) => ({
    id,
    name,
    recipe,
    meal: {
      ingredients: ingredients.map(([key, amount]) => createIngredient({ ...foods[key], amount })),
      goals: { ratio, netCarbs: true },
      credit: { recipe: name, author, site: RAISING_KETO.siteName, link: recipe },
    },
  }));
}
