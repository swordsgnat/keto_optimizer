/**
 * A product's USDA values next to Open Food Facts', so the user can pick the one that matches
 * the package. The kitchen check (see DEVELOPING.md) found each source out of date for some
 * products (the morsels: USDA's 2022 label had 8 g carbs per serving, Open Food Facts and the
 * package 9 g), and either can be wrong. The values are compared per serving, as labels print
 * them, and count as different only when they would print differently on a label.
 */
import type { BarcodeProduct } from "./foodData";
import { NUTRIENTS, type Basis, type Nutrient } from "./nutrition";
import { offPer100, type OffProduct } from "./openFoodFacts";

export interface ComparedValue {
  nutrient: Nutrient;
  usda: number | null;   // per the amount compared; null when not listed (fiber)
  off: number | null;
  differs: boolean;
}

export type Comparison =
  | {
      comparable: true;
      basis: Basis;
      /** Open Food Facts doesn't say whether its values are per 100 g or 100 ml, so USDA's basis is used. */
      assumedBasis: boolean;
      amount: number;         // USDA's serving, else Open Food Facts', else 100
      perServing: boolean;    // false when neither gives a serving in the basis's unit
      values: ComparedValue[];
      differing: Nutrient[];
    }
  | { comparable: false; usdaBasis: Basis; offBasis: Basis };

/**
 * An amount per serving as a US label prints it: calories to 5 kcal up to 50 and to 10 above
 * (0 under 5); anything under 0.5 g as 0; fat to 0.5 g under 5 g, everything else to 1 g.
 */
export function labelRounded(nutrient: Nutrient, amount: number): number {
  const nearest = (step: number) => Math.round(amount / step) * step;
  if (nutrient === "kcal") return amount < 5 ? 0 : nearest(amount <= 50 ? 5 : 10);
  if (amount < 0.5) return 0;
  return nearest(nutrient === "fat" && amount < 5 ? 0.5 : 1);
}

/**
 * Whether two amounts per serving would print differently on a label. Amounts that straddle a
 * rounding boundary (0.49 and 0.51 g) need to be at least half a step apart to count.
 */
export function labelsDiffer(nutrient: Nutrient, a: number | null, b: number | null): boolean {
  if (a === null || b === null) {
    const listed = a ?? b;   // one source doesn't list it: different only if the other's isn't 0
    return listed !== null && labelRounded(nutrient, listed) > 0;
  }
  if (labelRounded(nutrient, a) === labelRounded(nutrient, b)) return false;
  const larger = Math.max(a, b);
  const step = nutrient === "kcal" ? (larger <= 50 ? 5 : 10) : nutrient === "fat" && larger < 5 ? 0.5 : 1;
  return Math.abs(a - b) >= step / 2;
}

function servingIn(serving: number | null, unit: string | null, basis: Basis): number | null {
  return serving !== null && serving > 0 && unit === basis ? serving : null;
}

/** USDA's and Open Food Facts' values for the same product; null when Open Food Facts' can't be used. */
export function compareWithOff(usda: BarcodeProduct, off: OffProduct): Comparison | null {
  const offValues = offPer100(off);
  if (offValues === null) return null;
  const basis = off.basis ?? usda.basis;
  if (basis !== usda.basis) return { comparable: false, usdaBasis: usda.basis, offBasis: basis };
  const serving = servingIn(usda.serving, usda.servingUnit, basis) ?? servingIn(off.serving, off.servingUnit, basis);
  const amount = serving ?? 100;
  const per = (value: number | null) => (value === null ? null : (value * amount) / 100);
  const values = NUTRIENTS.map((nutrient): ComparedValue => {
    const [a, b] = [per(usda[nutrient]), per(offValues[nutrient])];
    return { nutrient, usda: a, off: b, differs: labelsDiffer(nutrient, a, b) };
  });
  return {
    comparable: true,
    basis,
    assumedBasis: off.basis === null,
    amount,
    perServing: serving !== null,
    values,
    differing: values.filter((value) => value.differs).map((value) => value.nutrient),
  };
}
