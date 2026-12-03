/**
 * Open Food Facts, the fallback for barcodes that aren't in the USDA data (6 of 25 kitchen
 * products weren't, and it had 4 of them). What the kitchen check found about it (see
 * CLAUDE.md) shapes this module:
 *   - Its "_100g" fields mean per 100 ml for liquids; the basis comes from
 *     product_quantity_unit or serving_quantity_unit, and is unknown (ask) without them.
 *   - Entries can be inconsistent (per-serving numbers in the per-100 g fields), which the
 *     energy check catches; the app should then ask the user to check the label.
 *   - It answers HTTP 404 for a product it doesn't have.
 * Its data is under the Open Database License: the app must credit it (see CLAUDE.md).
 */

import { offCode } from "./barcodes";
import type { Per100 } from "./foodData";
import { checkValues, cleanFiber, energyMismatch, type Basis, type Values } from "./nutrition";

export const OFF_API = "https://world.openfoodfacts.org/api/v2/product/";
export const OFF_PAGE = "https://world.openfoodfacts.org/product/";
const FIELDS = ["code", "product_name", "brands", "quantity", "product_quantity_unit", "serving_size",
                "serving_quantity", "serving_quantity_unit", "nutriments", "last_modified_t"];
const KJ_PER_KCAL = 4.184;

export interface OffProduct {
  code: string;
  name: string | null;
  brand: string | null;
  /** What the values are per (100 g or 100 ml); null when Open Food Facts doesn't say. */
  basis: Basis | null;
  /** Per 100 of the basis, cleaned like the USDA data (see nutrition.checkValues). */
  values: Values;
  /** Why the values can't be used as they are, or null. */
  problem: string | null;
  /** The values don't add up (energy far from the 9-4-4 estimate): ask the user to check the label. */
  energyMismatch: boolean;
  serving: number | null;
  servingUnit: Basis | null;
  servingText: string | null;   // as Open Food Facts writes it, such as "0.75 cup (170 g)"
  lastEdited: string | null;    // date of the entry's last edit, YYYY-MM-DD
  url: string;                  // the product's page, to credit Open Food Facts and to check it
}

function finite(value: unknown): number | null {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function unit(value: unknown): Basis | null {
  const name = typeof value === "string" ? value.trim().toLowerCase() : "";
  return name === "g" || name === "ml" ? name : null;
}

/** The product's values per 100 of its basis; null when they can't be used (see `problem`). */
export function offPer100(product: OffProduct): Per100 | null {
  if (product.problem !== null) return null;
  const { kcal, fat, protein, carbs, fiber } = product.values;
  return { kcal: kcal!, fat: fat!, protein: protein!, carbs: carbs!, fiber };   // checkValues filled them in
}

/** An API v2 product response as an OffProduct; null when Open Food Facts doesn't have the product. */
export function parseOffProduct(response: unknown): OffProduct | null {
  const body = response as { status?: unknown; code?: unknown; product?: Record<string, unknown> } | null;
  if (body?.status !== 1 || typeof body.product !== "object" || body.product === null) return null;
  const product = body.product;
  const n = (product.nutriments ?? {}) as Record<string, unknown>;
  const kj = finite(n["energy-kj_100g"]) ?? finite(n.energy_100g);   // energy_100g is in kJ
  const values: Values = {
    kcal: finite(n["energy-kcal_100g"]) ?? (kj === null ? null : kj / KJ_PER_KCAL),
    fat: finite(n.fat_100g),
    protein: finite(n.proteins_100g),
    carbs: finite(n.carbohydrates_100g),
    fiber: finite(n.fiber_100g),
  };
  const basis = unit(product.product_quantity_unit) ?? unit(product.serving_quantity_unit);
  const [problem] = Object.values(values).every((value) => value === null)
    ? ["no nutrition facts"]
    : checkValues(values, basis ?? "g");
  if (problem === null) cleanFiber(values);
  const code = text(product.code) ?? String(body.code ?? "");
  const edited = finite(product.last_modified_t);
  return {
    code,
    name: text(product.product_name),
    brand: text(product.brands)?.split(",")[0].trim() ?? null,
    basis,
    values,
    problem,
    energyMismatch: problem === null && energyMismatch(values),
    serving: finite(product.serving_quantity),
    servingUnit: unit(product.serving_quantity_unit),
    servingText: text(product.serving_size),
    lastEdited: edited === null ? null : new Date(edited * 1000).toISOString().slice(0, 10),
    url: OFF_PAGE + code,
  };
}

/**
 * Look a 14-digit key up in Open Food Facts; null if it doesn't have the product.
 * Throws when Open Food Facts can't be reached. This sends the barcode to Open Food Facts,
 * which the app's privacy note must say.
 */
export async function fetchOffProduct(key: string, fetchImpl: typeof fetch = fetch): Promise<OffProduct | null> {
  const response = await fetchImpl(`${OFF_API}${offCode(key)}.json?fields=${FIELDS.join(",")}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Open Food Facts answered ${response.status}`);
  return parseOffProduct(await response.json());
}
