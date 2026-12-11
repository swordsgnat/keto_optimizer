/**
 * Makes src/raisingKeto.json, the "Raising Keto Meals, by Laura Trueman" that come with the app,
 * from the lists below and the food data in public/data (build that first; see DEVELOPING.md):
 *
 *   node scripts/makeRaisingKeto.mjs
 *
 * The meals are from Laura Trueman's recipes on https://www.raisingketo.com. Only each recipe's
 * name, ingredients, amounts and ratio are listed here, with a link to the recipe: its
 * instructions, text and photos are Laura's, and are only on that site. Amounts are in grams, as
 * in the recipes (in ml for the two foods whose labels are per 100 ml, which weigh about 1 g per
 * ml). Spices, sweeteners and water without a given amount are left out.
 *
 * The recipes' own totals aren't published, so the foods' values are USDA's, or their maker's
 * where USDA doesn't have them. The script prints each meal's ratio next to the recipe's.
 */

import { readFileSync, writeFileSync } from "node:fs";

const SITE = "https://www.raisingketo.com/";
const DATA = new URL("../public/data/", import.meta.url);
const OUTPUT = new URL("../src/raisingKeto.json", import.meta.url);

/** USDA's generic foods: the name to show, and the food's id. */
const GENERIC = {
  almondFlour: ["Almond flour", 2261420],
  apple: ["Apple, peeled", 171689],
  avocado: ["Avocado", 171706],
  bakingChocolate: ["Baking chocolate, unsweetened", 167568],
  bakingPowder: ["Baking powder", 172803],
  beef: ["Ground beef, 80% lean, cooked", 171799],
  blueberries: ["Blueberries", 171711],
  butter: ["Butter, unsalted", 173430],
  butternut: ["Butternut squash, cooked", 169296],
  cannedTomatoes: ["Tomatoes, canned", 170138],
  canolaOil: ["Canola oil", 172336],
  cantaloupe: ["Cantaloupe", 169092],
  carrot: ["Carrots", 170393],
  cauliflower: ["Cauliflower", 169986],
  cauliflowerCooked: ["Cauliflower, cooked", 170397],
  celery: ["Celery", 169988],
  cherryTomatoes: ["Cherry tomatoes", 321360],
  chia: ["Chia seeds", 170554],
  chickenBroth: ["Chicken broth", 171609],
  cilantro: ["Cilantro", 169997],
  cocoa: ["Cocoa powder, unsweetened", 169593],
  coconut: ["Coconut, dried, unsweetened", 170170],
  coconutMilk: ["Coconut milk, canned", 170173],
  coconutOil: ["Coconut oil", 171412],
  cranberries: ["Cranberries", 171722],
  cream: ["Heavy cream", 170859],
  cucumber: ["Cucumber, peeled", 169225],
  egg: ["Egg", 171287],
  eggScrambled: ["Scrambled egg", 172187],
  eggYolk: ["Egg yolk", 172184],
  flaxseed: ["Flaxseed, ground", 169414],
  frozenStrawberries: ["Strawberries, frozen", 168173],
  garlic: ["Garlic", 169230],
  ghee: ["Ghee", 171314],
  greenPepper: ["Green bell pepper", 170427],
  hempSeeds: ["Hemp seeds, hulled", 170148],
  kidneyBeans: ["Kidney beans, canned, drained", 174285],
  limeJuice: ["Lime juice", 168156],
  macadamias: ["Macadamia nuts, dry roasted", 168598],
  mushrooms: ["White mushrooms", 169251],
  oliveOil: ["Olive oil", 171413],
  onion: ["Onion", 170000],
  orange: ["Orange", 169097],
  parmesan: ["Parmesan cheese, grated", 171247],
  peach: ["Peach", 169928],
  peanuts: ["Peanuts, dry roasted", 173806],
  pecans: ["Pecans", 170182],
  puffedRice: ["Puffed rice cereal", 173912],
  pumpkin: ["Pumpkin, canned", 168450],
  pumpkinSeeds: ["Pumpkin seeds", 170556],
  radishes: ["Radishes", 169276],
  raspberries: ["Raspberries", 167755],
  romaine: ["Romaine lettuce", 169247],
  sourCream: ["Sour cream", 171257],
  springOnion: ["Spring onions", 170005],
  strawberries: ["Strawberries", 167762],
  tomatoPaste: ["Tomato paste", 170459],
  turkey: ["Turkey, dark meat, roasted", 174508],
  vanilla: ["Vanilla extract", 173471],
  vinegar: ["White vinegar", 172237],
  water: ["Water", 174158],
  worcestershire: ["Worcestershire sauce", 171610],
  zucchini: ["Zucchini", 169291],
};

/** USDA's products: the name and brand to show, and the product's 14-digit key. */
const BRANDED = {
  angelHair: ["Angel hair noodles", "Miracle Noodle", "00853237003005"],
  catalinaChocolate: ["Dark chocolate cereal", "Catalina Crunch", "00860479001546"],
  cheddar: ["Medium cheddar cheese", "Tillamook", "00072830001014"],
  chickenSausage: ["Chicken & apple sausage", "Aidells", "00764014103484"],
  chocolate90: ["Dark chocolate, 90% cocoa", "Lindt", "00037466042695"],
  chocolateChips: ["Chocolate chips", "Lily's", "00856481003180"],
  coconutFlour: ["Coconut flour", "Bob's Red Mill", "00039978018151"],
  collagen: ["Collagen peptides, unflavored", "Primal Kitchen", "00856769006469"],
  creamCheese: ["Cream cheese, original", "Philadelphia", "00021000612451"],
  fettuccine: ["Fettuccine noodles", "Miracle Noodle", "00853237003012"],
  franks: ["Beef franks", "Hebrew National", "00074956000001"],
  gelatin: ["Gelatin, unflavored", "Knox", "00041000035005"],
  jello: ["Gelatin dessert mix, sugar free", "Jell-O", "00043000201428"],
  ketchup: ["Tomato ketchup", "Heinz", "00013000000741"],
  marshmallowDip: ["Marshmallow dip", "Walden Farms", "00072457323339"],
  marshmallows: ["Marshmallows, classic vanilla", "Max Mallow", "00850361007206"],
  mayonnaise: ["Real mayonnaise", "Kraft", "00021000026326"],
  pepperoni: ["Original pepperoni", "Hormel", "00037600882620"],
  pesto: ["Classic pesto", "Gotham Greens", "00853927003346"],
  sprinkles: ["Rainbow nonpareils", "Wilton", "00070896470515"],
  sunButter: ["Sunflower butter, no sugar added", "SunButter", "00737539193582"],
  syrup: ["Maple syrup, sugar free", "Maple Grove Farms", "00074683005546"],
  tortillas: ["Multigrain mini tortillas", "Mr. Tortilla", "00819753019609"],
  wheyIsolate: ["Whey protein isolate, unflavored", "NOW", "00733739021779"],
  yogurt: ["Vanilla yogurt", "Too Good", "00036632039200"],
};

/**
 * Products USDA doesn't have: values of `per` grams (or ml), from where `text` and `link` say.
 * KetoCal and KetoVie are medical foods.
 */
const LISTED = {
  cakeMix: {
    name: "Devil's food cake mix", brand: "Dixie Carb Counters", per: 11, kcal: 35, fat: 0, protein: 5, carbs: 5, fiber: 1,
    text: "Dixie Diner's label", link: "https://dixiediner.com/",
  },
  ketoCal3: {
    name: "KetoCal 3:1 powder, unflavored", brand: "Nutricia", per: 100, kcal: 711, fat: 68.6, protein: 15.4, carbs: 7.2, fiber: null,
    text: "Nutricia's data sheet", link: "https://myketocal.com/shop/download/KetoCal3.1-Product-Details.pdf",
  },
  ketoCal4: {
    name: "KetoCal 4:1 powder", brand: "Nutricia", per: 100, kcal: 703, fat: 69.2, protein: 14.3, carbs: 8.2, fiber: 5.4,
    text: "Nutricia's data sheet",
    link: "https://www.myketocal.com/wp-content/uploads/2024/03/KetoCal4.1Powder-Product-Details.pdf",
  },
  ketoCocoa: {
    name: "Keto Cocoa with MCT", brand: "Key Nutrients", per: 13.3, kcal: 70, fat: 6, protein: 2, carbs: 3, fiber: null,
    text: "FatSecret's food list, as neither USDA nor the maker has it now",
    link: "https://mobile.fatsecret.com/calories-nutrition/key-nutrients/keto-cocoa-mct-powder",
  },
  ketoVie: {
    name: "KetoVie 4:1, chocolate", brand: "Ajinomoto Cambrooke", basis: "ml", per: 250, kcal: 380, fat: 36, protein: 8.5, carbs: 5, fiber: 4.5,
    text: "Ajinomoto Cambrooke's data sheet",
    link: "https://www.ketovie.com/included/docs/50103US_consumer_datasheet_KetoVie-4-1-Chocolate.pdf",
  },
  tortillaChips: {
    name: "Crunchy chips, multigrain & sea salt", brand: "Mr. Tortilla", per: 28, kcal: 120, fat: 10, protein: 5, carbs: 9, fiber: 6,
    text: "Eat This Much's food list, as USDA doesn't have it",
    link: "https://www.eatthismuch.com/calories/crunchy-multigrain-sea-salt-chips-3313504",
  },
};

/**
 * Foods made in a batch first, each one ingredient of its meals. Its values are its ingredients'
 * added up, per 100 g of them all; baked ones weigh less than that, so theirs are a little low.
 * `recipe`: the page that says how to make it.
 */
const BATCHES = {
  almondBark: { name: "Chocolate almond bark", recipe: "ketocal-3-1-chocolate-almond-bark",
                of: { coconutOil: 90, cocoa: 11, ketoCal3: 15, almondFlour: 90 } },
  blueberryMuffin: { name: "Blueberry muffin", recipe: "blueberry-muffins",
                     of: { bakingPowder: 10, butter: 120, egg: 150, almondFlour: 90, ketoCal3: 110, coconut: 130, blueberries: 100 } },
  brownie: { name: "Chocolate brownie", recipe: "chocolate-frosted-brownies",
             of: { bakingPowder: 1, cocoa: 6, egg: 50, bakingChocolate: 14, butter: 17, coconutOil: 16, flaxseed: 34, macadamias: 45, sourCream: 30 } },
  cauliflowerMash: { name: "Cauliflower mash", recipe: "thanksgiving-meal", of: { cauliflower: 700, onion: 70, garlic: 6, ghee: 110 } },
  chiaPudding: { name: "Chia pudding", recipe: "pumpkin-spice-chia-pudding", of: { coconutMilk: 100, chia: 15 } },
  // 1 package (4.9 oz), 3 oz chocolate, 2 sticks of butter, 4 eggs and 2/3 cup of water
  cupcake: { name: "Chocolate cupcake", recipe: "cupcakes", of: { cakeMix: 139, bakingChocolate: 85, butter: 227, egg: 200, water: 158 } },
  flaxBread: { name: "Flax bread", recipe: "flax-bread-sun-butter",
               of: { almondFlour: 35, flaxseed: 40, bakingPowder: 4, vinegar: 2, egg: 85, coconutOil: 31 } },
  frosting: { name: "Buttercream frosting, 4:1", recipe: "cupcakes", of: { butter: 113, wheyIsolate: 23, water: 50, vanilla: 4 } },
  gravy: { name: "Gravy", recipe: "thanksgiving-meal", of: { chickenBroth: 90, oliveOil: 20, butter: 20, coconutFlour: 2 } },
  pancakes: { name: "Egg yolk pancakes", recipe: "pancakes-with-syrup-fruit", of: { eggYolk: 180, butter: 140, bakingPowder: 2.5 } },
  pumpkinPie: { name: "Pumpkin pie", recipe: "pumpkin-pie", of: { almondFlour: 50, coconutFlour: 6, butter: 40, eggYolk: 30, pumpkin: 75, cream: 30 } },
  sugarCookies: { name: "Sugar cookies", recipe: "candy-corn-sugar-cookies", of: { coconutFlour: 55, egg: 100, coconutOil: 80, butter: 70 } },
};

/**
 * The meals: the recipe's name, its page, its ratio, and its ingredients. Where a recipe leaves
 * the fruit or vegetable open, or lists two versions, this is one of them.
 */
const MEALS = [
  ["Apple Carrot Crumble with Whipped Cream", "apple-carrot-crumble-with-whipped-cream", 2.75,
   { apple: 9.4, carrot: 16.5, ketoCal4: 6.1, collagen: 1.9, coconut: 6.2, pumpkinSeeds: 2, pecans: 1.6, cream: 14.6, butter: 7.2 }],
  ["Blueberry Muffins", "blueberry-muffins", 2.75, { blueberryMuffin: 43.6, strawberries: 8.2, butter: 1.1 }],
  ["Butternut Squash Soup", "butternut-squash-soup", 2.5,
   { butternut: 39.7, springOnion: 2, chickenBroth: 11, cream: 17.4, pumpkinSeeds: 9, parmesan: 2.1, butter: 12.3 }],
  ["Campfire S'Mores", "campfire-smores", 2.75, { marshmallows: 8.1, chocolate90: 4.2, sugarCookies: 19.8, pumpkinSeeds: 6.3, coconutOil: 7.5 }],
  ["Candy Corn Sugar Cookies", "candy-corn-sugar-cookies", 3, { cream: 11.5, orange: 10, collagen: 0.8, sugarCookies: 34 }],
  ["Catalina Crunch Cereal", "catalina-crunch-dark-chocolate-cereal", 3, { catalinaChocolate: 9.7, cream: 24.5, cherryTomatoes: 23.5, coconutOil: 10 }],
  ["Chicken Sausage & Pesto Pasta", "chicken-sausage-pesto-pasta", 2.75,
   { angelHair: 100, chickenSausage: 13.9, pesto: 21.2, oliveOil: 2.6, cucumber: 39, cream: 21.3 }],
  ["Chili", "chili", 2.5,
   { cannedTomatoes: 55, greenPepper: 22, kidneyBeans: 11.2, avocado: 20.1, springOnion: 2, beef: 9.3, sourCream: 13, oliveOil: 3.9, butter: 12.1 }],
  ["Chips & Guacamole", "chips-guacamole", 3,
   { cilantro: 2, limeJuice: 3.6, cherryTomatoes: 8.5, avocado: 28.9, coconutOil: 10, tortillaChips: 16.6 }],
  ["Chocolate Frosted Brownie", "chocolate-frosted-brownies", 3, { brownie: 26.2, frosting: 11.1, cocoa: 1.7, coconutOil: 4.6, sprinkles: 1.5 }],
  ["Cupcakes", "cupcakes", 3, { cupcake: 40, frosting: 19, sprinkles: 2.1, coconutOil: 5.8 }],
  ["Edible Cookie Dough", "edible-cookie-dough", 3, { almondFlour: 15.5, coconut: 3.9, butter: 12.1, chocolateChips: 5.3, sprinkles: 0.5 }],
  ["Everything Bagel Bites", "everything-bagel-bites", 3, { tortillas: 15.9, creamCheese: 24.5, avocado: 32.9, butter: 9.3 }],
  ["Flax Bread & Sun Butter", "flax-bread-sun-butter", 3, { flaxBread: 17.7, sunButter: 2.1, butter: 6, coconutOil: 6.9, cherryTomatoes: 61.5 }],
  ["Frozen Yogurt Raspberry Bars", "frozen-yogurt-raspberry-bars", 2.75,
   { raspberries: 15, yogurt: 10, almondFlour: 10, coconut: 10, butter: 8, chocolateChips: 2.9, macadamias: 3.2 }],
  ["Hot Chocolate with Marshmallows", "hot-chocolate-with-marshmallows", 3, { ketoCocoa: 4.4, marshmallows: 6, collagen: 1.8, cream: 49.4 }],
  ["Hot Dogs & Veggies", "hot-dogs-veggies", 3, { franks: 23.6, cream: 25, zucchini: 38.3, coconutOil: 4.7 }],
  ["Ice Cream Bars", "ice-cream-bars", 3, { yogurt: 37.5, coconutOil: 10.1, cream: 27.3, peach: 10.9 }],
  ["Keto Candy Duo", "keto-candy-duo", 2.5, { jello: 2.1, gelatin: 2.3, chocolateChips: 7.9, coconutOil: 10.7, cream: 24.2, greenPepper: 20 }],
  ["KetoCal 3:1 Chocolate Almond Bark", "ketocal-3-1-chocolate-almond-bark", 2.5, { cream: 18.5, cantaloupe: 8.2, collagen: 2, almondBark: 20.7 }],
  ["KetoVie Chocolate Strawberry Milkshake", "ketovie-chocolate-strawberry-milkshake", 2.75,
   { ketoVie: 81.7, frozenStrawberries: 47.4, collagen: 1.5, coconutOil: 10.4 }],
  ["Mac & Cheese", "mac-cheese", 3, { fettuccine: 148, cream: 23.6, butter: 8.5, cheddar: 12.2, cucumber: 38.8 }],
  ["Pancakes with Syrup & Fruit", "pancakes-with-syrup-fruit", 2.75, { pancakes: 32.7, syrup: 9, peach: 23.7, butter: 3 }],
  ["PB & J", "pb-j", 2.75, { flaxBread: 20.6, sunButter: 4.5, butter: 12.9, strawberries: 24.7 }],
  ["Peanut Coconut Clusters", "peanut-coconut-candy-2", 2.5,
   { peanuts: 11.1, coconutOil: 9, hempSeeds: 2.1, coconut: 7.2, chocolateChips: 4.3, greenPepper: 25 }],
  ["Peppermint Patties", "peppermint-patties", 2.75, { coconut: 19.9, coconutOil: 7.1, collagen: 2.8, syrup: 12.5, chocolateChips: 6.2 }],
  ["Pepperoni & Veggies", "pepperoni-veggies", 3, { pepperoni: 13.8, cream: 37.1, greenPepper: 47.8 }],
  ["Pumpkin Pie", "pumpkin-pie", 3, { pumpkinPie: 32.4, cream: 20.7, pumpkinSeeds: 1.9, chocolateChips: 1.6 }],
  ["Pumpkin Spice Chia Pudding", "pumpkin-spice-chia-pudding", 2.5,
   { chiaPudding: 49.6, pumpkin: 9, chocolateChips: 3.6, pumpkinSeeds: 3.9, collagen: 1.1, cream: 19.2 }],
  ["Rice Krispies Treat", "rice-krispies-treats", 2.5,
   { puffedRice: 4, marshmallowDip: 12.7, collagen: 3.8, coconutOil: 10, butter: 6.2, macadamias: 9 }],
  ["Scrambled Eggs & Radish Home Fries", "eggs-radish-home-fries", 3, { radishes: 50, onion: 5.1, eggScrambled: 24.7, cream: 41.1, canolaOil: 2.2 }],
  ["Shepard's Pie", "shepards-pie", 2.5,
   { beef: 10.5, celery: 15, carrot: 14, mushrooms: 10, cauliflowerCooked: 49, tomatoPaste: 7, butter: 14.4, oliveOil: 7.5, worcestershire: 2.4 }],
  ["Thanksgiving Meal", "thanksgiving-meal", 3, { turkey: 5.7, cauliflowerMash: 34.6, gravy: 10, flaxBread: 7.9, butter: 6.2, cranberries: 15.1 }],
  ["Veggie Tacos", "veggie-tacos", 3,
   { tortillas: 17.8, cheddar: 7.2, avocado: 16.8, sourCream: 11.2, coconutOil: 10.1, canolaOil: 4, romaine: 8, cherryTomatoes: 7, cilantro: 2 }],
  ["Zucchini Fries & Dipping Sauce", "zucchini-fries-dipping-sauce", 2.75,
   { zucchini: 65, eggYolk: 4.5, almondFlour: 6.6, parmesan: 4.4, ketchup: 3, mayonnaise: 14.5, butter: 5.5 }],
];

// ----------------------------------------------------------------------------- the foods' values

const NUTRIENTS = ["kcal", "fat", "protein", "carbs", "fiber"];
const read = (name) => JSON.parse(readFileSync(new URL(name, DATA), "utf8"));
const recipeUrl = (slug) => `${SITE}${slug}/`;
/** A value to 3 significant digits, as in the food data. */
const round = (value) => (value === null ? null : Number(value.toPrecision(3)));
const values = (per100) => Object.fromEntries(NUTRIENTS.map((name) => [name, round(per100[name] ?? null)]));

const generic = new Map(read("generic.json").foods.map((food) => [food[0], food]));

function genericFood([name, id]) {
  const food = generic.get(id);
  if (food === undefined) throw new Error(`USDA's generic foods don't have ${id} (${name})`);
  const [, , dataset, kcal, fat, protein, carbs, fiber, portions] = food;
  return { name, brand: null, basis: "g", per100: values({ kcal, fat, protein, carbs, fiber }), portions, source: { kind: "generic", id, dataset } };
}

function brandedFood([name, brand, key]) {
  const record = read(`barcodes/${key.slice(10, 13)}.json`).items[key];
  if (record === undefined) throw new Error(`USDA's products don't have ${key} (${name})`);
  const [, , basis, kcal, fat, protein, carbs, fiber, serving, servingUnit, household, fdcId, updatedYear, precise] = record;
  return {
    name, brand, basis, per100: values({ kcal, fat, protein, carbs, fiber }),
    portions: serving > 0 && servingUnit === basis ? [[household ?? "1 serving", serving]] : [],
    source: { kind: "usda", key, fdcId, updatedYear: updatedYear ?? null, precise: (precise ?? null) !== null },
  };
}

function listedFood({ name, brand, basis = "g", per, text, link, ...facts }) {
  const per100 = Object.fromEntries(NUTRIENTS.map((nutrient) => [nutrient, facts[nutrient] === null ? null : (100 * facts[nutrient]) / per]));
  return { name, brand, basis, per100: values(per100), portions: per === 100 ? [] : [["1 serving", per]], source: { kind: "other", text, link } };
}

const foods = {
  ...Object.fromEntries(Object.entries(GENERIC).map(([key, food]) => [key, genericFood(food)])),
  ...Object.fromEntries(Object.entries(BRANDED).map(([key, food]) => [key, brandedFood(food)])),
  ...Object.fromEntries(Object.entries(LISTED).map(([key, food]) => [key, listedFood(food)])),
};
for (const [key, { name, recipe, of }] of Object.entries(BATCHES)) {
  const weight = Object.values(of).reduce((total, grams) => total + grams, 0);
  const total = (nutrient) => Object.entries(of).reduce((sum, [food, grams]) => sum + ((foods[food].per100[nutrient] ?? 0) * grams) / 100, 0);
  foods[key] = {
    name, brand: null, basis: "g", per100: values(Object.fromEntries(NUTRIENTS.map((nutrient) => [nutrient, (100 * total(nutrient)) / weight]))),
    portions: [], source: { kind: "other", text: "Worked out from its recipe's ingredients, with USDA's values", link: recipeUrl(recipe) },
  };
}

// ----------------------------------------------------------------------------- the meals

const used = new Set();
const meals = MEALS.map(([name, slug, ratio, ingredients]) => {
  const totals = { kcal: 0, fat: 0, rest: 0 };
  for (const [key, amount] of Object.entries(ingredients)) {
    const { per100 } = foods[key] ?? {};
    if (per100 === undefined) throw new Error(`${name}: no food "${key}"`);
    used.add(key);
    totals.kcal += (per100.kcal * amount) / 100;
    totals.fat += (per100.fat * amount) / 100;
    totals.rest += ((per100.protein + Math.max(0, per100.carbs - (per100.fiber ?? 0))) * amount) / 100;
  }
  console.log(`${(totals.fat / totals.rest).toFixed(2).padStart(5)}:1  (recipe ${ratio}:1)  ${totals.kcal.toFixed(0).padStart(4)} kcal  ${name}`);
  return { id: slug, name, recipe: recipeUrl(slug), ratio, ingredients: Object.entries(ingredients) };
});

const bank = {
  about: "The Raising Keto meals that come with the app. Made by app/scripts/makeRaisingKeto.mjs; change that, not this.",
  title: "Raising Keto Meals, by Laura Trueman",
  author: "Laura Trueman",
  site: SITE,
  foods: Object.fromEntries(Object.entries(foods).filter(([key]) => used.has(key))),
  meals,
};
// one food or meal per line, so that a change shows as one
const lines = (entries) => entries.map((entry) => `    ${entry}`).join(",\n");
const { foods: kept, meals: list, ...head } = bank;
writeFileSync(OUTPUT, `{
${Object.entries(head).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`).join("\n")}
  "foods": {
${lines(Object.entries(kept).map(([key, food]) => `${JSON.stringify(key)}: ${JSON.stringify(food)}`))}
  },
  "meals": [
${lines(list.map((meal) => JSON.stringify(meal)))}
  ]
}
`);
console.log(`${meals.length} meals and ${used.size} foods in src/raisingKeto.json`);
