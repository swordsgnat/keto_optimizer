/**
 * Ingredients from each source of food values: a USDA product found by its barcode, an Open
 * Food Facts product, a generic USDA food, or a label typed in. Also looks up a typed or
 * scanned barcode (with the likely full barcode when digits were left out), and describes
 * products per serving as printed on their labels.
 */

import { barcodeKeys, digitsAdded, typedCandidates } from "./barcodes";
import type { BarcodeProduct, FoodData, GenericFood, Per100 } from "./foodData";
import { displayName, formatDate, formatGrams, formatKcal } from "./format";
import type { LabelResult } from "./labelEntry";
import { createIngredient, type Ingredient, type Source } from "./meal";
import type { MyProduct } from "./myProducts";
import { netCarbs, type Basis, type LabelCarbs } from "./nutrition";
import { offPer100, type OffProduct } from "./openFoodFacts";

export const FDC_PAGE = "https://fdc.nal.usda.gov/food-details/{}/nutrients";

export type BarcodeLookup =
  /** The barcode as typed is a USDA product. */
  | { kind: "found"; key: string; product: BarcodeProduct }
  /** Only with digits added (10 or 11 typed digits): ask which product it is. */
  | { kind: "guesses"; guesses: { code: string; key: string; product: BarcodeProduct; added: string }[] }
  /** Not in USDA's data; `key` is the barcode to try elsewhere (the likeliest completion if digits are missing). */
  | { kind: "missing"; key: string; guessed: { code: string; added: string } | null }
  | { kind: "invalid" };

/**
 * Look up a typed or scanned barcode in USDA's data. If it isn't there as typed and digits may
 * have been left out (10 or 11 typed), the full barcodes it could be are tried as well.
 */
export async function lookUpBarcode(data: FoodData, barcode: string): Promise<BarcodeLookup> {
  const match = await data.findBarcode(barcode);
  if (match.key !== null && match.product !== null) return { kind: "found", key: match.key, product: match.product };
  const candidates = typedCandidates(barcode);
  const guesses = [];
  for (const code of candidates) {
    const found = await data.findBarcode(code);
    if (found.key !== null && found.product !== null) {
      guesses.push({ code, key: found.key, product: found.product, added: digitsAdded(barcode, code) });
    }
  }
  if (guesses.length > 0) return { kind: "guesses", guesses };
  if (match.keys.length > 0) return { kind: "missing", key: match.keys[0], guessed: null };
  if (candidates.length > 0) {
    const best = candidates[0];
    return { kind: "missing", key: barcodeKeys(best)[0], guessed: { code: best, added: digitsAdded(barcode, best) } };
  }
  return { kind: "invalid" };
}

/** A starting amount: one serving when it's in the food's unit, else 100. */
function startingAmount(serving: number | null, servingUnit: string | null, basis: Basis): number {
  return serving !== null && serving > 0 && servingUnit === basis ? Math.max(1, Math.round(serving)) : 100;
}

export function fromBarcodeProduct(key: string, product: BarcodeProduct): Ingredient {
  const portions: [string, number][] = [];
  if (product.serving !== null && product.serving > 0 && product.servingUnit === product.basis) {
    portions.push([product.household ?? "1 serving", product.serving]);
  }
  return createIngredient({
    name: displayName(product.name),
    brand: product.brand === null ? null : displayName(product.brand),
    basis: product.basis,
    per100: per100Of(product),
    amount: startingAmount(product.serving, product.servingUnit, product.basis),
    portions,
    source: { kind: "usda", key, fdcId: product.fdcId, updatedYear: product.updatedYear, precise: product.precise !== null },
  });
}

/** An Open Food Facts product, once its basis is known (asked when Open Food Facts doesn't say). */
export function fromOffProduct(key: string, product: OffProduct, basis: Basis): Ingredient {
  const per100 = offPer100(product);
  if (per100 === null) throw new Error(`Open Food Facts' values can't be used (${product.problem})`);
  const portions: [string, number][] = [];
  if (product.serving !== null && product.serving > 0 && product.servingUnit === basis) {
    portions.push(["1 serving", product.serving]);   // its serving text is often garbled ("1 , serv. size (28 g)")
  }
  return createIngredient({
    name: product.name ?? "Product " + product.code,
    brand: product.brand,
    basis,
    per100,
    amount: startingAmount(product.serving, product.servingUnit, basis),
    portions,
    source: { kind: "off", key, url: product.url, lastEdited: product.lastEdited },
  });
}

export function fromGenericFood(food: GenericFood, amount: number): Ingredient {
  return createIngredient({
    name: food.name,
    brand: null,
    basis: "g",
    per100: per100Of(food),
    amount,
    portions: food.portions.map(([label, grams]) => [label, grams]),
    source: { kind: "generic", id: food.id, dataset: food.source },
  });
}

/** An ingredient from a checked label form (readLabel's result without errors). */
export function fromLabel(name: string, brand: string, label: LabelResult, key: string | null): Ingredient {
  return createIngredient({
    name: name.trim(),
    brand: brand.trim() === "" ? null : brand.trim(),
    basis: label.basis,
    per100: label.per100!,
    amount: Math.max(1, Math.round(label.serving ?? 100)),
    portions: label.serving === null ? [] : [["1 serving", label.serving]],
    source: { kind: "label", key },
  });
}

/** The user's own version of a product (see myProducts.ts). */
export function fromMyProduct(key: string, product: MyProduct): Ingredient {
  return createIngredient({
    name: product.name,
    brand: product.brand,
    basis: product.basis,
    per100: per100Of(product.per100),
    amount: Math.max(1, Math.round(product.serving ?? 100)),
    portions: product.serving === null ? [] : [["1 serving", product.serving]],
    source: { kind: "label", key },
  });
}

function per100Of(values: Per100): Per100 {
  return { kcal: values.kcal, fat: values.fat, protein: values.protein, carbs: values.carbs, fiber: values.fiber };
}

const DATASETS = { sr: "USDA SR Legacy", foundation: "USDA Foundation Foods", fndds: "USDA survey foods (FNDDS)" };

/** Where the values came from, in a few words, with a link to check them when there is one. */
export function describeSource(source: Source): { text: string; link: string | null } {
  switch (source.kind) {
    case "usda":
      return {
        text: `USDA Branded Foods${source.updatedYear === null ? "" : `, label data from ${source.updatedYear}`}`
          + (source.precise ? `; zeros on the label filled in from USDA's lab values${source.lab === undefined ? "" : ` for "${source.lab.name}"`}` : ""),
        link: FDC_PAGE.replace("{}", String(source.fdcId)),
      };
    case "off":
      return { text: `Open Food Facts${source.lastEdited === null ? "" : `, last edited ${formatDate(source.lastEdited)}`}`, link: source.url };
    case "generic":
      return { text: DATASETS[source.dataset], link: FDC_PAGE.replace("{}", String(source.id)) };
    case "label":
      return { text: source.key === null ? "Entered from the label" : "From your package, saved on this device", link: null };
    case "other":
      return { text: source.text, link: source.link };
  }
}

/** One line of nutrition facts for `amount` of a food: "51 kcal · fat 5.4 g · protein 0.3 g · carbs 0.4 g". */
export function factsLine(per100: Per100, amount: number): string {
  const share = amount / 100;
  const parts = [`${formatKcal(per100.kcal * share)} kcal`, `fat ${formatGrams(per100.fat * share)} g`,
                 `protein ${formatGrams(per100.protein * share)} g`, `carbs ${formatGrams(per100.carbs * share)} g`];
  if (per100.fiber !== null && per100.fiber > 0) {
    parts.push(`fiber ${formatGrams(per100.fiber * share)} g (net carbs ${formatGrams(netCarbs(per100.carbs, per100.fiber) * share)} g)`);
  }
  return parts.join(" · ");
}

const FIBER_APART = {
  usda: "Its label, from New Zealand, lists fiber apart from carbohydrate.",
  off: "Its barcode is from outside the US and Canada, where labels mostly list fiber apart from carbohydrate.",
};

/**
 * A note when fiber was added to a product's carbs because its label lists fiber apart from
 * carbohydrate (see nutrition.LabelCarbs), so that the carbs here don't look wrong next to the
 * package; null otherwise. In USDA's data that's a New Zealand label; for Open Food Facts, a
 * barcode from outside the US and Canada. `compared`: said of Open Food Facts' column when
 * compared with USDA's values.
 */
export function fiberAddedNote(per100: Per100, labelCarbs: LabelCarbs | null, from: "usda" | "off",
                               compared = false): string | null {
  if (labelCarbs !== "available" || per100.fiber === null || per100.fiber <= 0) return null;
  if (compared) {
    return "Open Food Facts' carbs include its fiber, added because the barcode is from outside the US and Canada, "
      + "where labels mostly list fiber apart from carbohydrate.";
  }
  return `${FIBER_APART[from]} Here the fiber is added to the carbs, as US labels count them, so the label's `
    + "carbohydrate is the net carbs.";
}

/**
 * Notes about a USDA product's values that people should know before trusting them: label
 * zeros (labels round anything under 0.5 g per serving down to 0) and lab values used for them,
 * and fiber added to the carbs from a label that lists it apart.
 */
export function productNotes(product: BarcodeProduct, labFoodName: string | null = null): string[] {
  const notes: string[] = [];
  const serving = product.serving !== null && product.servingUnit === product.basis ? product.serving : null;
  if (product.precise !== null) {
    const names = product.precise[1].filter((name) => name !== "fiber").map((name) => (name === "kcal" ? "calories" : name));
    const food = labFoodName === null ? "the same kind of food" : `"${labFoodName}"`;
    notes.push(`The label rounds ${joinWords(names)} down to 0; these values are USDA's lab measurements for ${food}.`);
  }
  const zeros = (["fat", "protein", "carbs"] as const).filter((name) => product[name] === 0);
  if (zeros.length > 0 && product.precise === null && serving !== null && serving <= 50) {
    if (serving < 0.5) {
      notes.push(`The serving is so small that the label's zero ${joinWords(zeros)} say little about the amounts per 100 ${product.basis}.`);
    } else {
      notes.push(`The label rounds under 0.5 g per serving down to 0, so the zero ${joinWords([...zeros])} could each `
        + `really be up to ${formatGrams(50 / serving)} g per 100 ${product.basis}.`);
    }
  }
  const fiber = fiberAddedNote(product, product.labelCarbs, "usda");
  if (fiber !== null) notes.push(fiber);
  return notes;
}

export function joinWords(words: readonly string[]): string {
  return words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/**
 * A light warning when a USDA product is used far beyond its serving and its label shows a
 * zero: labels round anything under 0.5 g per serving down to 0, so the zeros can add up.
 * (Zeros replaced by USDA lab values, `precise`, are measured and need no warning.)
 */
export function labelZeroWarning(item: Ingredient): string | null {
  if (item.source.kind !== "usda" || item.source.precise || item.portions.length === 0) return null;
  const serving = item.portions[0][1];
  const zeros = (["fat", "protein", "carbs"] as const).filter((name) => item.per100[name] === 0);
  const hidden = (0.5 * item.amount) / serving;
  if (zeros.length === 0 || serving <= 0 || hidden < 1) return null;
  return `The label shows 0 g ${joinWords(zeros)} per serving, which can mean up to 0.5 g each: up to `
    + `${formatGrams(hidden)} g at this amount.`;
}
