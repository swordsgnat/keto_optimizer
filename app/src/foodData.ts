/**
 * The app's food data: static files that Food_Data/food_data.py builds into app/public/data/
 * (DEVELOPING.md describes their format). meta.json is read first; generic.json holds foods
 * without barcodes, and barcodes/NNN.json hold branded products by their 14-digit key, so a
 * lookup downloads only one small file.
 */

import { barcodeKeys } from "./barcodes";
import type { Basis, LabelCarbs } from "./nutrition";

export const FORMAT_VERSION = 1;

export interface Meta {
  formatVersion: number;
  built: string;
  sources: Record<string, string>;
  generic: { file: string; fields: string[]; portionFields: string[]; count: number };
  barcodes: {
    dir: string;
    keyLength: number;
    shardStart: number;
    shardEnd: number;
    fields: string[];
    count: number;
    products: number;
    files: number;
    /** All the barcode files' size (missing from data built before it was added). */
    bytes?: number;
  };
}

/** Values per 100 g, or per 100 ml when the basis is "ml". */
export interface Per100 {
  kcal: number;
  fat: number;
  protein: number;
  carbs: number;          // total carbohydrate
  fiber: number | null;   // null: not listed
}

/** A branded product from USDA's Branded Foods, as its label gave it. */
export interface BarcodeProduct extends Per100 {
  name: string;
  brand: string | null;
  basis: Basis;
  serving: number | null;
  servingUnit: string | null;
  household: string | null;          // the serving in household measures, e.g. "1 tbsp"
  fdcId: number;
  updatedYear: number | null;        // when the brand owner last updated the label data
  precise: [srLegacyId: number, names: string[]] | null;   // label zeros replaced by lab values
  /**
   * "available" when the label lists fiber apart from carbohydrate (New Zealand's; the fiber
   * is added to the carbs here); null for US labels, and in data built before it was added.
   */
  labelCarbs: LabelCarbs | null;
}

/** A food without a barcode (SR Legacy, Foundation Foods or FNDDS), per 100 g. */
export interface GenericFood extends Per100 {
  id: number;
  name: string;
  source: "sr" | "foundation" | "fndds";
  portions: [label: string, grams: number][];
}

export interface BarcodeMatch {
  keys: string[];                 // the keys tried; empty if the barcode isn't valid
  key: string | null;             // the key the product was found under
  product: BarcodeProduct | null;
}

/** Reads a file of the data folder (a relative path such as "meta.json"); null if it doesn't exist. */
export type ReadJson = (path: string) => Promise<unknown>;

/** Reading the data folder over HTTP (as the app does), from `base` such as "/data/". */
export function fetchJson(base: string, fetchImpl: typeof fetch = fetch): ReadJson {
  return async (path) => {
    const response = await fetchImpl(base + path);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`couldn't load the food data (${path}: ${response.status})`);
    return response.json();
  };
}

/** A record by field name; records leave out trailing nulls, so a missing field is null. */
function zip(fields: readonly string[], row: readonly unknown[]): Record<string, unknown> {
  return Object.fromEntries(fields.map((field, i) => [field, row[i] ?? null]));
}

export class FoodData {
  readonly meta: Meta;
  private readonly read: ReadJson;
  private readonly shards = new Map<string, Promise<Record<string, unknown[]>>>();
  private genericFoods: Promise<GenericFood[]> | undefined;

  private constructor(meta: Meta, read: ReadJson) {
    this.meta = meta;
    this.read = read;
  }

  static async open(read: ReadJson): Promise<FoodData> {
    const meta = (await read("meta.json")) as Meta | null;
    if (meta === null) throw new Error("the food data is missing; build it with Food_Data/food_data.py");
    if (meta.formatVersion !== FORMAT_VERSION) {
      throw new Error(`the food data is in format ${meta.formatVersion}, but this app reads format ${FORMAT_VERSION}`);
    }
    return new FoodData(meta, read);
  }

  /** The first of a barcode's keys that has a product (an 8-digit code has two to try). */
  async findBarcode(barcode: string): Promise<BarcodeMatch> {
    const keys = barcodeKeys(barcode);
    const { shardStart, shardEnd, fields } = this.meta.barcodes;
    for (const key of keys) {
      const row = (await this.shard(key.slice(shardStart, shardEnd)))[key];
      if (row) return { keys, key, product: zip(fields, row) as unknown as BarcodeProduct };
    }
    return { keys, key: null, product: null };
  }

  private shard(name: string): Promise<Record<string, unknown[]>> {
    let items = this.shards.get(name);
    if (items === undefined) {
      items = this.read(`${this.meta.barcodes.dir}/${name}.json`).then(
        (data) => ((data as { items?: Record<string, unknown[]> } | null)?.items ?? {}),
      );
      items.catch(() => this.shards.delete(name));   // let a failed download be retried
      this.shards.set(name, items);
    }
    return items;
  }

  /** Every generic food, read the first time it's needed (about 2 MB). */
  generic(): Promise<GenericFood[]> {
    if (this.genericFoods === undefined) {
      const { file, fields } = this.meta.generic;
      this.genericFoods = this.read(file).then((data) =>
        ((data as { foods?: unknown[][] } | null)?.foods ?? []).map((row) => zip(fields, row) as unknown as GenericFood),
      );
      this.genericFoods.catch(() => {
        this.genericFoods = undefined;
      });
    }
    return this.genericFoods;
  }
}

const words = new WeakMap<GenericFood, string[]>();

function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

/**
 * Foods whose name has a word starting with each word of the query ("chick bre" finds
 * "Chicken, broilers or fryers, breast, ..."). Names that start with the first word of the
 * query come first, then shorter (usually plainer) names.
 */
export function searchFoods(foods: readonly GenericFood[], query: string, limit = 30): GenericFood[] {
  const terms = wordsOf(query);
  if (terms.length === 0) return [];
  const found: [startsWithFirst: number, length: number, food: GenericFood][] = [];
  for (const food of foods) {
    let name = words.get(food);
    if (name === undefined) {
      name = wordsOf(food.name);
      words.set(food, name);
    }
    if (terms.every((term) => name.some((word) => word.startsWith(term)))) {
      found.push([name[0]?.startsWith(terms[0]) ? 0 : 1, food.name.length, food]);
    }
  }
  found.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].name.localeCompare(b[2].name));
  return found.slice(0, limit).map(([, , food]) => food);
}
