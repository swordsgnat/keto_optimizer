/**
 * End-to-end check of the meal builder in headless Edge: barcodes (scanned with a fake camera,
 * typed, with digits missing, saved from a package), Open Food Facts for barcodes USDA doesn't
 * have and for comparing (answered by the check itself, so nothing is sent), food search,
 * label entry, Balance with its options and explanations, what's shown as out of date, and keeping
 * meals on the device. Each main screen is also checked for accessibility with axe-core (WCAG 2.2 A
 * and AA, and its best practices; in dark and light colors), and keyboard use is checked near the
 * end: where the focus goes when what had it closes or goes away. All of that is on a phone's
 * screen; then it checks the computer's, with both sides next to each other, and the colors. Last,
 * it opens the open-source licenses page the footer links to. It saves a screenshot of each step
 * in the output folder, and what axe found in accessibility.json.
 *
 * Build the food data and the app, serve it (in app/: npm run build, then npm run preview),
 * then run:
 *   node app/scripts/browserCheck.mjs http://localhost:4173/ <output folder> [--off] [--browser <path>]
 * --off also looks a product up on the real Open Food Facts (this sends its barcode there).
 * The products are from the kitchen check (see DEVELOPING.md), so they must be in the built data.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { checkAccessibility, describeProblems, HELPERS, launch, writeBarcodeVideo } from "./cdp.mjs";

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const CAMERA_CODE = "0073731004159";   // Mission soft taco tortillas (UPC-A 073731004159), as EAN-13
const [, , url, outDir, ...flags] = process.argv;
if (!url || !outDir) {
  console.error("usage: node browserCheck.mjs <app url> <output folder> [--off] [--browser <path>]");
  process.exit(2);
}
const withOff = flags.includes("--off");
const browserAt = flags.indexOf("--browser");
// The fake camera shows a barcode, and camera permission is granted without asking.
mkdirSync(outDir, { recursive: true });
const video = path.resolve(outDir, "barcode.y4m");
writeBarcodeVideo(video, CAMERA_CODE);
const b = await launch(browserAt >= 0 ? flags[browserAt + 1] : EDGE, outDir, {
  args: ["--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${video}`, "--use-fake-ui-for-media-stream"],
});
const results = [];
const check = async (name, expression) => {
  let ok = false, detail = "";
  try { ok = await b.evaluate(`Promise.resolve(${expression}).then(Boolean)`); } catch (error) { detail = error.message; }
  results.push(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  return ok;
};
const step = async (name, fn) => {
  try { await fn(); } catch (error) { results.push(`FAIL  ${name}: ${error.message}`); throw error; }
};
const text = (selector) => `(document.querySelector(${JSON.stringify(selector)})?.textContent ?? "").replace(/\\s+/g, " ").trim()`;
const helpers = async () => b.evaluate(HELPERS);
/** Waits until React has shown what the last click changed. */
const settled = () => b.evaluate("new Promise((done) => setTimeout(done, 50))");
/** Shows one side of the meal, on the phone's screen: "Your meal" or "Balanced". */
const showSide = async (name) => {
  await b.evaluate(`$click(".side-tab", ${JSON.stringify(name)})`);
  await settled();
};
const ingredient = (name) => `$all(".ingredient").find((li) => li.textContent.includes(${JSON.stringify(name)}))`;
const balancedLine = (name) => `$all("#side-balanced .line").find((li) => li.textContent.includes(${JSON.stringify(name)}))`;
/** The number in an amount on the balanced side ("58 ml"). */
const balancedAmount = (name) => `parseFloat(${balancedLine(name)}.querySelector("strong").textContent)`;
const answered = "document.querySelector('#side-balanced .line, #side-balanced .problem') && !document.querySelector('.out-of-date')";
/** Presses Balance and waits for its answer (on the phone's screen, this shows the balanced side). */
const balance = async () => {
  await b.evaluate(`$click("button.balance")`);
  await b.waitFor(answered, "Balance's answer", 30000);
};
const closePopup = async () => {
  await b.evaluate(`$click("dialog[open] .close")`);
  await b.waitFor("!document.querySelector('dialog[open]')", "the popup to close");
};
const openBalanceOptions = async () => {
  await b.evaluate(`$click(".balance-more")`);
  await b.waitFor("document.querySelector('.balance-popup')", "Balance's options");
};
const openOptions = async (name) => {
  await b.evaluate(`${ingredient(name)}.querySelector(".more").click(); true`);
  await b.waitFor("document.querySelector('.ingredient-popup')", `${name}'s options`);
};
/** Picks one of the six options for an ingredient, such as "Fix". */
const setOption = async (name, option) => {
  await openOptions(name);
  await b.evaluate(`$click(".options .tile", ${JSON.stringify(option)})`);
  await settled();
  await closePopup();
};
const accessibility = [];   // what axe found on each screen, for accessibility.json
/** Checks the screen as it is now with axe-core (cdp.mjs's checkAccessibility), or only the part `within`. */
const accessible = async (screen, within) => {
  const { problems, toCheck } = await checkAccessibility(b, within);
  accessibility.push({ screen, problems, toCheck });
  results.push(`${problems.length === 0 ? "PASS" : "FAIL"}  accessibility: ${screen}`
               + `${problems.length ? `  (${describeProblems(problems)})` : ""}`
               + `${toCheck.length ? `  [axe couldn't decide, check by eye: ${describeProblems(toCheck)}]` : ""}`);
};

try {
  await b.navigate(url);
  await b.evaluate("localStorage.clear(); true");
  await b.navigate(url);
  await helpers();
  await b.waitFor("document.querySelector('h1')", "the app");
  await b.shot("01-empty");
  await check("empty meal says to add ingredients", `${text("#side-meal .side-message")}.includes("Add the foods in your meal") && document.querySelector("button.balance").disabled`);
  await check("no goal is marked on either bar yet", "document.querySelector('.goal-mark') === null");
  await accessible("the empty meal");

  await step("camera scanning", async () => {
    await b.evaluate(`$click("button", "Add an ingredient")`);
    await b.waitFor("document.querySelector('dialog[open]')", "the add sheet");
    await b.waitFor(`!$text("button", "Scan with the camera").disabled`, "food data loaded");
    await b.evaluate(`$click("button", "Scan with the camera")`);
    await b.waitFor(`${text(".product h3")} === "Soft Taco Flour Tortillas"`, "the scanned product", 30000);
  });
  await check("the scanned code is shown as printed", `document.querySelector("#barcode-digits").value === "073731004159"`);
  await check("the camera is off once a code is found", "!document.querySelector('.camera video')");
  await b.shot("01b-scanned", { full: false });
  await b.evaluate(`$click(".close")`);
  await b.waitFor("!document.querySelector('dialog[open]')", "the sheet to close");

  await step("USDA barcode", async () => {
    await b.evaluate(`$click("button", "Add an ingredient")`);
    await b.waitFor("document.querySelector('dialog[open]')", "the add sheet");
    await b.waitFor("!document.querySelector('.inline-form button[type=submit]')?.disabled || document.querySelector('#barcode-digits')", "barcode form");
    await b.evaluate(`$type("#barcode-digits", "044100105401")`);
    await b.waitFor("!document.querySelector('.inline-form button[type=submit]').disabled", "food data loaded");
    await b.evaluate(`$click(".inline-form button[type=submit]")`);
    await b.waitFor(`${text(".product h3")} === "Heavy Cream"`, "the heavy cream card");
    await b.waitFor(`${text(".product")}.includes("Cream, fluid, heavy whipping")`, "the lab food's name");
  });
  await check("card shows per serving as printed", `${text(".product .facts")}.includes("Per serving (15 ml, 1 tbsp)")`);
  await check("card shows the source year", `${text(".product")}.includes("label data from 2023")`);
  await check("card shows the 12 printed digits", `${text(".product")}.includes("Barcode 044100105401")`);
  await b.shot("02-usda-card", { full: false });
  await accessible("a product's card");

  // Open Food Facts: the check answers the requests itself, so nothing is sent (with --off, all
  // but those for these products). Its heavy cream has the label's 0 g carbs, where USDA's has
  // 1 g per tablespoon; the other products aren't in USDA's data. The wheat biscuits have a
  // made-up UK barcode and a UK label's values, with fiber apart from carbohydrate.
  const OFF_PRODUCTS = {
    "0044100105401": { product_name: "Heavy Cream", brands: "Hood", product_quantity_unit: "ml",
      serving_size: "1 tbsp (15 ml)", serving_quantity: "15", serving_quantity_unit: "ml", last_modified_t: 1735689600,
      nutriments: { "energy-kcal_100g": 333, fat_100g: 33.3, proteins_100g: 0, carbohydrates_100g: 0, fiber_100g: 0 } },
    "0857894000506": { product_name: "Hot Sauce", brands: "Test answer", product_quantity_unit: "g",
      serving_size: "1 tsp (5 g)", serving_quantity: "5", serving_quantity_unit: "g", last_modified_t: 1735689600,
      nutriments: { "energy-kcal_100g": 20, fat_100g: 0.5, proteins_100g: 1, carbohydrates_100g: 3, fiber_100g: 1 } },
    "0801152841325": null,   // not there either
    "5010029000061": { product_name: "Wheat Biscuits", brands: "Test answer", product_quantity_unit: "g",
      serving_size: "2 biscuits (37.5 g)", serving_quantity: "37.5", serving_quantity_unit: "g", last_modified_t: 1735689600,
      nutriments: { "energy-kcal_100g": 362, fat_100g: 2, proteins_100g: 12, carbohydrates_100g: 69, fiber_100g: 10 } },
    [CAMERA_CODE]: null,     // the tortillas, compared in the keyboard steps
  };
  const offAsked = [];
  b.on("Fetch.requestPaused", ({ requestId, request }) => {
    offAsked.push(request.url);
    const code = /product\/(\d+)\.json/.exec(request.url)?.[1];
    const product = OFF_PRODUCTS[code] ?? null;
    const body = JSON.stringify(product === null ? { code, status: 0, status_verbose: "product not found" }
                                                 : { code, status: 1, product: { code, ...product } });
    void b.send("Fetch.fulfillRequest", {
      requestId, responseCode: product === null ? 404 : 200, body: Buffer.from(body).toString("base64"),
      responseHeaders: [{ name: "Content-Type", value: "application/json" }, { name: "Access-Control-Allow-Origin", value: "*" }],
    });
  });
  await b.send("Fetch.enable", { patterns: withOff
    ? Object.keys(OFF_PRODUCTS).map((code) => ({ urlPattern: `https://world.openfoodfacts.org/api/v2/product/${code}.json*` }))
    : [{ urlPattern: "https://world.openfoodfacts.org/*" }] });
  await step("compare with Open Food Facts", async () => {
    await b.evaluate(`$click(".product .link-button", "Compare with Open Food Facts")`);
    await b.waitFor("document.querySelector('.compare, .product .error')", "the comparison");
  });
  results.push(`${offAsked.length === 1 ? "PASS" : "FAIL"}  Open Food Facts is asked once, with the 13-digit code  (${offAsked.join(", ")})`);
  await check("the difference in carbs is pointed out",
              `${text(".comparison")}.includes("They differ in carbs") && $all(".compare tr.differs").length === 1`);
  await b.evaluate("document.querySelector('.comparison').scrollIntoView(); true");
  await b.shot("02b-compared", { full: false });
  // Only the comparison: scrolled to it, the sheet's top is out of sight, where axe can't see its
  // colors (it was checked on the card before).
  await accessible("the comparison with Open Food Facts", ".comparison");
  await b.evaluate(`$text("label.choice", "Open Food Facts").querySelector("input").click(); true`);
  await b.evaluate(`$click(".product .actions button", "Edit to match my package")`);
  await b.waitFor("document.querySelector('#label-carbs')", "the label form");
  await check("editing starts from the values chosen",
              `document.querySelector("#label-carbs").value === "0" && document.querySelector("#label-serving").value === "15"`
              + ` && document.querySelector(".label-tab select").value === "ml"`);
  await b.evaluate(`$click(".close")`);
  await b.waitFor("!document.querySelector('dialog[open]')", "the sheet to close");

  await step("a barcode USDA doesn't have", async () => {
    await b.evaluate(`$click("button", "Add an ingredient")`);
    await b.waitFor("document.querySelector('dialog[open] #barcode-digits')", "the add sheet");
    await b.evaluate(`$type("#barcode-digits", "857894000506")`);
    await b.waitFor("!document.querySelector('.inline-form button[type=submit]').disabled", "button");
    await b.evaluate(`$click(".inline-form button[type=submit]")`);
    await b.waitFor(`${text(".product h3")} === "Hot Sauce"`, "Open Food Facts' product");
  });
  await check("it's looked up on Open Food Facts at once", `!$text("button", "Look it up on Open Food Facts")`
              + ` && ${text(".barcode-tab")}.includes("857894000506 isn't in the USDA data")`);
  results.push(`${offAsked.length === 2 && offAsked[1].includes("/0857894000506.json") ? "PASS" : "FAIL"}  `
               + `Open Food Facts is asked once for it  (${offAsked.slice(1).join(", ")})`);
  await b.shot("02c-from-off", { full: false });
  await step("a barcode in neither", async () => {
    await b.evaluate(`$type("#barcode-digits", "801152841325")`);
    await b.evaluate(`$click(".inline-form button[type=submit]")`);
    await b.waitFor(`${text(".barcode-tab")}.includes("doesn't have it either")`, "the answer");
  });
  await check("a barcode in neither offers the label", `$text(".barcode-tab button", "Enter from the label")`);
  await accessible("a barcode in neither");
  await step("a label that lists fiber apart from carbohydrate", async () => {
    await b.evaluate(`$type("#barcode-digits", "5010029000061")`);
    await b.evaluate(`$click(".inline-form button[type=submit]")`);
    await b.waitFor(`${text(".product h3")} === "Wheat Biscuits"`, "Open Food Facts' product");
  });
  await check("its fiber is added to the carbs, and the card says why",
              `${text(".product .facts")}.includes("carbs 79 g") && ${text(".product .note")}.includes("outside the US and Canada")`);
  await b.evaluate(`$click(".product .actions button", "Edit to match my package")`);
  await b.waitFor("document.querySelector('#label-carbs')", "the label form");
  await check("its label form shows the carbohydrate as the label does",
              `$text("label.choice", "Listed apart").querySelector("input").checked && document.querySelector("#label-carbs").value === "26"`
              + ` && ${text("label[for=label-carbs]")} === "Carbohydrate" && ${text(".label-tab")}.includes("The fiber is added to the carbs")`);
  await b.shot("02d-fiber-apart", { full: false });
  await accessible("a label that lists fiber apart");
  await b.evaluate(`$text("label.choice", "Part of the total").querySelector("input").click(); true`);
  await b.waitFor(`${text("label[for=label-carbs]")} === "Total carbohydrate"`, "the US label's name");
  await check("choosing a US label keeps the numbers typed", `document.querySelector("#label-carbs").value === "26"`);
  await b.evaluate(`$click(".close")`);
  await b.waitFor("!document.querySelector('dialog[open]')", "the sheet to close");

  // Add the cream with USDA's values.
  await b.evaluate(`$click("button", "Add an ingredient")`);
  await b.waitFor("document.querySelector('dialog[open] #barcode-digits')", "the add sheet");
  await b.evaluate(`$type("#barcode-digits", "044100105401")`);
  await b.waitFor("!document.querySelector('.inline-form button[type=submit]').disabled", "food data loaded");
  await b.evaluate(`$click(".inline-form button[type=submit]")`);
  await b.waitFor(`${text(".product h3")} === "Heavy Cream"`, "the heavy cream card");
  await b.evaluate(`$click(".product .actions button", "Add")`);
  await b.waitFor("!document.querySelector('dialog[open]') && document.querySelectorAll('.ingredient').length === 1", "cream added");
  await check("cream starts at one serving", `document.querySelector(".ingredient input").value === "15"`);
  await check("its amount is also in tablespoons", `${text(".ingredient .household")} === "≈ 1 tbsp"`);

  await step("typed digits", async () => {
    await b.evaluate(`$click("button", "Add an ingredient")`);
    await b.waitFor("document.querySelector('dialog[open] #barcode-digits')", "the add sheet");
    await b.evaluate(`$type("#barcode-digits", "8826706150")`);   // sour cream's 10 large digits
    await b.waitFor("!document.querySelector('.inline-form button[type=submit]').disabled", "button");
    await b.evaluate(`$click(".inline-form button[type=submit]")`);
    await b.waitFor(`document.querySelector(".choice-button")`, "the guesses");
  });
  await check("guess names the product and the added digits", `${text(".choice-button")}.includes("Sour Cream") && ${text(".choice-button")}.includes("688267061509")`);
  await b.shot("03-guesses", { full: false });
  await accessible("guesses for typed digits");
  await b.evaluate(`$click(".choice-button", "Sour Cream")`);
  await b.waitFor(`${text(".product h3")} === "Sour Cream"`, "sour cream card");
  await b.evaluate(`$click(".product .actions button", "Add")`);
  await b.waitFor("document.querySelectorAll('.ingredient').length === 2", "sour cream added");

  await step("search", async () => {
    await b.evaluate(`$click("button", "Add an ingredient")`);
    await b.waitFor("document.querySelector('dialog[open]')", "sheet");
    await b.evaluate(`$click("[role=tab]", "Search foods")`);
    await b.waitFor("document.querySelector('#food-search')", "search box");
    await b.evaluate(`$type("#food-search", "egg whole raw")`);
    await b.waitFor(`$text(".results .choice-button", "Egg, whole, raw, fresh")`, "egg result", 30000);
    await b.shot("04-search", { full: false });
    await accessible("food search");
    await b.evaluate(`$click(".results .choice-button", "Egg, whole, raw, fresh")`);
    await b.waitFor("document.querySelector('#generic-amount')", "amount");
    await b.evaluate(`$click(".product .actions button", "Add")`);
    await b.waitFor("document.querySelectorAll('.ingredient').length === 3", "egg added");
    await b.evaluate(`$click("button", "Add an ingredient")`);
    await b.waitFor("document.querySelector('dialog[open]')", "sheet");
    await b.evaluate(`$click("[role=tab]", "Search foods")`);
    await b.waitFor("document.querySelector('#food-search')", "search box");
    await b.evaluate(`$type("#food-search", "spinach raw")`);
    await b.waitFor(`$text(".results .choice-button", "Spinach, raw")`, "spinach result");
    await b.evaluate(`$click(".results .choice-button", "Spinach, raw")`);
    await b.waitFor("document.querySelector('#generic-amount')", "amount");
    await b.evaluate(`$type("#generic-amount", "60")`);
    await b.evaluate(`$click(".product .actions button", "Add")`);
    await b.waitFor("document.querySelectorAll('.ingredient').length === 4", "spinach added");
  });
  await check("ratio is below the 2:1 goal", `${text("#side-meal .status")} === "Below your goal"`);
  await check("the egg's amount is also in large eggs", `${ingredient("Egg, whole")}.querySelector(".household").textContent === "≈ 2 large"`);
  await check("nothing on the balanced side yet", `!document.querySelector("#side-balanced .line") && ${text("#side-balanced")}.includes("will show here")`);
  await check("the goal is marked on the meal's bar, not yet on the balanced one's",
              "document.querySelector('#side-meal .goal-mark') !== null && document.querySelector('#side-balanced .goal-mark') === null");
  await b.shot("05-meal");
  await accessible("the meal");

  const amounts = `$all(".ingredient input").map((el) => el.value).join()`;
  const typed = await b.evaluate(amounts);
  await step("balance", balance);
  await check("the balanced side shows, with each ingredient in the meal's order",
              `document.querySelector("#side-meal").hidden && !document.querySelector("#side-balanced").hidden
                && $all("#side-balanced .name").map((el) => el.textContent).join("|") === $all(".ingredient .name").map((el) => el.textContent).join("|")`);
  await check("the balanced amounts reach 2:1", `${text("#side-balanced .status")} === "On target"
    && /(1\\.9[5-9]|2(\\.0[0-5])?):1$/.test(${text("#side-balanced .ratio")})`);
  await check("the goal is marked on the balanced bar too", "document.querySelector('#side-balanced .goal-mark') !== null");
  await check("they have household measures", "document.querySelectorAll('#side-balanced .household').length >= 1");
  await check("they can't be edited", "!document.querySelector('#side-balanced input, #side-balanced button')");
  await check("the fewest changes are made: 3 at most, and the rest say so",
              `$all("#side-balanced .change").length <= 3 && $all("#side-balanced .unchanged").length === 4 - $all("#side-balanced .change").length`);
  await check("the meal stays as it was typed", `${amounts} === ${JSON.stringify(typed)}`);
  await b.shot("06-balanced");
  await accessible("the balanced side");

  await step("out of date", async () => {
    await b.evaluate(`$type(${ingredient("Spinach")}.querySelector("input"), "90")`);
    await b.waitFor("document.querySelector('.out-of-date')", "the balanced side marked out of date");
  });
  await check("a change to the meal keeps the balanced amounts, marked out of date",
              `$all("#side-balanced .line").length === 4 && ${text("#side-balanced")}.includes("Your meal changed. Press Balance to update.")`);
  await b.shot("06a-out-of-date");
  await accessible("balanced amounts out of date");
  await b.evaluate(`$type(${ingredient("Spinach")}.querySelector("input"), "60")`);
  await b.waitFor("!document.querySelector('.out-of-date')", "it changed back");

  const onSteps = (amount, step) => `Math.abs(${amount} / ${step} - Math.round(${amount} / ${step})) < 0.01`;
  await step("kitchen measures", async () => {
    await openBalanceOptions();
    await b.evaluate(`$click(".balance-popup .tile", "Kitchen measures")`);
    await b.waitFor("document.querySelector('.out-of-date')", "the earlier amounts out of date (Balance's input changed)");
    await b.evaluate(`$click(".balance-popup .tile", "Spread it out")`);
    await settled();
    await b.shot("06b-balance-options", { full: false });
    await accessible("Balance's options");
    await closePopup();
    await balance();
  });
  await check("the settings are kept on the device", `(() => {
    const kept = JSON.parse(localStorage.getItem("keto-balance/settings/v1"));
    return kept.kitchenMeasures === true && kept.method === "spread" && kept.theme === "dark";
  })()`);
  await check("the line under Balance says how", `${text(".balance-summary")} === "Goal 2:1. Spread it out, kitchen measures"`);
  await check("eggs are whole (50 g each), and not dropped", `${balancedAmount("Egg")} > 0 && ${onSteps(balancedAmount("Egg"), 50)}`);
  await check("cream is in half tablespoons (7.39 ml)", onSteps(balancedAmount("Heavy Cream"), 7.39340));
  await b.shot("06c-kitchen-measures");
  await step("keeping the proportions, on the kitchen scale", async () => {
    await openBalanceOptions();
    await b.evaluate(`$click(".balance-popup .tile", "Whole grams")`);
    await settled();
    await b.evaluate(`$click(".balance-popup .tile", "Keep proportions")`);
    await settled();
    await b.shot("06d-proportions-options", { full: false });
    await accessible("Balance's options, with the proportions kept");
    await closePopup();
    await balance();
  });
  const times = (name) => `(${balancedAmount(name)} / ${ingredient(name)}.querySelector("input").value)`;
  await check("the lean foods keep their proportions, the calories stay, and the goal is met",
              `Math.abs(${times("Egg, whole")} - ${times("Spinach")}) < 0.02 && ${times("Heavy Cream")} > ${times("Spinach")}
                && Math.abs(parseFloat(${text("#side-balanced dd .value")}) / parseFloat(${text("#side-meal dd .value")}) - 1) < 0.03
                && ${text("#side-balanced .status")} === "On target"`);
  await check("each change is shown as how many times the amount it was",
              `$all("#side-balanced .change").length > 0 && $all("#side-balanced .change").every((el) => /^×\\d/.test(el.textContent.trim()))`);
  await b.shot("06e-proportions");
  await accessible("the balanced side, in proportion");
  await step("back to the fewest changes", async () => {
    await openBalanceOptions();
    await b.evaluate(`$click(".balance-popup .tile", "Fewest changes")`);
    await settled();
    await closePopup();
  });

  await step("unreachable goal", async () => {
    await openBalanceOptions();
    await b.evaluate(`$click(".ratios .tile", "4:1")`);
    await settled();
    await closePopup();
    await balance();
  });
  await check("explains the fattiest ingredient", `${text(".problem")}.includes("fattiest here is Heavy Cream at 3.5")`);
  await check("the balanced side has no totals then", `${text("#side-balanced .status")} === "No result"`);
  await b.shot("08-unreachable");
  await accessible("an unreachable goal");

  await step("options for ingredients", async () => {
    await openBalanceOptions();
    await b.evaluate(`$click(".ratios .tile", "2:1")`);
    await settled();
    await closePopup();
    await showSide("Your meal");
    await setOption("Egg, whole", "Fix");
    await setOption("Heavy Cream", "Only decrease");
    await openOptions("Sour Cream");
    await b.evaluate(`$click(".options .tile", "Only increase")`);
    await settled();
    await b.shot("09-ingredient-options", { full: false });
    await accessible("an ingredient's options");
    await b.evaluate(`$type(document.querySelectorAll(".amount-limits input")[1], "90")`);
    await closePopup();
  });
  await check("icons show the choices", `${ingredient("Egg, whole")}.querySelector(".chip svg") !== null && ${text(".rows")}.includes("Fixed")
    && ${text(".rows")}.includes("Only increase") && ${text(".rows")}.includes("at most 90 g") && ${text(".rows")}.includes("Only decrease")`);
  await b.shot("09a-choices");
  await accessible("ingredients with options chosen");
  await step("balancing with them", async () => {
    await b.evaluate(`$type(${ingredient("Spinach")}.querySelector("input"), "200")`);
    await balance();
  });
  await check("the fixed egg isn't changed, and the others only their way", `document.querySelector(".problem") !== null
    || (${balancedAmount("Egg")} === 100 && ${balancedAmount("Heavy Cream")} <= 15 && ${balancedAmount("Sour Cream")} >= 30
      && ${balancedAmount("Sour Cream")} <= 90)`);

  await step("as much of one as possible", async () => {
    await showSide("Your meal");
    await setOption("Heavy Cream", "Free to change");
    await setOption("Sour Cream", "Free to change");
    await b.evaluate(`$type(${ingredient("Spinach")}.querySelector("input"), "60")`);
    await setOption("Egg, whole", "Minimize");
    await setOption("Spinach", "Maximize");
  });
  await check("only one at a time is maximized or minimized",
              `${text(".rows")}.includes("Maximize") && !${text(".rows")}.includes("Minimize")
                && ${text(".balance-summary")} === "Goal 2:1. Maximize Spinach, raw, whole grams"`);
  await step("maximizing", balance);
  await check("it's as much as the calories allow, at 2:1", `(() => {
    const kcal = (side) => Number(document.querySelector(side + " .stats").textContent.match(/([\\d,]+)\\s*kcal/)[1].replace(",", ""));
    return ${text("#side-balanced .status")} === "On target" && ${balancedAmount("Spinach")} > 30
      && kcal("#side-balanced") > 1.45 * kcal("#side-meal") && kcal("#side-balanced") <= 1.5 * kcal("#side-meal") + 1
      && ${text("#side-balanced")}.includes("As much Spinach, raw as your goal allows, keeping the calories within 50% of your meal's.");
  })()`);
  await b.shot("09c-maximized");
  await step("balancing again", async () => {
    await showSide("Your meal");
    await setOption("Spinach", "Free to change");
    await setOption("Egg, whole", "Fix");
    await b.evaluate(`$type(${ingredient("Spinach")}.querySelector("input"), "200")`);
  });

  const kcalMax = `document.querySelector('[aria-label="Calories, at most (kcal)"]')`;
  const openLimits = async () => {
    await openBalanceOptions();
    if (!await b.evaluate("document.querySelector('.meal-limits').open")) await b.evaluate(`$click(".meal-limits summary")`);
    await settled();
  };
  await step("limits for the meal", async () => {
    await openLimits();
    await b.evaluate(`$type(${kcalMax}, "60")`);   // the fixed egg alone needs about 100 kcal at 2:1
    await b.evaluate(`document.querySelector(".meal-limits").scrollIntoView(); true`);
    await b.shot("09d-meal-limits", { full: false });
    await accessible("limits for the meal", ".meal-limits");
    await closePopup();
    await balance();
  });
  await check("the limit shows under the meal's calories", `${text("#side-meal .outside")}.includes("at most 60 (outside the limit)")`);
  await check("Balance explains the limit in the way",
              `${text(".problem")}.includes("not within every limit") && ${text(".problem")}.includes("Calories of at most 60 kcal")`);
  await b.shot("09b-meal-limits");
  await accessible("an answer about limits");
  await openLimits();
  await b.evaluate(`$type(${kcalMax}, "")`);
  await b.waitFor("!document.querySelector('#side-meal .outside') && document.querySelector('.out-of-date')", "the limit cleared");
  await closePopup();
  await showSide("Your meal");

  await step("label entry", async () => {
    await b.evaluate(`$click("button", "Add an ingredient")`);
    await b.waitFor("document.querySelector('dialog[open]')", "sheet");
    await b.evaluate(`$click("[role=tab]", "From a label")`);
    await b.waitFor("document.querySelector('#label-name')", "label form");
    await b.evaluate(`$click(".label-tab button[type=submit]")`);
    await b.waitFor("document.querySelector('#label-name-error')", "errors shown");
    await b.shot("10-label-errors", { full: false });
    await accessible("a label with errors");
    await b.evaluate(`$type("#label-name", "Test cheddar"); $type("#label-serving", "28"); $type("#label-kcal", "110"); $type("#label-fat", "9"); $type("#label-protein", "7"); $type("#label-carbs", "<1")`);
    await b.waitFor(`${text(".label-tab")}.includes("counts as 0.5 g")`, "the <1 note");
    await b.shot("11-label-filled", { full: false });
    await b.evaluate(`$click(".label-tab button[type=submit]")`);
    await b.waitFor("document.querySelectorAll('.ingredient').length === 5", "cheddar added");
  });
  await check("label entry is added with its serving", `$all(".ingredient").some((li) => li.textContent.includes("Test cheddar") && li.querySelector("input").value === "28")`);

  await step("edit to match my package", async () => {
    await b.evaluate(`$click("button", "Add an ingredient")`);
    await b.waitFor("document.querySelector('dialog[open] #barcode-digits')", "sheet");
    await b.evaluate(`$type("#barcode-digits", "0688267061509")`);
    await b.waitFor("!document.querySelector('.inline-form button[type=submit]').disabled", "button");
    await b.evaluate(`$click(".inline-form button[type=submit]")`);
    await b.waitFor(`${text(".product h3")} === "Sour Cream"`, "sour cream card");
    await b.evaluate(`$click(".product .actions button", "Edit to match my package")`);
    await b.waitFor("document.querySelector('#label-fat')", "prefilled label form");
  });
  await check("the form is prefilled per serving", `document.querySelector("#label-serving").value === "30" && document.querySelector("#label-fat").value === "5"`);
  await b.evaluate(`$type("#label-fat", "6")`);
  await b.evaluate(`$click(".label-tab button[type=submit]")`);
  await b.waitFor("document.querySelectorAll('.ingredient').length === 6", "edited sour cream added");
  await b.evaluate(`$click("button", "Add an ingredient")`);
  await b.waitFor("document.querySelector('dialog[open] #barcode-digits')", "sheet");
  await b.evaluate(`$type("#barcode-digits", "688267061509")`);
  await b.waitFor("!document.querySelector('.inline-form button[type=submit]').disabled", "button");
  await b.evaluate(`$click(".inline-form button[type=submit]")`);
  await b.waitFor(`document.querySelector(".product")`, "saved product");
  await check("the saved version is found first", `${text(".product")}.includes("your values from the package") && ${text(".product .facts")}.includes("fat 6 g")`);
  await b.shot("12-my-product", { full: false });
  await b.evaluate(`$click(".close")`);

  const vinegar = ingredient("Apple Cider Vinegar");
  await step("a more precise match for label zeros", async () => {
    await b.evaluate(`$click("button", "Add an ingredient")`);
    await b.waitFor("document.querySelector('dialog[open] #barcode-digits')", "sheet");
    await b.evaluate(`$type("#barcode-digits", "817974020954")`);   // its label shows 0 for everything per tablespoon
    await b.waitFor("!document.querySelector('.inline-form button[type=submit]').disabled", "button");
    await b.evaluate(`$click(".inline-form button[type=submit]")`);
    await b.waitFor(`${text(".product h3")} === "Apple Cider Vinegar"`, "the vinegar card");
    await b.evaluate(`$click(".product .actions button", "Add")`);
    await b.waitFor("document.querySelectorAll('.ingredient').length === 7", "vinegar added");
    await b.evaluate(`$type(${vinegar}.querySelector("input"), "60")`);
    await b.waitFor(`${vinegar}.querySelector(".more.has-note")`, "its options marked with a note");
    await openOptions("Apple Cider Vinegar");
    await b.evaluate(`$click(".ingredient-popup .warning .link-button", "Find a more precise match")`);
    await b.waitFor(`$all(".precise-match .choice-button").length > 0`, "matching foods", 30000);
  });
  await check("the search starts from the product's name", `document.querySelector(".precise-match input").value === "cider vinegar"`);
  await b.evaluate(`$click(".precise-match .choice-button", "Vinegar, cider")`);
  await b.waitFor("document.querySelector('.match-result')", "the match");
  await check("the lab food fills in the label's zeros", `${text(".match-result")}.includes("fills in calories and carbs")`);
  await b.evaluate(`document.querySelector(".match-result").scrollIntoView({ block: "center" }); true`);
  await b.shot("12b-precise-match", { full: false });
  await accessible("a more precise match", ".precise-match");
  await b.evaluate(`$click(".match-result button", "Use these values")`);
  await b.waitFor(`!document.querySelector("dialog[open]") && !${vinegar}.querySelector(".has-note") && document.querySelector(".undo")`, "the values used");
  await check("filling in can be undone", `${text(".undo")}.includes("Filled in the label's zeros for Apple Cider Vinegar")`);
  await openOptions("Apple Cider Vinegar");
  await check("the source names the lab food", `${text(".ingredient-popup")}.includes('lab values for "Vinegar, cider"')`);
  await closePopup();
  await b.evaluate(`${vinegar}.querySelector(".remove").click(); true`);
  await b.waitFor("document.querySelectorAll('.ingredient').length === 6", "the vinegar removed");
  await check("the trash can removes it, which can be undone", `${text(".undo")}.includes("Removed Apple Cider Vinegar.")`);
  await b.shot("12c-removed");
  await b.evaluate(`$click(".undo button", "Undo")`);
  await b.waitFor("document.querySelectorAll('.ingredient').length === 7", "the vinegar back");
  await b.evaluate(`${vinegar}.querySelector(".remove").click(); true`);
  await b.waitFor("document.querySelectorAll('.ingredient').length === 6", "the vinegar removed again");

  if (withOff) {
    await step("Open Food Facts", async () => {
      await b.evaluate(`$click("button", "Add an ingredient")`);
      await b.waitFor("document.querySelector('dialog[open] #barcode-digits')", "sheet");
      await b.evaluate(`$type("#barcode-digits", "020918515960")`);   // capers: not in USDA's data
      await b.waitFor("!document.querySelector('.inline-form button[type=submit]').disabled", "button");
      await b.evaluate(`$click(".inline-form button[type=submit]")`);
      await b.waitFor("document.querySelector('.product h3') || document.querySelector('.error')", "Open Food Facts", 30000);
    });
    await check("Open Food Facts answered (no CORS problem)", `${text(".product")}.toLowerCase().includes("caper")`);
    await b.shot("13-off", { full: false });
    await b.evaluate(`$click(".close")`);
  }

  await step("balancing the whole meal", balance);
  const balancedText = await b.evaluate(text("#side-balanced .rows"));
  await b.navigate(url);
  await helpers();
  await b.waitFor("document.querySelectorAll('.ingredient').length > 0", "the kept meal");
  await check("the meal is kept after a reload, with its balanced amounts", `document.querySelectorAll('.ingredient').length === 6
    && ${text("#side-balanced .rows")} === ${JSON.stringify(balancedText)} && !document.querySelector(".out-of-date")`);
  await b.shot("14-reloaded");

  const openMeals = async () => {
    await b.evaluate(`$click(".header-actions button", "Meals")`);
    await b.waitFor("document.querySelector('.meals #meal-name')", "the saved meals");
  };
  await step("saved meals", async () => {
    await openMeals();
    await b.evaluate(`$type("#meal-name", "Test dinner")`);
    await b.evaluate(`$click(".meals button[type=submit]")`);
    await b.waitFor(`${text(".meals-news")}.includes("Saved")`, "saved");
    await closePopup();
    await b.evaluate(`$click("button", "Clear the meal")`);
    await b.waitFor("document.querySelectorAll('.ingredient').length === 0", "the meal cleared");
    await openMeals();
    await b.waitFor(`$text(".saved-meal", "Test dinner")`, "the saved meal listed");
    await b.shot("15-saved-meals", { full: false });
    await accessible("saved meals");
  });
  await check("the list says it's saved with its balanced amounts", `${text(".saved-meal")}.includes("goal 2:1, balanced")`);
  await b.evaluate(`$click(".saved-meal button", "Open")`);
  await b.waitFor("document.querySelectorAll('.ingredient').length === 6 && !document.querySelector('dialog[open]')", "the meal opened");
  await check("both sides are back", `${text("#side-balanced .rows")} === ${JSON.stringify(balancedText)} && !document.querySelector(".out-of-date")`);
  await check("opening can be undone", `${text(".undo")}.includes('Opened "Test dinner"')`);
  await openMeals();
  await check("an opened meal keeps its name for saving again", `document.querySelector("#meal-name").value === "Test dinner"`);
  await b.evaluate(`$click(".saved-meal button", "Delete")`);
  await b.waitFor("!document.querySelector('.saved-meal')", "the meal deleted");
  await b.evaluate(`$click(".meals .undo button", "Undo")`);
  await b.waitFor(`$text(".saved-meal", "Test dinner")`, "the delete undone");
  await check("deleting can be undone", `$all(".saved-meal").length === 1`);

  await step("a day plan", async () => {
    await b.evaluate(`$type("#meal-name", "Test lunch")`);
    await b.evaluate(`$click(".meals button[type=submit]")`);
    await b.waitFor(`$all(".saved-meal").length === 2 && document.querySelector("#day-meal")`, "two saved meals, and the day plan");
    await b.evaluate(`$click(".day-plan button", "Add")`);
    await b.waitFor(`$all(".day-meal").length === 1`, "a meal in the day");
    await b.evaluate(`$click(".day-plan button", "Add")`);
    await b.waitFor(`$all(".day-meal").length === 2`, "two meals in the day");
  });
  await check("the day plan offers the saved meals in turn",
              `$all(".day-meal strong").map((el) => el.textContent).join() === "Test lunch,Test dinner"`);
  await check("two of the same meal make a day at its ratio, with twice its calories", `(() => {
    const meal = /· ([\\d.]+:1) · (\\d+) kcal/.exec(document.querySelector(".day-meal").textContent);
    const day = /^The day · ([\\d.]+:1) ·.* (\\d+) kcal$/.exec(${text(".day-totals")});
    return meal !== null && day !== null && meal[1] === day[1] && Math.abs(Number(day[2]) - 2 * Number(meal[2])) <= 1;
  })()`);
  await check("the day counts the balanced amounts", `${text(".day-meal")}.includes("on target")
    && ${text(".day-meal")}.includes(${text("#side-balanced .ratio")}.replace("Ratio ", ""))`);
  await check("adding to the day plan is read out", `${text(".day-news")} === 'Added "Test dinner" to the day plan.'`);
  await b.evaluate(`document.querySelector(".day-plan").scrollIntoView(); true`);
  await b.shot("17-day-plan", { full: false });
  await accessible("a day plan");
  await step("keyboard: removing a meal from the day plan", async () => {
    await b.evaluate(`document.querySelector(".day-meal button").focus(); true`);
    await b.press("Enter");
    await b.waitFor(`$all(".day-meal").length === 1`, "the meal removed from the day");
  });
  await check("keyboard: the next meal's Remove takes the focus",
              `document.activeElement === document.querySelector(".day-meal button") && ${text(".day-meal strong")} === "Test dinner"`);
  await step("deleting a saved meal that's in the day plan", async () => {
    await b.evaluate(`document.querySelector('.saved-meal button[aria-label="Delete Test dinner"]').click(); true`);
    await b.waitFor(`$all(".saved-meal").length === 1`, "the meal deleted");
  });
  await check("a deleted meal leaves the day plan", `$all(".day-meal").length === 0 && !document.querySelector(".day-totals")`);
  await b.evaluate(`$click(".meals .undo button", "Undo")`);
  await b.waitFor(`$all(".saved-meal").length === 2`, "the delete undone");
  await check("undoing the delete puts it back in the day plan", `${text(".day-meal strong")} === "Test dinner"`);

  // The meals that come with the app: a folder in the Meals sheet, with the credit to their author.
  const openBankMeal = async (name) => {
    await b.evaluate(`document.querySelector(".meal-bank summary").click(); true`);
    await b.waitFor("document.querySelector('.bank-meal')", "the folder's meals");
    if (name === undefined) return;
    await b.evaluate(`document.querySelector('.bank-meal button[aria-label="Open ${name}"]').click(); true`);
    await b.waitFor(`!document.querySelector('dialog[open]') && ${text(".credit")} !== ""`, "the meal opened");
  };
  await check("the folder of meals is closed at first, with its title", `!document.querySelector(".meal-bank").open
    && !document.querySelector(".bank-meal") && ${text(".meal-bank-title")} === "Raising Keto Meals, by Laura Trueman"`);
  await step("the folder of meals", async () => {
    await openBankMeal();
    await b.evaluate(`document.querySelector(".meal-bank").scrollIntoView(); true`);
    await b.shot("17b-raising-keto-meals", { full: false });
    await accessible("the folder of meals");
  });
  await check("the folder credits Laura Trueman, with links to the site and every recipe", `
    document.querySelector('.meal-bank p a').href === "https://www.raisingketo.com/" && $all(".bank-meal").length === 35
    && $all(".bank-meal a").every((link) => link.href.startsWith("https://www.raisingketo.com/") && link.target === "_blank")`);
  await step("opening one of its meals", async () => {
    await closePopup();
    await openMeals();
    await openBankMeal("Chili");
  });
  await check("it opens with the recipe's amounts and goal", `$all(".ingredient").length === 9
    && document.querySelector(".ingredient input").value === "55" && ${text(".balance-summary")}.includes("Goal 2.5:1")`);
  await check("the meal credits its recipe", `${text(".credit")} === "From Chili, a recipe by Laura Trueman on Raising Keto"
    && document.querySelector(".credit a").href === "https://www.raisingketo.com/chili/"`);
  await check("opening a meal shows it from the top", "scrollY === 0");
  await b.shot("17c-raising-keto-meal");
  await accessible("a meal from the folder");
  await step("balancing it", async () => {
    await b.evaluate(`$click("button.balance", "Balance")`);
    await b.waitFor(answered, "Balance's answer", 30000);
  });
  await check("Balance brings it to its recipe's ratio", `${text("#side-balanced .ratio")}.includes("2.5")
    && ${text("#side-balanced .status")}.includes("On target")`);
  await b.shot("17d-raising-keto-balanced");
  await step("saving it", async () => {
    await openMeals();
    if (await b.evaluate(`document.querySelector("#meal-name").value`) !== "Chili") throw new Error("its name isn't offered");
    await b.evaluate(`$click(".meals button[type=submit]")`);
    await b.waitFor(`$all(".saved-meal").length === 3`, "the meal saved");
  });
  await check("the saved meal keeps the credit", `${text(".saved-meal")}.includes("recipe by Laura Trueman")`);
  await step("back to the meal before", async () => {
    await b.evaluate(`document.querySelector('.saved-meal button[aria-label="Delete Chili"]').click(); true`);
    await b.waitFor(`$all(".saved-meal").length === 2`, "the meal deleted");
    await b.evaluate(`document.querySelector('.saved-meal button').click(); true`);
    await b.waitFor("!document.querySelector('dialog[open]') && $all('.ingredient').length === 6", "a saved meal opened");
    await openMeals();
  });
  await check("a meal without a recipe has no credit", "!document.querySelector('.credit')");

  // Keyboard use, with keys pressed as on a keyboard: when what had the focus closes or goes
  // away, the focus goes on to the next step, not back to the top of the page.
  const focusOn = (element) => `document.activeElement === ${element}`;
  const addButton = `$text("main button", "Add an ingredient")`;
  const balanceButton = `document.querySelector("button.balance")`;
  /** Focuses the element, as Tab would, then presses the key (Enter clicks a button). */
  const key = async (element, name = "Enter") => {
    await b.evaluate(`${element}.focus(); true`);
    await b.press(name);
  };
  await step("keyboard: a sheet's close button", async () => {
    await key(`document.querySelector(".meals .close")`);
    await b.waitFor("!document.querySelector('dialog[open]')", "the saved meals closed");
    await key(`$text(".header-actions button", "Settings")`);
    await b.waitFor("document.querySelector('.settings')", "settings");
    await accessible("Settings");
    await b.shot("16b-settings", { full: false });
    await key(`document.querySelector(".settings .close")`);
    await b.waitFor("!document.querySelector('dialog[open]')", "settings closed");
  });
  await check("keyboard: it puts the focus back on the button that opened it", focusOn(`$text(".header-actions button", "Settings")`));
  await step("keyboard: Balance's options", async () => {
    await key(`document.querySelector(".balance-more")`);
    await b.waitFor("document.querySelector('.balance-popup')", "Balance's options");
    await b.press("Escape");
    await b.waitFor("!document.querySelector('dialog[open]')", "the options closed");
  });
  await check("keyboard: Escape closes them, back on their button", focusOn(`document.querySelector(".balance-more")`));
  await step("keyboard: Escape", async () => {
    await key(addButton);
    await b.waitFor("document.querySelector('dialog[open]')", "the sheet");
    await b.press("Escape");
    await b.waitFor("!document.querySelector('dialog[open]')", "the sheet closed");
  });
  await check("keyboard: Escape closes the sheet, back on Add an ingredient", focusOn(addButton));
  await step("keyboard: the sheet's close button", async () => {
    await key(addButton);
    await b.waitFor("document.querySelector('dialog[open]')", "the sheet");
    await key(`document.querySelector("dialog .close")`);
    await b.waitFor("!document.querySelector('dialog[open]')", "the sheet closed");
  });
  await check("keyboard: so does its close button", focusOn(addButton));
  await step("keyboard: scanning", async () => {
    await key(addButton);
    await b.waitFor(`document.querySelector('dialog[open]') && !$text("button", "Scan with the camera").disabled`, "the sheet");
    await key(`$text("button", "Scan with the camera")`);
    await b.waitFor(`${text(".product h3")} === "Soft Taco Flour Tortillas"`, "the scanned product", 30000);
  });
  await check("keyboard: the scanned product's name takes the focus", focusOn(`document.querySelector(".product h3")`));
  await step("keyboard: comparing", async () => {
    await key(`$text(".product .link-button", "Compare with Open Food Facts")`);
    await b.waitFor(`${text(".product")}.includes("Open Food Facts doesn't have this product")`, "the answer");
  });
  await check("keyboard: Open Food Facts' answer takes the focus from the link",
              `document.activeElement.getAttribute("aria-live") === "polite" && document.activeElement.textContent.includes("doesn't have this product")`);
  await step("keyboard: a mistake on a label", async () => {
    await key(`$text("[role=tab]", "From a label")`);
    await b.waitFor("document.querySelector('#label-name')", "the label form");
    await key(`document.querySelector(".label-tab button[type=submit]")`);
    await b.waitFor("document.querySelector('#label-name-error')", "the errors");
  });
  await check("keyboard: the first field to fix takes the focus, with its error",
              `document.activeElement.id === "label-name" && document.activeElement.getAttribute("aria-describedby") === "label-name-error"`);
  await step("keyboard: a search result", async () => {
    await key(`$text("[role=tab]", "Search foods")`);
    await b.waitFor(`document.activeElement === document.querySelector("#food-search")`, "the search box focused");
    await b.evaluate(`$type("#food-search", "butter salted")`);
    await b.waitFor(`$text(".results .choice-button", "Butter, salted")`, "the butter", 30000);
    await key(`$text(".results .choice-button", "Butter, salted")`);
    await b.waitFor("document.querySelector('#generic-amount')", "the butter's card");
  });
  await check("keyboard: the food picked takes the focus from its search result", focusOn(`document.querySelector(".product h3")`));
  await step("keyboard: adding", async () => {
    await b.evaluate(`$type("#generic-amount", "10")`);
    await key(`$text(".product .actions button", "Add")`);
    await b.waitFor("!document.querySelector('dialog[open]')", "the sheet closed");
  });
  await check("keyboard: adding closes the sheet, back on Add an ingredient", `${focusOn(addButton)} && $all(".ingredient").length === 7`);
  await step("keyboard: Balance", async () => {
    await key(balanceButton);
    await b.waitFor(answered, "Balance's answer", 30000);
  });
  await check("keyboard: Balance keeps the focus while it runs", focusOn(balanceButton));
  await check("Balance's answer is read out", `(() => {
    const news = document.querySelector(".balance-news").textContent, problem = document.querySelector(".problem h3");
    return problem !== null ? news === problem.textContent : /^(Balanced at [\\d.]+:1, with \\d amounts? changed\\.|Already balanced.*)$/.test(news);
  })()`);
  const butter = ingredient("Butter");
  await step("keyboard: removing an ingredient", async () => {
    await showSide("Your meal");
    await key(`${butter}.querySelector(".remove")`);
    await b.waitFor("$all('.ingredient').length === 6", "the butter removed");
  });
  await check("keyboard: the undo message takes the focus from the trash can",
              `${focusOn(`document.querySelector(".undo")`)} && ${text(".undo")}.includes("Removed Butter")`);
  await step("keyboard: Undo", async () => {
    await key(`$text(".undo button", "Undo")`);
    await b.waitFor("!document.querySelector('.undo')", "undone");
  });
  await check("keyboard: after Undo, the focus is on Add an ingredient", focusOn(addButton));
  await b.shot("16-keyboard", { full: false });

  // A computer's screen: the meal, Balance and the balanced amounts side by side.
  await step("a computer's screen", async () => {
    await b.resize(1280, 800);
    await b.waitFor("!document.querySelector('.narrow')", "both sides");
    await balance();
  });
  const box = (selector) => `document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()`;
  await check("the meal is on the left, Balance in the middle, and the balanced amounts on the right",
              `${box("#side-meal")}.right < ${box(".balance-group")}.left && ${box(".balance-group")}.right < ${box("#side-balanced")}.left`);
  await check("each ingredient lines up with its balanced amount", `(() => {
    const [left, right] = ["#side-meal", "#side-balanced"].map((side) => $all(side + " .line").map((el) => el.getBoundingClientRect()));
    return left.length === right.length && left.every((row, i) => Math.abs(row.top - right[i].top) < 1 && Math.abs(row.bottom - right[i].bottom) < 1);
  })()`);
  await check("both totals show", `$all(".stats").every((el) => el.checkVisibility() && el.textContent.includes("kcal"))`);
  await b.shot("17a-computer");
  await accessible("a computer's screen");
  const butterMore = `${butter}.querySelector(".more")`;
  const clickAt = async (element) => {
    const { x, y } = await b.evaluate(`(() => { const r = ${element}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await b.click(x, y);
    await settled();
  };
  await step("a popup on a computer", async () => {
    await b.evaluate(`${butterMore}.scrollIntoView({ block: "center" }); true`);
    await clickAt(butterMore);
    await b.waitFor("document.querySelector('.ingredient-popup')", "the butter's options");
  });
  await check("it opens beside its button, over the page", `!document.querySelector(".ingredient-popup").matches(":modal")
    && ${box(".ingredient-popup")}.top >= ${butterMore}.getBoundingClientRect().top && ${box(".ingredient-popup")}.bottom <= innerHeight + 1`);
  await b.shot("17b-computer-options", { full: false });
  await accessible("an ingredient's options on a computer");
  await clickAt(`$text(".options .tile", "Only increase")`);
  await check("a choice counts at once, and leaves it open", `${text(".rows")}.includes("Only increase") && document.querySelector(".ingredient-popup") !== null`);
  await clickAt(butterMore);
  await check("its button closes it", "!document.querySelector('.ingredient-popup')");
  await check("Balance is in view beside the end of a long meal", `${box(".balance")}.top >= 0 && scrollY > 100`);
  await clickAt(butterMore);
  await clickAt(`document.querySelector(".balance-more")`);
  await check("pressing another closes it, and opens that one",
              "!document.querySelector('.ingredient-popup') && document.querySelector('.balance-popup') !== null");
  await b.shot("17c-computer-balance-options", { full: false });
  await accessible("Balance's options on a computer");
  await b.press("Escape");
  await b.waitFor("!document.querySelector('.balance-popup')", "the options closed");
  await check("keyboard: Escape closes it, back on its button", focusOn(`document.querySelector(".balance-more")`));
  await key(butterMore);
  await b.waitFor("document.querySelector('.ingredient-popup')", "the butter's options");
  await key(`$all(".ingredient-popup a").at(-1)`, "Tab");
  await settled();
  await check("keyboard: Tab goes on from a popup to the trash can, and closes it",
              `!document.querySelector(".ingredient-popup") && ${focusOn(`${butter}.querySelector(".remove")`)}`);

  // Colors: dark unless chosen otherwise, whatever the device is set to.
  const background = "getComputedStyle(document.documentElement).backgroundColor";
  const deviceColors = (value) => b.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }] });
  const chooseColors = async (name) => {
    await b.evaluate(`$click(".header-actions button", "Settings")`);
    await b.waitFor("document.querySelector('.settings')", "settings");
    await b.evaluate(`$click(".settings .tile", ${JSON.stringify(name)})`);
    await settled();
    await closePopup();
  };
  const DARK = '"rgb(20, 24, 22)"', LIGHT = '"rgb(245, 244, 239)"';
  await deviceColors("light");
  await b.navigate(url);
  await helpers();
  await check("the app is dark to begin with, on a light device too", `${background} === ${DARK}`);
  await chooseColors("Light");
  await check("it's light when chosen", `${background} === ${LIGHT}`);
  await b.shot("17d-computer-light");
  await deviceColors("dark");
  await b.navigate(url);
  await helpers();
  await check("and stays light, on a dark device too", `${background} === ${LIGHT}`);
  await chooseColors("Same as this device");
  await check("or follows the device", `${background} === ${DARK}`);
  await deviceColors("light");
  await settled();
  await check("also when the device changes", `${background} === ${LIGHT}`);
  await chooseColors("Dark");

  // Last, as it leaves the app: the footer's link to the open-source licenses, and their page.
  await check("the footer links to the open-source licenses, in a new tab",
              `document.querySelector('.app-footer a[href="licenses.html"]')?.target === "_blank"`);
  await step("open-source licenses", async () => {
    await b.navigate(new URL("licenses.html", url).href);
    await b.waitFor("document.querySelector('h1')", "the licenses page");
  });
  const included = ["Keto Balance", "react", "react-dom", "scheduler", "highs", "barcode-detector", "zxing-wasm", "zxing-cpp",
                    "Emscripten", "musl"];
  await check("the licenses page has a license for each part of the app", `(() => {
    const headings = [...document.querySelectorAll("main h2")];
    const parts = headings.flatMap((h) => h.textContent.split(/, | and /));
    return ${JSON.stringify(included)}.every((name) => parts.includes(name))
      && document.querySelectorAll("main pre").length === headings.length
      && document.body.textContent.includes("Apache License")
      && document.body.textContent.includes("Copyright © 2005-2020 Rich Felker");   // read as UTF-8
  })()`);
  await check("the licenses page has the app's colors", `${background} === ${DARK}`);
  await b.shot("18-licenses", { full: false });
  await accessible("the open-source licenses");
} catch (error) {
  results.push(`STOPPED: ${error.message}`);
  try { await b.shot("zz-failure", { full: false }); } catch { /* ignore */ }
} finally {
  writeFileSync(path.join(outDir, "accessibility.json"), JSON.stringify(accessibility, null, 2));
  console.log(results.join("\n"));
  if (b.logs.length) console.log("\nBrowser messages:\n" + b.logs.join("\n"));
  await b.close();
}
process.exitCode = results.every((line) => line.startsWith("PASS")) ? 0 : 1;
