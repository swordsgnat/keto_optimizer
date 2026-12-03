/**
 * "Enter from label": values typed from a nutrition label, per serving, turned into values
 * per 100 g (or 100 ml) and checked like the food data. In the kitchen check, 2 of 25
 * products were in neither USDA's data nor Open Food Facts, so this is a main path.
 */

import type { Per100 } from "./foodData";
import { atwaterKcal, checkValues, energyMismatch, type Basis, type Values } from "./nutrition";
import { formatAmount, formatGrams, formatKcal } from "./format";

export interface LabelForm {
  name: string;
  brand: string;
  serving: string;      // the serving size, as typed
  unit: Basis;          // what the serving size is in
  kcal: string;         // per serving, as typed (blank: not given)
  fat: string;
  protein: string;
  carbs: string;        // total carbohydrate
  fiber: string;        // blank: not given
}

export type LabelField = keyof LabelForm;

export const EMPTY_LABEL: LabelForm = {
  name: "", brand: "", serving: "", unit: "g", kcal: "", fat: "", protein: "", carbs: "", fiber: "",
};

export interface LabelNumber {
  value: number;
  /** Printed as "<1 g": the value is half the bound (the middle of the possible range). */
  lessThan: boolean;
}

/**
 * A number as printed on a label: "5", "5 g", "0,5", "120 kcal", or "<1 g" / "less than 1g".
 * "<1" can be anything from 0 to 1, so it counts as half: 0.5. Null when blank; "invalid"
 * when it isn't a number.
 */
export function parseLabelNumber(text: string): LabelNumber | null | "invalid" {
  const cleaned = text.trim().toLowerCase().replace(/,/g, ".").replace(/\s+/g, "");
  if (cleaned === "") return null;
  const match = /^(<|lessthan)?(\d+\.?\d*|\.\d+)(g|ml|kcal|cal|calories)?$/.exec(cleaned);
  if (match === null) return "invalid";
  const number = Number(match[2]);
  if (!Number.isFinite(number)) return "invalid";
  return match[1] ? { value: number / 2, lessThan: true } : { value: number, lessThan: false };
}

export interface LabelResult {
  /** Messages for fields that need fixing; the values can be used only when it's empty. */
  errors: Partial<Record<LabelField, string>>;
  per100: Per100 | null;
  basis: Basis;
  serving: number | null;
  /** What was assumed, such as "<1 g" counted as 0.5 g. */
  notes: string[];
  /** The calories don't fit the fat, protein and carbs: worth checking, but usable. */
  warning: string | null;
}

const MACROS = ["fat", "protein", "carbs"] as const;
const NAMES: Record<"kcal" | "fat" | "protein" | "carbs" | "fiber", string> = {
  kcal: "calories", fat: "fat", protein: "protein", carbs: "total carbs", fiber: "fiber",
};

/** Check a label form and work out its values per 100 g or 100 ml. */
export function readLabel(form: LabelForm): LabelResult {
  const errors: Partial<Record<LabelField, string>> = {};
  const notes: string[] = [];
  const basis = form.unit;
  const result = (per100: Per100 | null, serving: number | null, warning: string | null = null): LabelResult =>
    ({ errors, per100, basis, serving, notes, warning });

  if (form.name.trim() === "") errors.name = "Give it a name.";
  const serving = parseLabelNumber(form.serving);
  if (serving === null) errors.serving = "Enter the serving size.";
  else if (serving === "invalid" || serving.lessThan || serving.value <= 0) {
    errors.serving = `Enter the serving size in ${basis}, such as 30.`;
  }

  const perServing: Values = { kcal: null, fat: null, protein: null, carbs: null, fiber: null };
  for (const name of ["kcal", ...MACROS, "fiber"] as const) {
    const parsed = parseLabelNumber(form[name]);
    if (parsed === "invalid") {
      errors[name] = name === "kcal" ? "Enter a number, such as 120." : "Enter a number, such as 5 or <1.";
    } else if (parsed === null) {
      if ((MACROS as readonly string[]).includes(name)) errors[name] = `Enter the ${NAMES[name]} (0 if the label says 0).`;
    } else {
      perServing[name] = parsed.value;
      if (parsed.lessThan) notes.push(`${NAMES[name][0].toUpperCase()}${NAMES[name].slice(1)} "${form[name].trim()}" counts as ${formatGrams(parsed.value)} ${name === "kcal" ? "kcal" : "g"}.`);
    }
  }
  if (perServing.fiber !== null && perServing.carbs !== null && perServing.fiber > perServing.carbs + 0.5) {
    errors.fiber = "Fiber can't be more than total carbs (fiber is part of the carbs on the label).";
  }
  if (Object.keys(errors).length > 0 || serving === null || serving === "invalid") return result(null, null);

  const factor = 100 / serving.value;
  const values: Values = {
    kcal: perServing.kcal === null ? null : perServing.kcal * factor,
    fat: perServing.fat! * factor,
    protein: perServing.protein! * factor,
    carbs: perServing.carbs! * factor,
    fiber: perServing.fiber === null ? null : perServing.fiber * factor,
  };
  const [problem, repairs] = checkValues(values, basis);
  if (problem !== null) {
    errors.serving = basis === "g"
      ? "The fat, protein and carbs add up to more than the serving weighs. Check the serving size."
      : "The fat, protein and carbs are too much for this serving. Check the serving size.";
    return result(null, null);
  }
  if (repairs.includes("missing energy estimated from macros")) {
    notes.push("Calories are worked out from the fat, protein and carbs.");
  }
  let warning: string | null = null;
  const replaced = repairs.includes("impossible energy replaced by estimate");
  if (perServing.kcal !== null && (replaced || energyMismatch(values))) {
    const estimate = atwaterKcal(perServing);
    warning = `The calories (${formatKcal(perServing.kcal)} kcal) don't fit the fat, protein and carbs, which `
      + `give about ${formatKcal(estimate)} kcal. Check the numbers against the label.`;
    if (replaced) warning += " Until then, the app uses the calories worked out from them.";
  }
  const per100: Per100 = { kcal: values.kcal!, fat: values.fat!, protein: values.protein!, carbs: values.carbs!,
                           fiber: values.fiber };
  return result(per100, serving.value, warning);
}

/** A label form filled from values per 100 (for "edit to match my package"), per the given serving. */
export function labelFormFrom(name: string, brand: string | null, per100: Per100, basis: Basis,
                              serving: number | null): LabelForm {
  const size = serving !== null && serving > 0 ? serving : 100;
  const show = (value: number | null) => (value === null ? "" : formatGrams((value * size) / 100));
  return {
    name, brand: brand ?? "", serving: formatAmount(size), unit: basis,
    kcal: formatKcal((per100.kcal * size) / 100), fat: show(per100.fat), protein: show(per100.protein),
    carbs: show(per100.carbs), fiber: show(per100.fiber),
  };
}
