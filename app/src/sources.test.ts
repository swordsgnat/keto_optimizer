/** Tests for sources.ts: barcode lookups, ingredients from each source, and notes about products. */

import { describe, expect, test } from "vitest";
import { typedCandidates } from "./barcodes";
import { FoodData, type BarcodeProduct, type GenericFood } from "./foodData";
import { labelZeroWarning, describeSource, factsLine, fiberAddedNote, fromBarcodeProduct, fromGenericFood, fromLabel,
         fromMyProduct, fromOffProduct, lookUpBarcode, productNotes } from "./sources";
import { readLabel, EMPTY_LABEL } from "./labelEntry";
import type { OffProduct } from "./openFoodFacts";

const FIELDS = ["name", "brand", "basis", "kcal", "fat", "protein", "carbs", "fiber", "serving", "servingUnit",
                "household", "fdcId", "updatedYear", "precise", "labelCarbs"];
const ROWS: Record<string, unknown[]> = {   // as the data build writes them, without trailing nulls
  "00036000291452": ["HEAVY CREAM", "DAIRY", "ml", 340, 36, 2, 3, 0, 15, "ml", "1 Tbsp", 9, 2024],
  "00075810001257": ["ORGANIC TAMARI", "SAN-J", "g", 56, 0, 11.1, 5.6, null, 18, "g", "1 Tbsp", 2580936, 2023],
  "00044100105401": ["HEAVY CREAM", "HOOD", "ml", 333, 33.3, 2.8, 6.7, 0, 15, "ml", "1 tbsp", 2621971, 2023,
                     [170859, ["protein"]]],
  // A New Zealand label: 57.6 g carbohydrate and 10.2 g fiber per 100 g, added up by the data build.
  "09421035970006": ["CERESORGANICS ORGANIC STEEL CUT OATS 800G", "CERESORGANICS", "g", 379, 6.6, 13.2, 67.8, 10.2, 50, "g",
                     null, 2182689, 2021, null, "available"],
};
const product = (key: string) =>
  Object.fromEntries(FIELDS.map((field, i) => [field, ROWS[key][i] ?? null])) as unknown as BarcodeProduct;

async function fixture(): Promise<FoodData> {
  const files: Record<string, unknown> = {
    "meta.json": { formatVersion: 1, built: "2026-12-03", sources: {},
                   generic: { file: "generic.json", fields: [], portionFields: [], count: 0 },
                   barcodes: { dir: "barcodes", keyLength: 14, shardStart: 10, shardEnd: 13, fields: FIELDS, count: 4,
                               products: 4, files: 4 } },
  };
  for (const [key, row] of Object.entries(ROWS)) {
    const path = `barcodes/${key.slice(10, 13)}.json`;
    files[path] = { items: { ...((files[path] as { items?: object })?.items ?? {}), [key]: row } };
  }
  return FoodData.open(async (path) => files[path] ?? null);
}

describe("lookUpBarcode", () => {
  test("found as typed, including without its leading zero", async () => {
    const data = await fixture();
    expect(await lookUpBarcode(data, "036000291452")).toMatchObject({ kind: "found", key: "00036000291452" });
    expect(await lookUpBarcode(data, "36000291452")).toMatchObject({ kind: "found", key: "00036000291452" });
  });

  test("the 10 large digits find the product with digits added", async () => {
    expect(await lookUpBarcode(await fixture(), "3600029145")).toMatchObject({
      kind: "guesses",
      guesses: [{ code: "036000291452", key: "00036000291452", added: "the small first and last digits" }],
    });
  });

  test("missing: as typed, or as the likeliest completion", async () => {
    const data = await fixture();
    expect(await lookUpBarcode(data, "4006381333931")).toEqual({ kind: "missing", key: "04006381333931", guessed: null });
    const best = typedCandidates("1234567890")[0];
    expect(await lookUpBarcode(data, "1234567890")).toEqual({
      kind: "missing", key: `00${best}`, guessed: { code: best, added: "the small first and last digits" },
    });
    expect(await lookUpBarcode(data, "12345")).toEqual({ kind: "invalid" });
  });
});

describe("ingredients from each source", () => {
  test("a USDA product starts at one serving, named in title case", () => {
    expect(fromBarcodeProduct("00036000291452", product("00036000291452"))).toMatchObject({
      name: "Heavy Cream", brand: "Dairy", basis: "ml", amount: 15, portions: [["1 Tbsp", 15]], locked: false, like: 0,
      per100: { kcal: 340, fat: 36, protein: 2, carbs: 3, fiber: 0 },
      source: { kind: "usda", key: "00036000291452", fdcId: 9, updatedYear: 2024, precise: false },
    });
  });

  test("Open Food Facts, generic foods, labels and saved products", () => {
    const off: OffProduct = {
      code: "0020918515960", name: "Organic Capers", brand: "Laurel Hill", basis: null, problem: null, energyMismatch: false,
      labelCarbs: "total",
      values: { kcal: 35.7, fat: 0, protein: 0, carbs: 7.14, fiber: 7.14 }, serving: 28, servingUnit: "g",
      servingText: "1 tbsp (28 g)", lastEdited: "2024-10-30", url: "https://world.openfoodfacts.org/product/0020918515960",
    };
    expect(fromOffProduct("00020918515960", off, "g")).toMatchObject({
      basis: "g", amount: 28, portions: [["1 serving", 28]],
      source: { kind: "off", key: "00020918515960", url: off.url, lastEdited: "2024-10-30" },
    });
    expect(fromOffProduct("00020918515960", off, "ml")).toMatchObject({ basis: "ml", amount: 100, portions: [] });

    const egg: GenericFood = { id: 171287, name: "Egg, whole, raw, fresh", source: "sr", kcal: 143, fat: 9.51, protein: 12.6,
                               carbs: 0.72, fiber: 0, portions: [["1 large", 50]] };
    expect(fromGenericFood(egg, 100)).toMatchObject({ basis: "g", amount: 100, portions: [["1 large", 50]],
                                                      source: { kind: "generic", id: 171287, dataset: "sr" } });

    const form = { ...EMPTY_LABEL, name: " Cheddar ", brand: " ", serving: "28", fat: "9", protein: "7", carbs: "<1" };
    expect(fromLabel(form.name, form.brand, readLabel(form), "00012345678905")).toMatchObject({
      name: "Cheddar", brand: null, basis: "g", amount: 28, source: { kind: "label", key: "00012345678905" },
    });

    expect(fromMyProduct("00012345678905", { name: "Skyr", brand: "Siggi's", basis: "g", serving: 170, saved: "2026-12-03",
                                             per100: { kcal: 76, fat: 2.4, protein: 10.6, carbs: 4.7, fiber: 0 } }))
      .toMatchObject({ name: "Skyr", amount: 170, portions: [["1 serving", 170]], source: { kind: "label", key: "00012345678905" } });
  });
});

test("where values came from", () => {
  expect(describeSource({ kind: "usda", key: "k", fdcId: 9, updatedYear: 2024, precise: false }))
    .toEqual({ text: "USDA Branded Foods, label data from 2024", link: "https://fdc.nal.usda.gov/food-details/9/nutrients" });
  expect(describeSource({ kind: "usda", key: "k", fdcId: 9, updatedYear: 2024, precise: true }).text)
    .toBe("USDA Branded Foods, label data from 2024; zeros on the label filled in from USDA's lab values");
  expect(describeSource({ kind: "usda", key: "k", fdcId: 9, updatedYear: null, precise: true,
                          lab: { id: 167747, name: "Lemon juice, raw" } }).text)
    .toBe(`USDA Branded Foods; zeros on the label filled in from USDA's lab values for "Lemon juice, raw"`);
  expect(describeSource({ kind: "generic", id: 5, dataset: "fndds" }).text).toBe("USDA survey foods (FNDDS)");
  expect(describeSource({ kind: "off", key: "k", url: "u", lastEdited: null })).toEqual({ text: "Open Food Facts", link: "u" });
  expect(describeSource({ kind: "off", key: "k", url: "u", lastEdited: "2024-10-30" }).text).toBe("Open Food Facts, last edited 30\u00a0Oct\u00a02024");
  expect(describeSource({ kind: "label", key: null }).text).toBe("Entered from the label");
  expect(describeSource({ kind: "label", key: "k" }).text).toBe("From your package, saved on this device");
});

test("nutrition facts for an amount", () => {
  expect(factsLine(product("00036000291452"), 15)).toBe("51 kcal · fat 5.4 g · protein 0.3 g · carbs 0.4 g");
  expect(factsLine({ kcal: 23, fat: 0.39, protein: 2.86, carbs: 3.63, fiber: 2.2 }, 100))
    .toBe("23 kcal · fat 0.4 g · protein 2.9 g · carbs 3.6 g · fiber 2.2 g (net carbs 1.4 g)");
});

test("notes about label zeros", () => {
  expect(productNotes(product("00075810001257"))).toEqual([
    "The label rounds under 0.5 g per serving down to 0, so the zero fat could each really be up to 2.8 g per 100 g."]);
  expect(productNotes(product("00044100105401"), "Cream, fluid, heavy whipping")).toEqual([
    "The label rounds protein down to 0; these values are USDA's lab measurements for \"Cream, fluid, heavy whipping\"."]);
  expect(productNotes(product("00036000291452"))).toEqual([]);
});

test("fiber added to the carbs from a label that lists it apart is pointed out", async () => {
  const oats = (await (await fixture()).findBarcode("9421035970006")).product!;
  expect(oats.labelCarbs).toBe("available");
  expect((await (await fixture()).findBarcode("036000291452")).product!.labelCarbs).toBeNull();   // left out: null
  expect(productNotes(oats)).toEqual(["Its label, from New Zealand, lists fiber apart from carbohydrate. Here the fiber is "
    + "added to the carbs, as US labels count them, so the label's carbohydrate is the net carbs."]);
  const biscuits = { kcal: 362, fat: 2, protein: 12, carbs: 79, fiber: 10 };
  expect(fiberAddedNote(biscuits, "available", "off")).toMatch(/^Its barcode is from outside the US and Canada, where labels/);
  expect(fiberAddedNote(biscuits, "available", "off", true)).toMatch(/^Open Food Facts' carbs include its fiber/);
  expect([fiberAddedNote(biscuits, "total", "off"), fiberAddedNote({ ...biscuits, fiber: null }, "available", "usda"),
          fiberAddedNote(biscuits, null, "usda")]).toEqual([null, null, null]);
});

test("a light warning when label zeros could add up", () => {
  const tamari = fromBarcodeProduct("00075810001257", product("00075810001257"));
  expect(labelZeroWarning(tamari)).toBeNull();   // one serving: at most 0.5 g hidden
  expect(labelZeroWarning({ ...tamari, amount: 54 })).toBe(
    "The label shows 0 g fat per serving, which can mean up to 0.5 g each: up to 1.5 g at this amount.");
  expect(labelZeroWarning({ ...fromBarcodeProduct("00044100105401", product("00044100105401")), amount: 200 })).toBeNull();
});
