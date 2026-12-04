/** Tests for myProducts.ts: products saved for a barcode, found by any of its keys. */

import { expect, test } from "vitest";
import { findMyProduct, loadMyProducts, saveMyProduct } from "./myProducts";

function storage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), items };
}

const SKYR = { name: "Skyr", brand: "Siggi's", basis: "g" as const, serving: 170,
               per100: { kcal: 76, fat: 2.4, protein: 10.6, carbs: 4.7, fiber: 0 } };

test("saved products are found by any of a barcode's keys, first key first", () => {
  const store = storage();
  expect(findMyProduct(store, ["00898248001640"])).toBeNull();
  saveMyProduct(store, "00898248001640", SKYR, new Date("2026-12-03T12:00:00Z"));
  saveMyProduct(store, "00000001234565", { ...SKYR, name: "Other" }, new Date("2026-12-03T12:00:00Z"));
  expect(findMyProduct(store, ["00000000000000", "00898248001640"])).toEqual(["00898248001640", { ...SKYR, saved: "2026-12-03" }]);
  expect(findMyProduct(store, ["00000001234565", "00898248001640"])![1].name).toBe("Other");
  saveMyProduct(store, "00898248001640", { ...SKYR, serving: 150, labelCarbs: "available" }, new Date("2026-12-04T12:00:00Z"));
  expect(loadMyProducts(store)["00898248001640"]).toMatchObject({ serving: 150, saved: "2026-12-04", labelCarbs: "available" });
});

test("damaged storage reads as no products", () => {
  const store = storage();
  store.items.set("keto-balance/products/v1", "[1, 2]");
  expect(loadMyProducts(store)).toEqual({});
  store.items.set("keto-balance/products/v1", "{oops");
  expect(loadMyProducts(store)).toEqual({});
  expect(findMyProduct(store, ["toString", "constructor"])).toBeNull();
});
