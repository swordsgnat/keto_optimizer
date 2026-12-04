/**
 * A "more precise match" for a product whose label shows zeros. Labels round anything under
 * 0.5 g per serving (5 kcal) down to 0, so with a small serving the zeros can hide real amounts
 * (lemon juice by the teaspoon). The data build fills them in for a few common foods it can
 * recognize by name (food_data.LABEL_ZERO_FOODS); name matching beyond that proved unreliable,
 * so for other products the user picks the same kind of food from USDA's lab-measured foods.
 * Its values replace the label's zeros under the build's rule (food_data.fill_label_zeros):
 * only if every one of them would still show as 0 for the label's serving.
 */
import { labelsDiffer } from "./compare";
import { searchFoods, type GenericFood, type Per100 } from "./foodData";
import type { Ingredient } from "./meal";
import type { Nutrient } from "./nutrition";

/** What a label shows as 0 per serving: under 5 kcal, and under 0.5 g of fat, protein or carbs. */
export const LABEL_ZERO_LIMITS = { kcal: 5, fat: 0.5, protein: 0.5, carbs: 0.5 } as const;
export type ZeroNutrient = keyof typeof LABEL_ZERO_LIMITS;
const ZERO_NUTRIENTS = Object.keys(LABEL_ZERO_LIMITS) as ZeroNutrient[];   // in food_data's order

/** Millilitres in US household measures. */
const ML: Record<string, number> = {
  cup: 236.588, "fl oz": 29.5735, tbsp: 14.7868, tablespoon: 14.7868, tsp: 4.92892, teaspoon: 4.92892,
};

/**
 * A food's grams per ml, from a plain volume portion such as "1 cup" (the largest, for
 * precision); null when it has none. Portions with more words ("1 cup, whipped") don't count.
 */
export function gramsPerMl(food: GenericFood): number | null {
  let best: { ml: number; density: number } | null = null;
  for (const [label, grams] of food.portions) {
    const match = /^(\d+(?:\.\d+)?|\d+\/\d+)\s+(cups?|fl oz|tbsp|tablespoons?|tsp|teaspoons?)$/i.exec(label.trim());
    if (match === null || !(grams > 0)) continue;
    const [top, bottom] = match[1].split("/").map(Number);
    const ml = (bottom === undefined ? top : top / bottom) * ML[match[2].toLowerCase().replace(/s$/, "")];
    const density = grams / ml;
    if (density >= 0.5 && density <= 2 && (best === null || ml > best.ml)) best = { ml, density };
  }
  return best?.density ?? null;
}

/** The serving a USDA product's label is per: its first portion (see sources.fromBarcodeProduct). */
function labelServing(item: Ingredient): number | null {
  return item.portions.length > 0 && item.portions[0][1] > 0 ? item.portions[0][1] : null;
}

/** Whether to offer a more precise match: a USDA product with label zeros, a known serving, and no lab values yet. */
export function canMatchPrecisely(item: Ingredient): boolean {
  return item.source.kind === "usda" && !item.source.precise && labelServing(item) !== null
    && ZERO_NUTRIENTS.some((name) => item.per100[name] === 0);
}

export type PreciseMatch =
  | {
      kind: "fills";
      per100: Per100;
      filled: Nutrient[];
      /** Used for a product measured in ml (lab values are per 100 g); null when the food gives none and 1 is used. */
      gramsPerMl: number | null;
      /** The label's other values that would print differently with the lab food's: maybe not the same food. */
      differs: Nutrient[];
    }
  | { kind: "label-shows"; nutrient: ZeroNutrient; perServing: number; serving: number }
  | { kind: "nothing"; zeros: ZeroNutrient[] };

/**
 * The product's values with its label zeros filled in from `lab`, as food_data.fill_label_zeros:
 * "label-shows" when the lab food has enough of one that the label would have shown it (then
 * it isn't the same food), and "nothing" when the lab food has none of them either.
 */
export function fillLabelZeros(item: Ingredient, lab: GenericFood): PreciseMatch {
  const serving = labelServing(item) ?? 100;
  const zeros = ZERO_NUTRIENTS.filter((name) => item.per100[name] === 0);
  const density = item.basis === "ml" ? gramsPerMl(lab) : null;
  const scale = item.basis === "ml" ? (density ?? 1) : 1;
  const fills: Partial<Record<Nutrient, number>> = {};
  for (const name of zeros) {
    if (!(lab[name] > 0)) continue;
    const amount = lab[name] * scale;
    const perServing = (amount * serving) / 100;
    if (perServing >= LABEL_ZERO_LIMITS[name]) return { kind: "label-shows", nutrient: name, perServing, serving };
    fills[name] = amount;
  }
  if (Object.keys(fills).length === 0) return { kind: "nothing", zeros };
  if (fills.carbs !== undefined && !item.per100.fiber && lab.fiber) fills.fiber = lab.fiber * scale;   // part of the carbs
  const others = (["kcal", "fat", "protein", "carbs"] as const).filter((name) => item.per100[name] > 0);
  return {
    kind: "fills",
    per100: { ...item.per100, ...fills },
    filled: Object.keys(fills) as Nutrient[],
    gramsPerMl: density,
    differs: others.filter((name) => labelsDiffer(name, (item.per100[name] * serving) / 100,
                                                   (lab[name] * scale * serving) / 100)),
  };
}

/** Words in product names that say nothing about what the food is. */
const FILLER = new Set(["organic", "natural", "naturally", "pure", "premium", "original", "classic", "real", "the",
                        "authentic", "fancy", "gourmet", "homestyle", "traditional", "select", "brand", "100"]);

/**
 * A search for foods like a product: the longest run of the words in its name that finds any
 * food (later words first, as the kind of food usually comes last: "... heavy whipping cream").
 */
export function suggestedQuery(name: string, foods: readonly GenericFood[]): string {
  const words = (name.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((word) => !FILLER.has(word));
  for (let length = words.length; length > 0; length--) {
    for (let start = words.length - length; start >= 0; start--) {
      const query = words.slice(start, start + length).join(" ");
      if (searchFoods(foods, query, 1).length > 0) return query;
    }
  }
  return words.join(" ");
}
