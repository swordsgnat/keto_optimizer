/**
 * Tests for foodData.ts and openFoodFacts.ts. The food data is a small folder in the format
 * food_data.write_output produces; the Open Food Facts answers are shaped like the real
 * ones seen in the kitchen check (see DEVELOPING.md).
 */

import { describe, expect, test, vi } from "vitest";
import { fetchJson, FoodData, searchFoods, type GenericFood } from "./foodData";
import { fetchOffProduct, offTotalCarbs, parseOffProduct } from "./openFoodFacts";

const FIELDS = ["name", "brand", "basis", "kcal", "fat", "protein", "carbs", "fiber", "serving", "servingUnit",
                "household", "fdcId", "updatedYear", "precise", "labelCarbs"];
const CREAM = ["HEAVY CREAM", "DAIRY", "ml", 340, 36, 2, 3, 0, 15, "ml", "1 Tbsp", 9, 2024];   // trailing nulls left out
const OTHER = ["UPC-E PRODUCT", null, "g", 100, 5, 5, 5, null, 30, "g", null, 6, 2021, null];

const FILES: Record<string, unknown> = {
  "meta.json": {
    formatVersion: 1, built: "2026-12-03", sources: { branded: "2026-10-29" },
    generic: { file: "generic.json", fields: ["id", "name", "source", "kcal", "fat", "protein", "carbs", "fiber", "portions"],
               portionFields: ["label", "grams"], count: 3 },
    barcodes: { dir: "barcodes", keyLength: 14, shardStart: 10, shardEnd: 13, fields: FIELDS, count: 2, products: 2, files: 2 },
  },
  "barcodes/145.json": { items: { "00036000291452": CREAM } },
  "barcodes/006.json": { items: { "00012345000065": OTHER } },
  "generic.json": { foods: [
    [173430, "Butter, without salt", "sr", 717, 81.1, 0.85, 0.06, 0, [["1 tbsp", 14.2]]],
    [171477, "Chicken, broilers or fryers, breast, meat only, cooked, roasted", "sr", 165, 3.57, 31, 0, 0, []],
    [2705964, "Chicken breast, baked", "fndds", 166, 3.6, 31.2, 0, 0, [["1 oz", 28]]],
  ] },
};

function readFixture() {
  return vi.fn(async (path: string) => FILES[path] ?? null);
}

describe("FoodData", () => {
  test("finds a product by its barcode, also with its leading zero dropped", async () => {
    const data = await FoodData.open(readFixture());
    const match = await data.findBarcode("36000291452");   // leading zero dropped
    expect(match.key).toBe("00036000291452");
    expect(match.product).toMatchObject({ name: "HEAVY CREAM", brand: "DAIRY", basis: "ml", fat: 36, serving: 15,
                                          household: "1 Tbsp", updatedYear: 2024, precise: null, labelCarbs: null });
  });

  test("an 8-digit code tries EAN-8, then UPC-E", async () => {
    const match = await (await FoodData.open(readFixture())).findBarcode("01234565");
    expect(match.keys).toEqual(["00000001234565", "00012345000065"]);
    expect([match.key, match.product?.name]).toEqual(["00012345000065", "UPC-E PRODUCT"]);
  });

  test("invalid, missing, and a missing file", async () => {
    const data = await FoodData.open(readFixture());
    expect(await data.findBarcode("036000291453")).toEqual({ keys: [], key: null, product: null });
    expect(await data.findBarcode("4006381333931"))
      .toEqual({ keys: ["04006381333931"], key: null, product: null });   // its file doesn't exist
  });

  test("each file is read once", async () => {
    const read = readFixture();
    const data = await FoodData.open(read);
    await data.findBarcode("036000291452");
    await data.findBarcode("036000291452");
    expect(read.mock.calls.map(([path]) => path)).toEqual(["meta.json", "barcodes/145.json"]);
  });

  test("an unknown format is refused", async () => {
    const read = vi.fn(async () => ({ formatVersion: 2 }));
    await expect(FoodData.open(read)).rejects.toThrow("format 2");
  });

  test("generic foods and search", async () => {
    const foods = await (await FoodData.open(readFixture())).generic();
    expect(foods[0]).toMatchObject({ id: 173430, name: "Butter, without salt", source: "sr", portions: [["1 tbsp", 14.2]] });
    const names = (query: string) => searchFoods(foods, query).map((food: GenericFood) => food.name);
    expect(names("chick bre")).toEqual(["Chicken breast, baked",
                                        "Chicken, broilers or fryers, breast, meat only, cooked, roasted"]);
    expect(names("BUTTER")).toEqual(["Butter, without salt"]);
    expect(names("salt")).toEqual(["Butter, without salt"]);
    expect(names("  ")).toEqual([]);
    expect(names("tofu")).toEqual([]);
  });

  test("over HTTP, a 404 means the file doesn't exist", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith("meta.json") ? Response.json(FILES["meta.json"]) : new Response("", { status: 404 }));
    const read = fetchJson("/data/", fetchImpl as typeof fetch);
    expect(await read("barcodes/999.json")).toBeNull();
    expect(fetchImpl).toHaveBeenCalledWith("/data/barcodes/999.json");
    expect((await read("meta.json") as { formatVersion: number }).formatVersion).toBe(1);
  });
});

describe("Open Food Facts", () => {
  const product = (fields: Record<string, unknown>) => ({ code: fields.code ?? "0000000000000", status: 1,
                                                          product: { code: fields.code ?? "0000000000000", ...fields } });

  test("a product with a weight basis", () => {
    const found = parseOffProduct(product({
      code: "0020918515960", product_name: "Organic Capers", brands: "Laurel Hill, Other", product_quantity_unit: "g",
      serving_size: "1 tbsp (28 g)", serving_quantity: 28, serving_quantity_unit: "g", last_modified_t: 1730246400,
      nutriments: { "energy-kcal_100g": 35.7, fat_100g: 0, proteins_100g: 0, carbohydrates_100g: 7.14, fiber_100g: 7.14 },
    }))!;
    expect(found).toMatchObject({ name: "Organic Capers", brand: "Laurel Hill", basis: "g", problem: null,
                                  energyMismatch: false, serving: 28, servingUnit: "g", lastEdited: "2024-10-30",
                                  url: "https://world.openfoodfacts.org/product/0020918515960" });
    expect(found.values).toEqual({ kcal: 35.7, fat: 0, protein: 0, carbs: 7.14, fiber: 7.14 });
  });

  test("a liquid is per 100 ml, and without units the basis is unknown", () => {
    const milk = parseOffProduct(product({ product_quantity_unit: "ml",
      nutriments: { "energy-kcal_100g": 62.5, fat_100g: 3.33, proteins_100g: 3.33, carbohydrates_100g: 5 } }))!;
    expect(milk.basis).toBe("ml");
    const syrup = parseOffProduct(product({ nutriments: { "energy-kcal_100g": 366.7, fat_100g: 0, proteins_100g: 0,
                                                          carbohydrates_100g: 90 } }))!;
    expect([syrup.basis, syrup.problem]).toEqual([null, null]);
  });

  test("values that don't add up are flagged", () => {
    const skyr = parseOffProduct(product({ product_quantity_unit: "g", serving_quantity: 170,
      nutriments: { "energy-kcal_100g": 100, fat_100g: 7, proteins_100g: 18, carbohydrates_100g: 8, fiber_100g: 0 } }))!;
    expect([skyr.problem, skyr.energyMismatch]).toEqual([null, true]);
  });

  test("labels from outside the US and Canada list fiber apart: it's added to the carbs", () => {
    // Wheat biscuits with a UK label (a made-up UK barcode): carbohydrate 69 g and fibre 10 g per 100 g.
    const biscuits = parseOffProduct(product({ code: "5010029000061", product_quantity_unit: "g",
      nutriments: { "energy-kcal_100g": 362, fat_100g: 2, proteins_100g: 12, carbohydrates_100g: 69, fiber_100g: 10 } }))!;
    expect(biscuits.labelCarbs).toBe("available");
    expect(biscuits.values).toMatchObject({ carbs: 79, fiber: 10 });
    expect([biscuits.problem, biscuits.energyMismatch]).toEqual([null, false]);
  });

  test("a US entry's carbohydrates are the label's total, unless its total shows they leave fiber out", () => {
    // Rolled oats from the sample of Open Food Facts entries: 67.5 g total carbohydrate, 10 g fiber.
    const oats = (nutriments: Record<string, number>) => parseOffProduct(product({ code: "0196633951977",
      product_quantity_unit: "g", nutriments: { "energy-kcal_100g": 375, fat_100g: 6.25, proteins_100g: 12.5, ...nutriments } }))!;
    expect(oats({ carbohydrates_100g: 67.5, fiber_100g: 10 })).toMatchObject({ labelCarbs: "total", values: { carbs: 67.5 } });
    expect(oats({ carbohydrates_100g: 58, "carbohydrates-total_100g": 67.5, fiber_100g: 10 }).values.carbs).toBe(67.5);
    expect(oats({ carbohydrates_100g: 67.5, "carbohydrates-total_100g": 27, fiber_100g: 10 }).values.carbs).toBe(67.5);   // per serving
    expect(oats({ "carbohydrates-total_100g": 67.5, fiber_100g: 10 }).values.carbs).toBe(67.5);
    expect(offTotalCarbs(58, 67.5, 10, "available")).toBe(67.5);   // the total agrees with the fiber added
    expect(offTotalCarbs(5, null, null, "available")).toBe(5);      // no fiber listed: nothing to add
  });

  test("energy in kilojoules only, numbers as text, and no nutrition facts", () => {
    const found = parseOffProduct(product({ nutriments: { energy_100g: "418.4", fat_100g: "0", proteins_100g: 0,
                                                          carbohydrates_100g: 25 } }))!;
    expect(found.values.kcal).toBeCloseTo(100, 9);
    expect(found.values.fat).toBe(0);
    expect(parseOffProduct(product({ product_name: "Mystery" }))!.problem).toBe("no nutrition facts");
  });

  test("not found", async () => {
    expect(parseOffProduct({ status: 0, status_verbose: "product not found" })).toBeNull();
    const fetchImpl = vi.fn(async (_url: string | URL | Request) => new Response(JSON.stringify({ status: 0 }), { status: 404 }));
    expect(await fetchOffProduct("00036800015098", fetchImpl as unknown as typeof fetch)).toBeNull();
    expect(String(fetchImpl.mock.calls[0][0])).toMatch(/^https:\/\/world\.openfoodfacts\.org\/api\/v2\/product\/0036800015098\.json\?fields=/);
  });
});
