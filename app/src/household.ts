/**
 * Household measures for amounts, shown beside grams and ml: "3 tbsp" for 45 ml of cream,
 * "2 large" for 100 g of egg. They come from US spoons and cups for anything measured in ml,
 * or in grams with a plain volume portion ("1 cup", "2 tbsp"), and from the food's own
 * countable portions ("1 large", "2 slices"). Only portions that say plainly what they are
 * count: not "1 cup, chopped", "1 oz" or "1 container".
 */
import type { Ingredient } from "./meal";

/** Millilitres in US household measures. */
export const ML_IN = { tsp: 4.92892, tbsp: 14.7868, cup: 236.588, "fl oz": 29.5735 } as const;
type VolumeUnit = keyof typeof ML_IN;

/** "2 slices", "1/4 cup", "1 1/2 tbsp", "1 extra large": a number, then one or two words. */
const PORTION = /^(\d+(?:\.\d+)?(?: \d+\/\d+)?|\d+\/\d+)\s+([a-z]+(?: [a-z]+)?)$/i;

function quantity(text: string): number {
  return text.split(" ").reduce((sum, part) => {
    const [top, bottom] = part.split("/").map(Number);
    return sum + (bottom === undefined ? top : top / bottom);
  }, 0);
}

function volumeUnit(unit: string): VolumeUnit | null {
  if (/^cups?$/.test(unit)) return "cup";
  if (/^(tbsp|tablespoons?)$/.test(unit)) return "tbsp";
  if (/^(tsp|teaspoons?)$/.test(unit)) return "tsp";
  return unit === "fl oz" ? "fl oz" : null;
}

/** A portion label read plainly, as how many of what ("2 slices": 2 "slices"); null for anything else. */
function readPortion(label: string): { count: number; unit: string } | null {
  const match = PORTION.exec(label.trim());
  if (match === null) return null;
  const count = quantity(match[1]);
  return count > 0 ? { count, unit: match[2].toLowerCase() } : null;
}

/**
 * The largest plain volume portion (the most precise), as its ml and its amount, among those
 * `accept` takes; null when there's none.
 */
export function volumePortion(portions: readonly (readonly [string, number])[],
                              accept: (ml: number, amount: number) => boolean = () => true): { ml: number; amount: number } | null {
  let best: { ml: number; amount: number } | null = null;
  for (const [label, amount] of portions) {
    const read = readPortion(label);
    const unit = read === null ? null : volumeUnit(read.unit);
    if (read === null || unit === null || !(amount > 0)) continue;
    const ml = read.count * ML_IN[unit];
    if (accept(ml, amount) && (best === null || ml > best.ml)) best = { ml, amount };
  }
  return best;
}

/** Egg and fruit sizes, which aren't pluralized: "2 large". */
const SIZES = new Set(["small", "medium", "large", "extra large", "jumbo"]);
/** Counts people use without a second thought, preferred to spoons and cups. */
const NATURAL = new Set([...SIZES, "slice", "strip", "link", "patty", "egg"]);
/** Units that aren't a count of the food: weights, metric volumes, packaging, servings. */
const NOT_COUNTS = new Set([
  "oz", "onz", "oza", "ounce", "g", "gram", "grm", "gr", "lb", "pound", "kg", "mg", "mcg", "ml", "mlt", "l", "liter", "litre",
  "package", "pkg", "container", "can", "bottle", "pouch", "packet", "bag", "pack", "box", "tray", "jar", "carton", "tub",
  "serving", "portion", "amount", "none", "about", "each", "unit", "inch",
]);
const SINGULAR: Record<string, string> = {
  leaves: "leaf", halves: "half", loaves: "loaf", cookies: "cookie", pies: "pie", brownies: "brownie", pcs: "piece",
  pc: "piece",
};

function singular(word: string): string {
  if (SINGULAR[word] !== undefined) return SINGULAR[word];
  if (/[^aeiou]ies$/.test(word)) return word.slice(0, -3) + "y";
  if (/(ch|sh|x|ss)es$/.test(word)) return word.slice(0, -2);
  if (/[^s]s$/.test(word)) return word.slice(0, -1);
  return word;
}

function plural(word: string): string {
  const irregular = Object.entries(SINGULAR).find(([many, one]) => one === word && many.length > one.length);
  if (irregular !== undefined) return irregular[0];
  if (/[^aeiou]y$/.test(word)) return word.slice(0, -1) + "ies";
  if (/(ch|sh|x|s)$/.test(word)) return word + "es";
  return word + "s";
}

export type Measure =
  | { kind: "volume"; mlPer: number }            // ml per unit of the ingredient's amount
  | { kind: "count"; unit: string; size: number };   // the amount of one, such as 50 g for "large"

/**
 * How an ingredient's amounts can be put in household measures: by volume for anything in ml;
 * otherwise a natural count ("large", "slice"), else spoons and cups from a plain volume
 * portion, else any other plain count ("almond"); null when there's nothing plain enough.
 */
export function measureFor(item: Pick<Ingredient, "basis" | "portions">): Measure | null {
  if (item.basis === "ml") return { kind: "volume", mlPer: 1 };
  const counts = item.portions.flatMap(([label, amount]) => {
    const read = readPortion(label);
    if (read === null || !(amount > 0) || volumeUnit(read.unit) !== null) return [];
    const unit = read.unit === "extra large" ? read.unit : read.unit.includes(" ") ? null : singular(read.unit);
    return unit === null || NOT_COUNTS.has(unit) ? [] : [{ unit, size: amount / read.count }];
  });
  const natural = counts.find((count) => count.unit === "large") ?? counts.find((count) => NATURAL.has(count.unit));
  if (natural !== undefined) return { kind: "count", ...natural };
  const volume = volumePortion(item.portions);
  if (volume !== null) return { kind: "volume", mlPer: volume.ml / volume.amount };
  return counts.length > 0 ? { kind: "count", ...counts[0] } : null;
}

const QUARTERS = [1 / 4, 1 / 2, 3 / 4];
const HALVES = [1 / 2];
const CUP_STEPS = [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4];
const GLYPHS: [number, string][] = [[1 / 4, "¼"], [1 / 3, "⅓"], [1 / 2, "½"], [2 / 3, "⅔"], [3 / 4, "¾"]];

/** The nearest whole number plus one of `steps` (fractions of 1). */
function nearestStep(value: number, steps: readonly number[]): number {
  const whole = Math.floor(value);
  let best = whole;
  for (const step of [...steps, 1]) {
    if (Math.abs(whole + step - value) < Math.abs(best - value)) best = whole + step;
  }
  return best;
}

/** 2.5 as "2½", 0.25 as "¼". */
function written(value: number): string {
  const whole = Math.floor(value + 1e-9);
  const glyph = GLYPHS.find(([part]) => Math.abs(value - whole - part) < 1e-6)?.[1] ?? "";
  return whole === 0 ? glyph : `${whole}${glyph}`;
}

/**
 * An amount in household measures, such as "3 tbsp", "⅔ cup" or "2 large": teaspoons below
 * about a tablespoon, tablespoons below about ¼ cup, then cups; counts in halves (quarters
 * below 1, wholes from 10). Null when the food has no plain measure, or the amount rounds to 0.
 */
export function householdAmount(item: Pick<Ingredient, "basis" | "portions">, amount: number): string | null {
  const measure = measureFor(item);
  if (measure === null || !(amount > 0)) return null;
  if (measure.kind === "volume") {
    const ml = amount * measure.mlPer;
    const [unit, steps]: [VolumeUnit, number[]] = ml < 0.9 * ML_IN.tbsp ? ["tsp", QUARTERS]
      : ml < 0.95 * (ML_IN.cup / 4) ? ["tbsp", HALVES] : ["cup", CUP_STEPS];
    const value = nearestStep(ml / ML_IN[unit], steps);
    if (value === 0) return null;
    return `${written(value)} ${unit === "cup" && value > 1 ? "cups" : unit}`;
  }
  const count = amount / measure.size;
  if (count >= 100) return null;
  const value = count < 1 ? nearestStep(count, QUARTERS) : count < 10 ? nearestStep(count, HALVES) : Math.round(count);
  if (value === 0) return null;
  return `${written(value)} ${value > 1 && !SIZES.has(measure.unit) ? plural(measure.unit) : measure.unit}`;
}
