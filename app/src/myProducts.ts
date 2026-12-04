/**
 * Products the user entered or corrected from their own package ("edit to match my
 * package"), kept on the device by barcode key. A lookup finds these first: USDA's label
 * data can be years old (the kitchen check's grits), or wrong (its Siggi's skyr).
 */

import type { Per100 } from "./foodData";
import { localDate } from "./format";
import type { Basis, LabelCarbs } from "./nutrition";

export interface MyProduct {
  name: string;
  brand: string | null;
  basis: Basis;
  per100: Per100;
  serving: number | null;
  saved: string;   // date on the device's calendar, YYYY-MM-DD
  /** How its label counts carbohydrate, to show it that way when edited (missing before 4 Dec 2026: "total"). */
  labelCarbs?: LabelCarbs;
}

const STORAGE_KEY = "keto-balance/products/v1";

type Store = Pick<Storage, "getItem" | "setItem">;

export function loadMyProducts(storage: Store): Record<string, MyProduct> {
  try {
    const products: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "{}");
    return typeof products === "object" && products !== null && !Array.isArray(products)
      ? (products as Record<string, MyProduct>)
      : {};
  } catch {
    return {};
  }
}

/** The user's version of the first of `keys` they saved one for. */
export function findMyProduct(storage: Store, keys: readonly string[]): [key: string, product: MyProduct] | null {
  const products = loadMyProducts(storage);
  for (const key of keys) {
    if (Object.hasOwn(products, key)) return [key, products[key]];
  }
  return null;
}

export function saveMyProduct(storage: Store, key: string, product: Omit<MyProduct, "saved">, today = new Date()): void {
  const products = loadMyProducts(storage);
  products[key] = { ...product, saved: localDate(today) };
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(products));
  } catch {
    // storage full or turned off: the product just isn't remembered
  }
}
