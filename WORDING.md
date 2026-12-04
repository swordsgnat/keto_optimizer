# Keto Balance: the app's wording

Every piece of text the app shows or reads out, screen by screen, as it is on 4 December 2026.

**To mark it up:** change any text in place, or add a line starting with `NOTE:` under it. When you're done, tell me and I'll make the app match. This file is committed as it is now, so git shows exactly what you changed.

- `{braces}` stand for what the app fills in: `{ratio}` is "2:1", for example. Keep them, or move them within the sentence.
- *(Italics in brackets)* say when or where a text appears. They aren't part of the text.
- **Read out** marks text that screen readers say but the screen doesn't show.
- `{unit}` is g, or ml for products measured by volume.
- Lines of nutrition facts, such as "51 kcal · fat 5.4 g · protein 0.3 g · carbs 0.4 g", are written out once, under "Numbers and units" near the end.
- "Decided", at the very end, lists what came of your notes.
- *(new)* marks text added after your first review, for labels that list fiber apart from carbohydrate (4 Dec 2026).

## Name and description

- Keto Balance *(the page's title, the installed app's name, and the heading at the top)*
- Build a meal from the foods you have, then balance it to your keto ratio. *(the description search engines show, also shown when installing)*

## Footer, on every screen

The public release depends on these four.

- **Not medical advice.** Keto Balance helps plan meals for a general keto diet. If you follow a ketogenic diet for a medical condition, follow your care team's plan.
- Food values from USDA FoodData Central (branded foods as of {29 Oct 2026}), and, for products it doesn't have, from Open Food Facts under the Open Database License. *(the brackets appear once the food data has loaded; "Open Food Facts" links to its website)*
- Privacy: your meals and saved products stay on this device. A barcode is sent to Open Food Facts when it isn't in the app's own data, or when you compare a product's values with theirs.
- By Tanner Lindsay and Nathaniel Cope · MIT License

## Main screen

### Top

- Meals *(button)*
- Goals *(button)*
- A new version of Keto Balance is ready. Reload *(after an update has downloaded; Reload is a link)*

### Ratio

- Ratio *(label above the meal's ratio)*
- – *(the ratio while the meal is empty)*
- Goal {ratio} *(button that opens Goals)*

The line under the bar, one at a time:

- Add ingredients to see the meal's ratio. *(no ingredients)*
- The ratio needs some protein or carbs in the meal. *(only fat so far)*
- Check the limits you set: an "at least" is more than its "at most". *(a meal limit set the wrong way round)*
- Below your goal.
- Above your goal.
- On your goal, but outside a limit you set.
- On target.

Then the meal's totals:

- fat {g} g · protein {g} g · net carbs {g} g · {kcal} kcal *("carbs" when carbs count as total carbs)*
- (at least {n}) · (at most {n}) · ({n}–{n}) *(after a total with a limit, as in "protein 32 g (at least 25)")*
- (outside the limit) **Read out** after a total outside its limit *(the screen shows it bold, in the warning color)*

### Ingredients

- Ingredients *(heading)*
- Clear the meal *(link, once there are ingredients)*
- Add the foods in your meal: scan or type a barcode, search for a food, or enter the values from a label. Then Balance suggests amounts that reach your goal. *(no ingredients yet)*
- Add an ingredient *(button)*

Each ingredient:

- {name}, with {brand} beside it *(the name also labels the amount box)*
- Kept as is · Prefer more · Prefer less *(badges after the name, when set in Options)*
- {amount} {unit} ≈ {household measure} *(as in "100 g ≈ 2 large"; see "Numbers and units")*
- fat {g} g · protein {g} g · net carbs {g} g · {kcal} kcal *(what this ingredient adds to the meal; "carbs" with total carbs)*
- The label shows 0 g {fat, protein and carbs} per serving, which can mean up to 0.5 g each: up to {g} g at this amount. *(a USDA product used well beyond its serving, with a 0 on its label)*
- Find a more precise match *(link after that warning)*
- Options *(link; "Fewer options" while they're open)*

In Options:

- Keep this amount as it is *(checkbox)*
- When balancing *(heading)*: Prefer more of it · No preference · Prefer less of it
- Limits for Balance *(heading)*: At least [box] {unit} · At most [box] {unit}
- "At least" is more than "at most". *(when they're the wrong way round)*
- {portion} · {amount} {unit} *(buttons that set the amount, such as "1 large · 50 g"; **read out** as a group: "Set the amount to")*
- Per 100 {unit}: {facts}. On its own: {ratio}.
- {where the values come from} · see the record *(see "Where values come from" below)*
- Remove {name} *(button)*

### Balance

- Balance *(button)*
- Balancing… *(while it works)*

**Read out** when it's done, as the answer appears below:

- {n} suggestions, below.
- One suggestion, below.
- Already balanced: the ratio is within 0.05 of your goal.
- {the headline of why it can't, from "When the goal can't be reached"}
- Balance didn't work.

The answer:

- Already balanced: the ratio is within 0.05 of your goal.
- Suggestions *(heading; "Suggestion" when there's one)*

Each suggestion:

- Fewest changes: Changes as few ingredients as it can.
- Spread it out: Small changes to everything that isn't kept as is.
- Favor what I like: More of what you like and less of what you don't.
- {ratio} *(beside the title: the ratio it reaches)*
- Ingredient · Now · Suggested *(the table's columns)*
- {amount} {unit} ({change}) ≈ {household measure} *(under Suggested, as in "130 g (+30) ≈ 2½ large"; with kitchen measures, Now shows ≈ {household measure} too)*
- 1 other ingredient stays the same. *("{n} other ingredients stay the same." for more)*
- These amounts can't be rounded to whole grams without moving the ratio, so they keep a decimal. *("kitchen measures" in place of "whole grams" with that setting)*
- Rounding to whole grams moves the ratio a little, to {ratio}. *(the same)*
- Then: fat {g} g · protein {g} g · net carbs {g} g · {kcal} kcal *("carbs" with total carbs)*
- Use these amounts *(button)*

If Balance fails:

- Balance didn't work. *(heading)*
- {a technical message, or "No answer came back."} Try again, or reload the page.

### When the goal can't be reached

A headline, then advice under it. {goal} is the goal ratio.

- This meal can't reach {goal}.
  A meal's ratio can't be higher than its fattiest ingredient's, and the fattiest here is {name} at {ratio}. Add a fattier food, such as butter or oil, or lower your goal.
- This meal can't reach {goal} with the amounts you're keeping and their limits.
  The highest it can reach is {ratio}. Let more amounts change or loosen their limits, or lower your goal.
- This meal can't get down to {goal}.
  A meal's ratio can't be lower than its leanest ingredient's, and the leanest here is {name} at {ratio}. Add a leaner food, such as lean meat, eggs or vegetables, or raise your goal.
- This meal can't get down to {goal} with the amounts you're keeping and their limits.
  The lowest it can reach is {ratio}. Let more amounts change or loosen their limits, or raise your goal.
- Reaching {goal} would take this meal to at least {kcal} kcal. *(or "down to {kcal} kcal or less."; or "Reaching {goal} would change this meal's calories too much." when the amount can't be worked out)*
  Balance keeps calories within 50% of what the meal has now, so at most {kcal} kcal here. Let more amounts change or loosen their limits, choose a goal closer to the meal's ratio, or set your own calorie limits in Goals. *("at least" when it would need fewer calories)*
- The ratio can be reached, but not within every limit.
  Loosen this limit: *("Loosen one of these limits:" for more than one), then one line for each:*
  - {Calories, Fat, Protein or Net carbs} of at least {amount}: the closest this meal can come at {goal} is {amount}. *("at most" for an upper limit; "Carbs" in place of "Net carbs" when carbs count as total carbs)*
  - {Calories, Fat, Protein or Net carbs} of at most {amount}: without it, the meal could reach the goal. *(when the closest can't be worked out)*
  - Calories within 50% of what the meal has now, so at most {kcal} kcal (or set your own limits in Goals): the closest this meal can come at {goal} is {kcal} kcal. *(the calorie range Balance keeps unless you set calorie limits)*
- These goals can't all be met together.
  The amounts you're keeping and the limits rule each other out. Let more amounts change, or loosen a limit.
- This meal has no ratio yet.
  The ratio compares fat with protein and carbs, and these ingredients can't supply any protein or carbs. Add a food that has some, or stop keeping one at zero.
- Add an ingredient first.
  Add the foods in your meal, then balance it. *(can't normally appear: Balance is off while the meal is empty)*
- Something in the meal isn't a valid number.
  Check the amounts, limits and goal. *(then a technical detail, if there is one)*
- This meal can't be balanced.
  (Reason: {internal code}.) *(for a problem the app doesn't know, which shouldn't happen)*

### Undo

These messages come with Undo:

- Amounts updated. *(after "Use these amounts")*
- Meal cleared.
- Removed {name}.
- Opened "{meal name}".
- Deleted "{meal name}".
- Filled in the label's zeros for {name}.
- Undo *(link)*

## Add an ingredient

- Add an ingredient *(heading)*
- Close **Read out**: the × button
- Barcode · Search foods · From a label *(tabs; **read out** as a group: "How to find it")*
- The food data couldn't load ({technical reason}). You can still enter values from a label. *(on the first two tabs)*

### Barcode

- Scan with the camera *(button)*
- Or type the barcode digits *(label)*
- All the digits under the bars, including the small ones at each end. *(help under the box)*
- Look up *(button)*
- Loading the food data…
- Looking it up…

The camera:

- Starting the camera…
- Hold a barcode inside the box.
- Light *(button, on phones whose camera has a light)*
- Stop the camera *(button; "Close" after a problem)*
- Camera picture **Read out**: the video
- The camera works only on a secure (https) page. Type the digits instead.
- This browser can't use the camera. Type the digits instead.
- The camera was blocked. Allow it for this page in the browser's settings, then try again.
- No camera was found. Type the digits instead.
- The barcode reader didn't load. Check the connection, or type the digits instead.
- The camera didn't start. Try again, or type the digits instead.

Looking it up:

- That isn't a valid barcode. Check the digits, including the small ones printed at the start and end.
- The lookup didn't work: there was a technical error. Try again, or enter it from the label. *(with an "Enter from the label" button)*
- The lookup didn't work: you're offline, and this barcode's product data isn't on this device yet. Try again online, or enter it from the label. (To look up any barcode offline, download all products in Goals while you're online.) *(the same, offline)*

Typed with digits missing:

- This product matches with digits added. Is it this one? *("These products match with digits added. Is it one of these?" for more than one)*
- {name} · {brand} · barcode {full barcode} ({what was added} added) *(each one, as a button; {what was added} is "the small first digit", "the small last digit" or "the small first and last digits")*
- If none of these is it, check the digits on the package.

Not in USDA's data:

- {barcode} isn't in the USDA data.
- That isn't in the USDA data. It's probably missing {what was added}, so the full barcode is most likely {barcode}. *(when digits seemed to be missing)*
- Asking Open Food Facts, a free, open database of food products…
- … Open Food Facts has it: *("has this product for it:" when digits were added; "…" is the sentence above)*
- … Open Food Facts doesn't have it either. Enter its values from the label. *("Check the digits on the package, or enter its values from the label." when digits were added)*
- Enter from the label *(button)*
- Couldn't reach Open Food Facts. *(with Try again and Enter from the label; "Couldn't reach Open Food Facts: you're offline." when offline)*

### A product's card

A product in USDA's data:

- {name}, with {brand} under it
- Barcode {barcode}
- Per serving ({amount} {unit}, {the label's household measure}) *(then a facts line)*
- Per 100 {unit} *(then a facts line)*
- Ratio on its own {ratio}
- {where the values come from} · see the record. Labels change: if your package shows different numbers, edit them to match.
- Compare with Open Food Facts *(link)* (sends the barcode to Open Food Facts)
- Add · Edit to match my package *(buttons)*

Notes on some products:

- The label rounds {calories, fat and carbs} down to 0; these values are USDA's lab measurements for "{lab food}". *(when the data build filled in the label's zeros; "the same kind of food" until the food's name has loaded)*
- The label rounds under 0.5 g per serving down to 0, so the zero {fat and carbs} could each really be up to {g} g per 100 {unit}. *(servings of 50 g or less)*
- The serving is so small that the label's zero {fat and carbs} say little about the amounts per 100 {unit}. *(servings under 0.5)*
- Its label, from New Zealand, lists fiber apart from carbohydrate. Here the fiber is added to the carbs, as US labels count them, so the label's carbohydrate is the net carbs. *(new; New Zealand products that list fiber)*

After "Compare with Open Food Facts":

- Asking Open Food Facts…
- Open Food Facts doesn't have this product.
- Couldn't reach Open Food Facts. Try again *(link; "Couldn't reach Open Food Facts: you're offline." when offline)*
- Compared with Open Food Facts *(heading)*
- Per serving ({amount} {unit}) *(the table's caption; "Per 100 {unit}" without a serving)*
- USDA · Open Food Facts *(columns)*
- Calories · Fat · Protein · Carbs · Fiber · Ratio on its own *(rows; – for a value not listed)*
- (they differ) **Read out** after a row whose values would print differently on a label *(the screen shows the row bold, in the warning color)*
- They agree, within the label's rounding.
- They differ in {calories and carbs}. Use the one that matches your package, or edit the values to match it.
- Open Food Facts doesn't say whether its values are per 100 g or per 100 ml, so they're taken as per 100 {unit}, like USDA's.
- USDA gives this product's values per 100 {unit} and Open Food Facts per 100 {other unit}, so they can't be compared directly. Open Food Facts' values: *(then its values, as on a card)*
- Open Food Facts' values don't add up: the calories don't fit the fat, protein and carbs.
- Open Food Facts has this product, but its nutrition facts can't be used.
- From Open Food Facts, last edited {14 Mar 2025}, under the Open Database License. *("Open Food Facts" links to the product's page)*
- Use the values from *(heading)*: USDA · Open Food Facts
- Open Food Facts' carbs include its fiber, added because the barcode is from outside the US and Canada, where labels mostly list fiber apart from carbohydrate. *(new; under the comparison, when that's so)*

A product from Open Food Facts:

- {name}, with {brand} under it *("Product {barcode}" when it has no name)*
- Barcode {barcode}
- Are these values per 100 g or per 100 ml? *(heading, when Open Food Facts doesn't say)*
- Open Food Facts doesn't say. Check the package: drinks and other liquids are usually per 100 ml.
- Per 100 g · Per 100 ml *(choices)*
- Per serving, Per 100 {unit} and Ratio on its own, as above *("Per 100 g or ml" until chosen)*
- Its barcode is from outside the US and Canada, where labels mostly list fiber apart from carbohydrate. Here the fiber is added to the carbs, as US labels count them, so the label's carbohydrate is the net carbs. *(new; when it lists fiber)*
- These values don't add up: the calories don't fit the fat, protein and carbs. Check them against your package, and edit them if they differ.
- From Open Food Facts, last edited {14 Mar 2025}, under the Open Database License.
- Add · Edit to match my package *(buttons)*
- Open Food Facts has this product, but its nutrition facts can't be used. Enter them from the label. *(with an "Enter from the label" button)*

A product you entered or corrected before:

- {name}, with {brand} under it
- Barcode {barcode} · your values from the package, saved on this device on {3 Dec 2026}
- Per serving, Per 100 {unit} and Ratio on its own, as above
- Add · Edit *(buttons)*

### Search foods

- Search foods without a barcode *(label)*
- such as egg, butter, broccoli *(placeholder in the box)*
- Loading the food list…
- The food list couldn't load ({technical reason}).
- No foods match.
- {n} matches: *("The first 30 matches:" when there are more)*
- {food} · per 100 g: fat {g} g · protein {g} g · carbs {g} g *(each result, as a button)*

A food picked:

- {food}
- Per 100 g and Ratio on its own, as on a product's card
- {where the values come from} · see the record
- Amount [box] g ≈ {household measure}
- {portion} · {grams} g *(buttons, such as "1 cup, chopped · 91 g"; **read out** as a group: "Set the amount to")*
- Add · Back to the results *(buttons)*

### From a label

- For barcode {barcode}. These values are saved on this device, so the barcode finds them next time. *(when it came from a barcode)*
- Name
- Brand (optional)
- Serving size [box] [g or ml] *(the unit's list is **read out** as "Serving size unit")*
- The weight or volume in brackets, such as "2 tbsp (30 g)". *(help under it)*
- Fiber on the label *(heading; new)*
- Part of the total carbohydrate (US and Canada) · Listed apart from the carbohydrate (Europe, Australia, New Zealand) *(choices, new; the first is chosen unless the product or its barcode is from elsewhere)*
- The fiber is added to the carbs, as US labels count them. *(new; when "Listed apart" is chosen)*
- Per serving, as the label shows it *(heading)*
- Calories kcal · Total fat g · Protein g · Total carbohydrate g · Dietary fiber (optional) g *("Carbohydrate" instead of "Total carbohydrate" when fiber is listed apart)*
- "<1 g" can be typed as it is; it counts as 0.5 g.
- Add *(button)*

Mistakes, shown under the field:

- Give it a name.
- Enter the serving size.
- Enter the serving size in {unit}, such as 30.
- Enter a number, such as 120. *(calories)*
- Enter a number, such as 5 or <1. *(fat, protein, carbs, fiber)*
- Enter the {fat, protein or total carbs} (0 if the label says 0). *("carbohydrate" instead of "total carbs" when fiber is listed apart)*
- Fiber can't be more than total carbs (fiber is part of the carbs on the label). *(not when fiber is listed apart)*
- The fat, protein and carbs add up to more than the serving weighs. Check the serving size. *(serving in g)*
- The fat, protein and carbs are too much for this serving. Check the serving size. *(serving in ml)*

Notes, once it can be added:

- {Fat} "{<1 g}" counts as 0.5 g. *(for each "<1" typed: Calories, Fat, Protein, Total carbs or Fiber; Carbohydrate when fiber is listed apart)*
- Calories are worked out from the fat, protein and carbs. *(calories left empty)*
- The calories ({n} kcal) don't fit the fat, protein and carbs, which give about {n} kcal. Check the numbers against the label. *(and, when the calories are impossible: "Until then, the app uses the calories worked out from them.")*

## A more precise match

Opened by "Find a more precise match" on an ingredient.

- A more precise match for {name} **Read out**: the section's name
- Pick the same kind of food from USDA's lab-measured foods. Its values fill in only the label's zeros, and only if they would still show as 0 for this label's serving.
- Search foods *(label; the box starts with words from the product's name)*
- Loading the food list… · The food list couldn't load ({technical reason}). · No foods match.
- {food} · per 100 g: fat {g} g · protein {g} g · carbs {g} g *(results)*
- Cancel *(button)*

After picking a food:

- "{food}" fits the label: it fills in {fat and carbs}.
- {amount} {unit} now *(then a facts line)*
- {amount} {unit} with these values *(then a facts line)*
- Its values are per 100 g; 1 ml is taken as 1 g. *("as {n} g, from its household measures" when it has them; for products in ml)*
- Its {calories and protein} differ from the label's, so it may not be the same kind of food. *("differs" for fat, protein or fiber alone)*
- "{food}" has no {fat and carbs} either, so there's nothing to fill in.
- "{food}" doesn't fit this label: a {serving} {unit} serving of it has {n} g of {fat}, which the label would show instead of 0. Pick a closer food, or keep the label's values. *("{n} kcal" for calories)*
- Use these values · Pick another food *(buttons)*

## Goals

- Goals *(heading)*
- Target ratio [box] : 1
- Grams of fat for every gram of protein and carbs together. *(help)*
- 1:1 · 1.5:1 · 2:1 · 3:1 · 4:1 *(buttons; **read out** as a group: "Common ratios")*
- Carbs count as *(heading)*: Net carbs (total carbs minus fiber) · Total carbs
- Balance rounds amounts to *(heading)*: Whole grams or ml, for a kitchen scale · Kitchen measures, for cooking without a scale
- ¼ tsp, ½ tbsp or ¼ cup, by the amount, and whole eggs, slices and other pieces (halves of big ones, such as a steak). Foods without such measures are still rounded to whole grams. *(with kitchen measures)*
- Limits for calories, protein, carbs or fat *(link that shows the limits)*
- Limits for this meal (optional) *(heading)*
- Balance keeps the whole meal within these too. Leave a box empty for no limit. Without calorie limits, it keeps calories within 50% of what the meal has now.
- At least · At most *(columns)*
- Calories kcal · Protein g · Net carbs g · Fat g *(rows; "Carbs" with total carbs; each box is **read out** as, for example, "Protein, at least (g)")*
- "At least" is more than "at most" for {protein and fat}.
- Done *(button)*

### Offline use (in Goals)

- Offline use *(heading)*
- Products you've looked up before work without a connection. *(until all are on the device)*
- Checking what's on this device…
- To look up any barcode offline, such as in a store without signal, download all products while you're online.
- Download all products ({57 MB}) *(button)*
- {n}% of the products are on this device. *(with "Download the rest ({n} MB)")*
- Downloading products… {n}% *(with a progress bar, **read out** as "Downloading products", and Stop)*
- Stopped. {n}% of the products are on this device. *(with "Download the rest ({n} MB)")*
- The download stopped: you're offline. {n}% of the products are on this device. *(with "Try again ({n} MB)")*
- The download stopped: the connection dropped, or this device is out of room. {n}% of the products are on this device. *(the same)*
- All products with a barcode are on this device, so any barcode can be looked up without a connection.
- Newer product data is available. *(with "Update them ({n} MB)")*
- Remove them from this device *(link)*
- Keeping products on this device needs the app's secure (https) address. *(on an http address)*

## Saved meals

- Saved meals *(heading)*
- Save this meal as *(label)* [such as Breakfast] *(placeholder)* Save *(button)*
- Add ingredients to save a meal. *(empty meal)*
- Saved "{name}".
- Saved, replacing the earlier "{name}".
- The meal couldn't be saved: the browser's storage is full or turned off.
- No saved meals yet. They're kept on this device only.
- {name} · {n} ingredients · goal {ratio} · saved {date} *("1 ingredient"; the date as in 4 Dec 2026)*
- Open · Delete *(buttons; Delete is **read out** as "Delete {name}")*
- Done *(button)*

### Day plan (in Saved meals, once a meal is saved)

- Day plan *(heading)*
- Balance works on each meal on its own. To change one, open it above, balance it, and save it again.
- {name} · {ratio} · {kcal} kcal · on target *(each meal of the day; in place of "on target": "below its goal of {goal}", "above its goal of {goal}", "on its goal, but outside a limit", "no protein or carbs yet", "check its limits" or "no ingredients")*
- Remove *(button after each meal; **read out** as "Remove {name} from the day plan")*
- The day · {ratio} · fat {g} g · protein {g} g · net carbs {g} g · {kcal} kcal *("carbs" when any meal counts total carbs)*
- All {n} meals are on target. *("{n} of {n} meals are on target." otherwise; only with two meals or more)*
- Some meals count total carbs, and others net carbs. *(when they differ)*
- Add a meal to the day *(label of a list of the saved meals)* Add *(button)*
- Added "{name}" to the day plan.
- Removed "{name}" from the day plan.
- The day plan couldn't be saved: the browser's storage is full or turned off.

## Where values come from

In an ingredient's Options and on cards:

- USDA Branded Foods, label data from {year}
- USDA Branded Foods, label data from {year}; zeros on the label filled in from USDA's lab values *(followed by ` for "{lab food}"` when you picked the food)*
- Open Food Facts, last edited {14 Mar 2025}
- USDA SR Legacy · USDA Foundation Foods · USDA survey foods (FNDDS) *(foods found by searching)*
- Entered from the label
- From your package, saved on this device
- see the record *(link to the food's page on USDA FoodData Central or Open Food Facts)*

## Numbers and units

- Facts line: {kcal} kcal · fat {g} g · protein {g} g · carbs {g} g · fiber {g} g (net carbs {g} g) *(the fiber part only when there's fiber)*
- Ratios: 2:1, 1.96:1; pure fat *(a food or meal without protein or carbs)*; – *(none yet)*
- Changes: +12, −30, 0
- Grams with one decimal under 10 g (5.4 g), whole above (32 g); calories whole (51 kcal)
- Household measures: ¼ tsp, 1½ tbsp, ⅓ cup, 2 cups; counts from the food's portions, such as 2 large, 1 slice, 3 slices
- 1 serving *(the portion button for a product's serving when its label gives no household measure)*

## Technical messages

They show inside the messages above, only when something is broken:

- couldn't load the food data ({file}: {status code})
- the food data is missing; build it with Food_Data/food_data.py
- the food data is in format {n}, but this app reads format {n}
- Balance's own errors, as they come

## Decided (4 Dec 2026)

From your notes on "Things I noticed", now in the app:

1. Dates read "29 Oct 2026" everywhere: the footer, Open Food Facts' "last edited", your saved products and saved meals.
2. In Balance's explanations, a carbs limit is "Net carbs" when carbs count as net carbs, as in Goals.
3. "Couldn't reach Open Food Facts." without the technical reason; offline, it says "Couldn't reach Open Food Facts: you're offline."
4. A lookup that fails for anything but being offline says "there was a technical error" (see "Looking it up"); the details go to the browser's console.
