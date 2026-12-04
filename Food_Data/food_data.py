"""
Build the food data for the keto meal-builder web app from USDA FoodData Central
JSON downloads.

Output (default: app/public/data/ in this repository):
  meta.json           dataset versions, field lists, counts and the barcode file scheme
  generic.json        SR Legacy, Foundation and FNDDS foods (no barcodes), for offline search
  barcodes/NNN.json   branded products keyed by 14-digit GTIN, split into 1,000 small files
                      by three digits of the barcode, so the app downloads one file per scan

Nutrient values are per 100 g, except branded products whose "basis" is "ml":
USDA reports those per 100 ml.

Put each JSON download from https://fdc.nal.usda.gov/ (the .zip, no need to unzip it)
in its folder: Food_Data/Branded, Foundation_Foods, SR_Legacy and FNDDS.

Usage:
  python Food_Data/food_data.py              # use the newest download in each folder
  python Food_Data/food_data.py --out DIR    # write the output somewhere else
"""

from __future__ import annotations

import argparse
import collections
import contextlib
import datetime as dt
import io
import json
import re
import sys
import zipfile
from pathlib import Path

FOOD_DATA_DIR = Path(__file__).resolve().parent
DEFAULT_OUT = FOOD_DATA_DIR.parent / "app" / "public" / "data"
FORMAT_VERSION = 1

# name -> (folder under Food_Data/, top-level JSON key, download name pattern (.zip or .json))
DATASETS = {
    "branded": ("Branded", "BrandedFoods", "*branded_food_json_*"),
    "foundation": ("Foundation_Foods", "FoundationFoods", "*foundation_food_json_*"),
    "sr_legacy": ("SR_Legacy", "SRLegacyFoods", "*sr_legacy_food_json_*"),
    "fndds": ("FNDDS", "SurveyFoods", "*survey_food_json_*"),
}
# generic dataset -> short source tag stored with each food
GENERIC_SOURCES = {"sr_legacy": "sr", "foundation": "foundation", "fndds": "fndds"}

# A branded record lists these in order, leaving out trailing nulls: a reader takes a missing
# field as null (most records have no `precise` or `labelCarbs`).
BRANDED_FIELDS = ["name", "brand", "basis", "kcal", "fat", "protein", "carbs", "fiber",
                  "serving", "servingUnit", "household", "fdcId", "updatedYear", "precise",
                  "labelCarbs"]
GENERIC_FIELDS = ["id", "name", "source", "kcal", "fat", "protein", "carbs", "fiber", "portions"]
PORTION_FIELDS = ["label", "grams"]
MAX_PORTIONS = 6

# Barcode files: a GTIN-14 key's digits [SHARD_START:SHARD_END] name its file.
# These are the last digits before the check digit, which are spread evenly.
SHARD_START, SHARD_END = 10, 13


# ----------------------------------------------------------------------------- nutrients

# USDA nutrient IDs for each value we keep, in priority order: the first one present wins.
NUTRIENT_IDS = {
    "kcal": (1008, 2048, 2047, 1062),  # Energy (kcal); Atwater specific; Atwater general; Energy (kJ)
    "fat": (1004, 1085),               # Total lipid (fat); Total fat (NLEA)
    "protein": (1003, 1053),           # Protein; Adjusted protein
    "carbs": (1005, 1050, 2039),       # Carbohydrate, by difference; by summation; Carbohydrates
    "fiber": (1079, 2033),             # Fiber, total dietary; Total dietary fiber (AOAC 2011.25)
}
NUTRIENTS = tuple(NUTRIENT_IDS)
REQUIRED = ("kcal", "fat", "protein", "carbs")

_GRAMS_PER_UNIT = {"g": 1.0, "mg": 1e-3, "µg": 1e-6, "ug": 1e-6, "mcg": 1e-6}
_KCAL_PER_UNIT = {"kcal": 1.0, "kj": 1 / 4.184}


def _standard_amount(amount, unit_name, kind):
    """Convert to grams (kind "mass") or kcal (kind "energy"); None if the unit doesn't fit."""
    table = _KCAL_PER_UNIT if kind == "energy" else _GRAMS_PER_UNIT
    factor = table.get(str(unit_name or "").strip().lower())
    return None if factor is None else float(amount) * factor


def extract_nutrients(food_nutrients):
    """Pick kcal, fat, protein, carbs and fiber (per 100 g or ml) from a USDA foodNutrients list."""
    by_id = {}
    for entry in food_nutrients or ():
        nutrient = entry.get("nutrient") or {}
        nid, amount = nutrient.get("id"), entry.get("amount")
        if nid is not None and amount is not None and nid not in by_id:
            by_id[nid] = (amount, nutrient.get("unitName"))

    values = {}
    for name, ids in NUTRIENT_IDS.items():
        kind = "energy" if name == "kcal" else "mass"
        values[name] = None
        for nid in ids:
            if nid in by_id:
                converted = _standard_amount(*by_id[nid], kind)
                if converted is not None:
                    values[name] = converted
                    break
    return values


def atwater_kcal(values):
    """Energy estimated from the macros with the general 9-4-4 factors (missing values count as 0)."""
    return 9 * (values["fat"] or 0) + 4 * ((values["protein"] or 0) + (values["carbs"] or 0))


def check_values(values, basis="g"):
    """
    Check a food's values, filling in gaps only where the answer is certain enough.

    Returns (problem, repairs): problem is None when the food is usable, and repairs
    lists what was filled in. Changes `values` in place.
      - Small negative amounts (down to -1 g) come from USDA computing carbs "by
        difference" and are set to 0.
      - A missing fat, protein or carbs value is set to 0 only when the reported energy
        is already accounted for by the other macros (e.g. an oil listing only its fat).
      - Missing energy, or energy above what pure fat could have (label rounding on a
        tiny serving), is replaced by the 9-4-4 estimate.
    """
    repairs = []
    for name in NUTRIENTS:
        if values[name] is not None and -1.0 <= values[name] < 0:
            values[name] = 0.0
            repairs.append("small negative value set to 0")
    if any(value is not None and value < 0 for value in values.values()):
        return "negative value", repairs

    missing = [name for name in ("fat", "protein", "carbs") if values[name] is None]
    if missing:
        if values["kcal"] is None:
            return "missing kcal and " + " and ".join(missing), repairs
        if abs(values["kcal"] - atwater_kcal(values)) > max(10.0, 0.1 * values["kcal"]):
            return "missing " + " and ".join(missing), repairs
        for name in missing:
            values[name] = 0.0
        repairs.append("missing macro set to 0 (energy accounted for)")

    # 100 g of food can't hold more than 100 g of nutrients (allowing for rounding);
    # 100 ml of a liquid such as syrup can weigh much more than 100 g.
    if values["fat"] + values["protein"] + values["carbs"] > (105 if basis == "g" else 160):
        return "fat + protein + carbs too high", repairs
    if values["kcal"] is None:
        values["kcal"] = atwater_kcal(values)
        repairs.append("missing energy estimated from macros")
    elif values["kcal"] > (950 if basis == "g" else 1000):
        values["kcal"] = atwater_kcal(values)
        repairs.append("impossible energy replaced by estimate")
    return None, repairs


def clean_fiber(values):
    """Fiber is part of total carbs; if it's larger, one value is wrong, so drop fiber. True if dropped."""
    if values["fiber"] is not None and values["fiber"] > values["carbs"] + 0.5:
        values["fiber"] = None
        return True
    return False


def label_carbs(food):
    """
    How the product's label counts carbohydrate: "available" (without fiber) for New Zealand
    labels, None for US ones, whose total carbohydrate includes fiber. The app shows the label's
    own numbers from it when the user edits a product to match the package.
    """
    return "available" if food.get("marketCountry") == "New Zealand" else None


def add_back_nz_fiber(values, food):
    """
    New Zealand labels give carbohydrate without fiber (FSANZ's "available carbohydrate"),
    where US labels' total carbohydrate includes it, and USDA's New Zealand records keep the
    label's number. Checked against US products (2026-12-04): their calories fit fiber counted
    on its own, 9% of those listing fiber have more fiber than carbs (0.3% of US records), and
    their oats and bran flakes match US ones only with the fiber added. So fiber is added back:
    carbs are then total carbs, as everywhere else, and net carbs don't take it off twice. (The
    few that print carbs the US way then get net carbs that are too high: the safe side.)
    True if added.
    """
    if label_carbs(food) != "available" or values["carbs"] is None or values["fiber"] is None:
        return False
    values["carbs"] += values["fiber"]
    return True


def energy_mismatch(values):
    """True when reported energy is far from the 4-4-9 estimate, beyond what label rounding explains."""
    estimate = 9 * values["fat"] + 4 * (values["protein"] + values["carbs"])
    return abs(values["kcal"] - estimate) > max(40.0, 0.25 * max(values["kcal"], estimate))


# ----------------------------------------------------------------------------- label zeros

# US labels may show anything under 0.5 g per serving as 0 g (under 5 kcal as 0 kcal), so a
# product with a small serving can list zeros that add up in larger amounts: heavy cream's
# label says 0 g carbs per tablespoon, but cream has about 2.8 g per 100 g. For these common
# foods, when a product's name says clearly what it is, zeros on its label are replaced by
# USDA's lab-measured values for the same food, but only when those are also under the
# label's limits; otherwise the product differs from the lab sample and the label wins.
# Each entry: (kind, name pattern, names it rules out, SR Legacy fdcId, grams per ml).
# SR Legacy is no longer updated, so these ids never change. The first matching entry wins.
LABEL_ZERO_LIMITS = {"kcal": 5.0, "fat": 0.5, "protein": 0.5, "carbs": 0.5}
_NOT_DAIRY = r"plant|vegan|non-?dairy|dairy-? ?free|almond|oat|soy|coconut|cashew"
_NOT_PLAIN_JUICE = (r"\b(?:sweetened|lemonade|limeade|drinks?|cocktail|beverage|soda|tea|water|sparkling|"
                    r"mix|syrup|pepper|seasoning|sauce|dressing|marinade|with|in|honey|ginger|cayenne|kombucha|"
                    r"smoothie|shots?|cleanse|frozen|pie|cookies?|candy|margarita|mojito|cordial|zest|"
                    r"powder|crystallized|peach\w*|pears?|fruits?|apples?|grapes?|cherr\w*|pineapple|mango|"
                    r"berr\w*|orange|tomato\w*|vegetables?|tuna|fish|chicken|olives?)\b")
_COOKING_SPRAY = r"^(?=.*\bspray\b)(?=.*\b(?:oil|cooking|no-?stick|non-?stick)\b)"
_NOT_PLAIN_SPRAY = (r"\b(?:baking|flour|truffle|basil|garlic|herbs?|lemon|lime|vinegar|balsamic|whipped|"
                    r"cream|sweetener|aminos|soy|smoke|chili|chipotle|sesame|hair|body|skin)\b")
LABEL_ZERO_FOODS = [
    ("heavy cream", r"\bheavy (?:whipping )?cream\b|\bwhipping cream\b",
     rf"\b(?:{_NOT_DAIRY}|ice|sour|cheese|sauce|soup|whipped|topping|creamer|light|powder|chocolate|"
     r"caramel|liqueur|frosting)\b", 170859, 1.0),       # Cream, fluid, heavy whipping
    ("half and half", r"\bhalf ?(?:and|&|n'?) ?half\b",
     rf"\b(?:{_NOT_DAIRY}|fat-? ?free|nonfat|creamers?|coffee|brew|flavou?red|vanilla|hazelnut|caramel|"
     r"sweet|better|tea|lemonade|iced|mix|drinks?|enhancer|gum|energy|juice|soda|berry|honey)\b",
     171255, 1.0),                                       # Cream, fluid, half and half
    ("eggs", r"\beggs\b",
     r"\b(?:noodles?|rolls?|nog|salad|substitutes?|beaters|whites|yolks?|liquid|scrambl\w*|bites|"
     r"patt(?:y|ies)|sandwich\w*|bagels?|pasta|chocolate|candy|easter|dye|boiled|deviled|pickled|quail|"
     r"duck|toy|kit|frittata|omelet\w*|burrito|wraps?|benedict|rice|dumplings?|soup|custard|tart|cake|"
     r"bread|cookies?|crackers?|chips|sauce|seasoning|treats?|dried|powder\w*|dehydrated|freeze)\b",
     171287, 1.0),                                       # Egg, whole, raw, fresh
    ("butter", r"^[^,]*\bbutter(?: sticks?| quarters)?\s*(?:,|$)",
     r"\b(?:peanut|almond|cashew|nuts?|seeds?|sunflower|soy|apple|apricot|pumpkin|pear|peach|plum|fruit|"
     r"cookies?|cocoa|cacao|shea|body|flavou?r(?:ed)?|popcorn|garlic|honey|maple|cinnamon|herbs?|truffle|"
     r"spread|whipped|ghee|clarified|plant|vegan|coconut|margarine|buttery|pecan|caramel|toffee|sugar|rum|"
     r"chocolate|marinade|sauce|biscuits?|bread|lettuce|beans?|squash|milk|cups?|tahini|sesame|hazelnut|"
     r"pistachio|macadamia|walnut|crunchy|creamy|brown)\b", 173410, 1.0),       # Butter, salted
    ("mayonnaise", r"\b(?:mayonnaise|mayo)\b",
     r"\b(?:light|lite|reduced|low|fat-? ?free|half|vegan|plant|egg-? ?free|eggless|chipotle|sriracha|"
     r"spicy|garlic|aioli|wasabi|truffle|pesto|honey|mustard|dressing|sauce|dip|salad|sandwich|spread|"
     r"whipped|flavou?red|lemon|lime|herbs?|bacon|ranch|tartar|horseradish|chili|jalapeno|buffalo|"
     r"cilantro|curry|ketchup)\b", 171009, 1.0),          # Salad dressing, mayonnaise, regular
    ("lemon juice", r"\blemon juice\b", _NOT_PLAIN_JUICE, 167748, 1.0),   # Lemon juice from concentrate, bottled
    ("lime juice", r"\blime juice\b", _NOT_PLAIN_JUICE, 168157, 1.0),     # Lime juice, bottled, unsweetened
    ("cooking spray", _COOKING_SPRAY + r".*\bavocado\b", _NOT_PLAIN_SPRAY, 173573, 0.92),   # Oil, avocado
    ("cooking spray", _COOKING_SPRAY + r".*\bcoconut\b", _NOT_PLAIN_SPRAY, 171412, 0.92),   # Oil, coconut
    ("cooking spray", _COOKING_SPRAY + r".*\bolive\b", _NOT_PLAIN_SPRAY, 171413, 0.92),     # Oil, olive
    ("cooking spray", _COOKING_SPRAY, _NOT_PLAIN_SPRAY, 172336, 0.92),   # Oil, canola (most sprays)
    ("mustard", r"\bmustard\b",
     r"\b(?:greens?|seeds?|powder|(?<!stone )ground mustard|dry|oil|honey|sweet|maple|bbq|barbecue|sauce|"
     r"dressing|dip|pretzels?|sausages?|vinaigrette|glaze|marinade|seasoning|rub|pickles?|relish|chicken|"
     r"pork|salmon|cabbage|potato|salad|aioli|mayo(?:nnaise)?|ketchup|horseradish|wasabi|beer|whiskey|"
     r"bourbon|cranberry|fig|apricot|cherry|jalapeno|chipotle|habanero|garlic|truffle|miso|curry|hot|"
     r"spinach|flour|sardines?|herring|tuna|mackerel|in)\b", 172234, 1.0),   # Mustard, prepared, yellow
    ("bacon", r"\bbacon\b",
     r"\b(?:turkey|chicken|beef|vegan|plant|veggie|meatless|tempeh|coconut|mushroom|bits|pieces|crumbles|"
     r"topping|jam|chutney|flavou?r(?:ed)?|seasoning|salt|dip|dressing|sauce|ranch|burgers?|sandwich\w*|"
     r"wraps?|biscuits?|quiche|salad|soup|potato\w*|beans|cheese|cheddar|chips|crackers?|popcorn|candy|"
     r"chocolate|caramel|syrup|onions?|ketchup|mayo|wrapped|stuffed|jalapenos?|scallops|dates|shrimp|"
     r"meatballs|sausages?|eggs?|bites|kale|brussels|green|bbq|barbecue|spread|gravy|pizza|pasta|ramen|"
     r"rice|cornbread|grits|fries|tots|pierogi|dumplings?|filets?|chops?|loin|tenderloin|ham|canadian|"
     r"pancetta|lardons?|ends|jerky|dog|treats?)\b", 168322, 1.0),   # Pork, cured, bacon, cooked, pan-fried
]
_LABEL_ZERO_RULES = [(kind, re.compile(pattern, re.IGNORECASE), re.compile(ruled_out, re.IGNORECASE),
                      fdc_id, grams_per_ml)
                     for kind, pattern, ruled_out, fdc_id, grams_per_ml in LABEL_ZERO_FOODS]
LABEL_ZERO_IDS = {entry[3] for entry in LABEL_ZERO_FOODS}


def label_zero_food(name):
    """(kind, SR Legacy fdcId, grams per ml) of the LABEL_ZERO_FOODS entry a product name matches, or None."""
    for kind, pattern, ruled_out, fdc_id, grams_per_ml in _LABEL_ZERO_RULES:
        if pattern.search(name) and not ruled_out.search(name):
            return kind, fdc_id, grams_per_ml
    return None


def fill_label_zeros(values, basis, serving, lab, grams_per_ml=1.0):
    """
    Replace zeros on a label with lab-measured values when they agree with the label.

    `values` are per 100 g or 100 ml (`basis`), `serving` is the label's serving size in
    the same unit (None if unknown), and `lab` holds the lab values per 100 g. Changes
    `values` in place and returns the names replaced, or [] if the label rules the lab
    values out (or there is nothing to replace).
    """
    if not serving or serving <= 0:
        return []
    scale = grams_per_ml if basis == "ml" else 1.0
    fills = {}
    for name, limit in LABEL_ZERO_LIMITS.items():
        if values[name] == 0 and lab.get(name):
            amount = lab[name] * scale
            if amount * serving / 100 >= limit:
                return []
            fills[name] = amount
    if "carbs" in fills and not values["fiber"] and lab.get("fiber"):
        fills["fiber"] = lab["fiber"] * scale   # fiber is part of the carbs just filled in
    values.update(fills)
    return list(fills)


def compact(value):
    """Round to 2 decimals and drop a trailing .0, to keep the files small."""
    if value is None:
        return None
    rounded = round(float(value), 2)
    return int(rounded) if rounded.is_integer() else rounded


# ----------------------------------------------------------------------------- barcodes

def gtin_check_digit(body):
    """GS1 check digit for the digits of a barcode without its last (check) digit."""
    total = sum(int(d) * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(body)))
    return str((10 - total % 10) % 10)


def is_valid_gtin(code):
    return (len(code) >= 8 and code.isascii() and code.isdigit()
            and gtin_check_digit(code[:-1]) == code[-1])


def expand_upce(code):
    """Expand an 8-digit UPC-E code to its 12-digit UPC-A form; None if it isn't valid UPC-E."""
    if len(code) != 8 or not code.isascii() or not code.isdigit() or code[0] not in "01":
        return None
    system, d, check = code[0], code[1:7], code[7]
    last = d[5]
    if last in "012":
        body = d[0:2] + last + "0000" + d[2:5]
    elif last == "3":
        body = d[0:3] + "00000" + d[3:5]
    elif last == "4":
        body = d[0:4] + "00000" + d[4]
    else:
        body = d[0:5] + "0000" + last
    upca = system + body + check
    return upca if is_valid_gtin(upca) else None


def barcode_keys(raw):
    """
    The 14-digit GTIN keys a barcode should be looked up under ([] if it isn't valid).

    UPC-A, EAN-13 and GTIN-14 codes (including ones whose leading zeros were dropped) are
    left-padded with zeros. An 8-digit code may be EAN-8 or UPC-E, so it maps to every
    reading whose check digit is valid. All zeros, a placeholder in some USDA records, isn't
    valid either. The web app must give identical results; see test_vectors/barcodes.json.
    """
    digits = "".join(ch for ch in str(raw or "") if ch in "0123456789")
    if len(digits) > 14:
        excess = len(digits) - 14
        if digits[:excess].strip("0"):
            return []
        digits = digits[excess:]
    if len(digits) < 8 or not digits.strip("0"):
        return []
    keys = []
    padded = digits.zfill(14)
    if is_valid_gtin(padded):
        keys.append(padded)
    if len(digits) == 8:
        upca = expand_upce(digits)
        if upca and upca.zfill(14) not in keys:
            keys.append(upca.zfill(14))
    return keys


def shard_of(key):
    return key[SHARD_START:SHARD_END]


# ----------------------------------------------------------------------------- reading

@contextlib.contextmanager
def open_download(path):
    """Open a download as text, reading the JSON file inside it if it's a .zip."""
    path = Path(path)
    if path.suffix.lower() != ".zip":
        with open(path, encoding="utf-8") as fh:
            yield fh
        return
    with zipfile.ZipFile(path) as archive:
        members = [m for m in archive.namelist() if m.lower().endswith(".json")]
        if len(members) != 1:
            raise ValueError(f"{path} should contain exactly one .json file, found {members}")
        with archive.open(members[0]) as raw:
            yield io.TextIOWrapper(raw, encoding="utf-8")


def iter_foods(path, key, chunk_size=1 << 20):
    """Yield each food in a FoodData Central download ({"<key>": [food, ...]}) without loading it all."""
    decoder = json.JSONDecoder()
    with open_download(path) as fh:
        buf = fh.read(chunk_size)
        while True:   # find the opening bracket of the food list
            marker = buf.find(f'"{key}"')
            bracket = buf.find("[", marker) if marker >= 0 else -1
            if bracket >= 0:
                break
            more = fh.read(chunk_size)
            if not more or len(buf) > 1 << 16:
                raise ValueError(f'{path} does not start with a "{key}" list')
            buf += more
        pos = bracket + 1
        while True:
            # skip whitespace and commas between foods, reading more when needed
            while True:
                while pos < len(buf) and buf[pos] in " \t\r\n,":
                    pos += 1
                if pos < len(buf):
                    break
                more = fh.read(chunk_size)
                if not more:
                    raise ValueError(f"{path} ended before its food list was closed")
                buf, pos = more, 0
            if buf[pos] == "]":
                return
            while True:
                try:
                    food, end = decoder.raw_decode(buf, pos)
                    break
                except json.JSONDecodeError:
                    more = fh.read(chunk_size)
                    if not more:
                        raise
                    buf, pos = buf[pos:] + more, 0
            yield food
            pos = end
            if pos > chunk_size:
                buf, pos = buf[pos:], 0


def release_of(path):
    """Release date in a download's file name, e.g. "2026-10-29" or "2018-04"."""
    match = re.search(r"_(\d{4}-\d{2}(?:-\d{2})?)\.(?:zip|json)$", Path(path).name, re.IGNORECASE)
    return match.group(1) if match else "unknown"


def find_download(name):
    """Newest download for a dataset; for the same release, an unzipped .json is faster to read."""
    folder, _, pattern = DATASETS[name]
    candidates = [p for p in (FOOD_DATA_DIR / folder).glob(pattern)
                  if p.suffix.lower() in (".zip", ".json")]
    if not candidates:
        raise SystemExit(f"No {name} download found in Food_Data/{folder}/ (see README.md).")
    return max(candidates, key=lambda p: (release_of(p), p.suffix.lower() == ".json"))


def iso_date(text):
    text = str(text or "")
    match = re.match(r"(\d{1,2})/(\d{1,2})/(\d{4})", text)
    if match:
        return f"{match[3]}-{int(match[1]):02d}-{int(match[2]):02d}"
    match = re.match(r"\d{4}-\d{2}-\d{2}", text)
    return match.group(0) if match else ""


# ----------------------------------------------------------------------------- building

def basis_of(serving_unit):
    """USDA gives nutrients per 100 ml when the serving size is in ml, otherwise per 100 g."""
    return "ml" if str(serving_unit or "").strip().lower() in ("ml", "mlt") else "g"


def _clean_text(text):
    return " ".join(str(text).split()) if text else None


def updated_year(food):
    """Year the brand owner last updated a product's data, so the app can show how old a label is."""
    for field in ("modifiedDate", "availableDate", "publicationDate"):
        date = iso_date(food.get(field))
        if date:
            return int(date[:4])
    return None


def branded_record(food, stats, examples, lab_foods=None):
    """
    Turn one branded product into (keys, rank, record), or None if it can't be used.

    `lab_foods` maps the LABEL_ZERO_FOODS ids to their values per 100 g, for replacing
    zeros on labels (see fill_label_zeros).
    """
    keys = barcode_keys(food.get("gtinUpc"))
    if not keys:
        stats["skipped: no valid barcode"] += 1
        return None
    name = _clean_text(food.get("description"))
    if not name:
        stats["skipped: no name"] += 1
        return None
    unit = str(food.get("servingSizeUnit") or "").strip().lower()
    basis = basis_of(unit)
    values = extract_nutrients(food.get("foodNutrients"))
    fiber_added = add_back_nz_fiber(values, food)
    problem, repairs = check_values(values, basis)
    if problem:
        stats[f"skipped: {problem}"] += 1
        if len(examples[problem]) < 3:
            examples[problem].append(f"{name} (fdcId {food.get('fdcId')})")
        return None

    stats[f"kept, per 100 {basis}"] += 1
    if fiber_added:
        stats["kept, New Zealand label: fiber added to carbs"] += 1
    for repair in dict.fromkeys(repairs):
        stats[f"kept, {repair}"] += 1
        if len(examples[repair]) < 3:
            examples[repair].append(f"{name} (fdcId {food.get('fdcId')})")
    if not unit:
        stats["kept, no serving unit (assumed per 100 g)"] += 1
    if clean_fiber(values):
        stats["kept, fiber dropped (larger than carbs)"] += 1
    if energy_mismatch(values):
        stats["kept, energy far from 4-4-9 estimate"] += 1
        if len(examples["energy mismatch"]) < 3:
            examples["energy mismatch"].append(
                f"{name}: {compact(values['kcal'])} kcal vs fat {compact(values['fat'])}, "
                f"protein {compact(values['protein'])}, carbs {compact(values['carbs'])}")

    precise = None
    has_zero = any(values[n] == 0 for n in LABEL_ZERO_LIMITS)
    match = label_zero_food(name) if lab_foods and has_zero else None
    if match and match[1] in lab_foods:
        kind, lab_id, grams_per_ml = match
        serving_unit = {"grm": "g", "mlt": "ml"}.get(unit, unit)
        serving = food.get("servingSize") if serving_unit == basis else None
        filled = fill_label_zeros(values, basis, serving, lab_foods[lab_id], grams_per_ml)
        if filled:
            precise = [lab_id, filled]
            stats[f"kept, label zeros from lab values: {kind}"] += 1
            if len(examples[f"label zeros from lab values: {kind}"]) < 3:
                examples[f"label zeros from lab values: {kind}"].append(f"{name} ({', '.join(filled)})")
        else:   # the label rules the lab values out, or they're 0 too
            stats[f"kept, label zeros kept: {kind}"] += 1

    record = [
        name,
        _clean_text(food.get("brandName")) or _clean_text(food.get("brandOwner")),
        basis,
        *(compact(values[n]) for n in NUTRIENTS),
        compact(food.get("servingSize")),
        {"mlt": "ml", "grm": "g"}.get(unit, unit) or None,
        _clean_text(food.get("householdServingFullText")),
        food.get("fdcId"),
        updated_year(food),
        precise,
        label_carbs(food),
    ]
    while record[-1] is None:   # trailing nulls are left out (see BRANDED_FIELDS)
        record.pop()
    rank = (
        not food.get("discontinuedDate"),
        iso_date(food.get("modifiedDate")),
        iso_date(food.get("availableDate")),
        iso_date(food.get("publicationDate")),
        int(food.get("fdcId") or 0),
    )
    return keys, rank, record


def build_branded(path, stats, examples, lab_foods=None):
    """Map every usable barcode to its product, keeping the newest record when one repeats."""
    best = {}
    for food in iter_foods(path, DATASETS["branded"][1]):
        stats["read"] += 1
        result = branded_record(food, stats, examples, lab_foods)
        if result is None:
            continue
        keys, rank, record = result
        for key in keys:
            current = best.get(key)
            if current is not None:
                stats["barcode seen more than once (newest kept)"] += 1
            if current is None or rank > current[0]:
                best[key] = (rank, record)
    return {key: record for key, (_, record) in best.items()}


def portions_of(food):
    """Household measures such as ["1 cup", 240], from a USDA foodPortions list."""
    portions, seen = [], set()
    for portion in food.get("foodPortions") or ():
        grams = portion.get("gramWeight")
        unit = _clean_text((portion.get("measureUnit") or {}).get("name"))
        if not grams or grams <= 0 or (unit or "").upper() == "RACC":   # RACC: a regulatory amount
            continue
        label = _clean_text(portion.get("portionDescription")) or ""
        if not label or label.lower().startswith("quantity not specified"):
            parts = []
            amount = portion.get("amount") or portion.get("value")
            if isinstance(amount, (int, float)) and amount > 0:
                parts.append(f"{amount:g}")
            if unit and unit.lower() != "undetermined":
                parts.append(unit)
            modifier = _clean_text(portion.get("modifier"))
            if modifier and not modifier.isdigit():   # FNDDS modifiers are numeric codes
                parts.append(modifier)
            label = " ".join(parts)
        if not label or label.lower().startswith("quantity not specified") or label in seen:
            continue
        seen.add(label)
        portions.append([label, compact(grams)])
        if len(portions) >= MAX_PORTIONS:
            break
    return portions


def build_generic(paths, stats, examples):
    """Foods without barcodes from SR Legacy, Foundation and FNDDS, values per 100 g."""
    foods = []
    for dataset, path in paths.items():
        source = GENERIC_SOURCES[dataset]
        counts = stats[source]
        for food in iter_foods(path, DATASETS[dataset][1]):
            counts["read"] += 1
            name = _clean_text(food.get("description"))
            values = extract_nutrients(food.get("foodNutrients"))
            problem, repairs = check_values(values) if name else ("no name", [])
            if problem:
                counts[f"skipped: {problem}"] += 1
                if len(examples[f"{source}: {problem}"]) < 3:
                    examples[f"{source}: {problem}"].append(f"{name} (fdcId {food.get('fdcId')})")
                continue
            counts["kept"] += 1
            for repair in dict.fromkeys(repairs):
                counts[f"kept, {repair}"] += 1
            if clean_fiber(values):
                counts["kept, fiber dropped (larger than carbs)"] += 1
            if energy_mismatch(values):
                counts["kept, energy far from 4-4-9 estimate"] += 1
            foods.append([food.get("fdcId"), name, source,
                          *(compact(values[n]) for n in NUTRIENTS), portions_of(food)])
    foods.sort(key=lambda f: (f[1].lower(), f[2], f[0]))
    return foods


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n",
                    encoding="utf-8")


def write_output(out, generic, barcodes, releases):
    shards = collections.defaultdict(dict)
    for key in sorted(barcodes):
        shards[shard_of(key)][key] = barcodes[key]

    barcode_dir = out / "barcodes"
    if barcode_dir.is_dir():   # remove files from an earlier build (only our own NNN.json files)
        for old in barcode_dir.glob("[0-9][0-9][0-9].json"):
            old.unlink()
    size = 0   # of all the barcode files, which the app can download for offline use
    for shard, items in shards.items():
        write_json(barcode_dir / f"{shard}.json", {"items": items})
        size += (barcode_dir / f"{shard}.json").stat().st_size
    write_json(out / "generic.json", {"foods": generic})

    meta = {
        "formatVersion": FORMAT_VERSION,
        "built": dt.date.today().isoformat(),
        "sources": releases,
        "per": "Values are per 100 g, or per 100 ml for branded products whose basis is ml.",
        "generic": {"file": "generic.json", "fields": GENERIC_FIELDS,
                    "portionFields": PORTION_FIELDS, "count": len(generic)},
        "barcodes": {"dir": "barcodes", "keyLength": 14, "shardStart": SHARD_START,
                     "shardEnd": SHARD_END, "fields": BRANDED_FIELDS, "count": len(barcodes),
                     "products": len({record[BRANDED_FIELDS.index("fdcId")] for record in barcodes.values()}),
                     "files": len(shards), "bytes": size},
    }
    write_json(out / "meta.json", meta)
    return meta


def _print_counts(title, counts):
    print(title)
    for label, count in sorted(counts.items(), key=lambda item: (not item[0].startswith("read"), item[0])):
        print(f"  {label:<48} {count:>10,}")


def main(argv=None):
    parser = argparse.ArgumentParser(description="Build the web app's food data from USDA downloads.")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="output folder")
    args = parser.parse_args(argv)

    paths = {name: find_download(name) for name in DATASETS}
    releases = {name: release_of(path) for name, path in paths.items()}
    for name, path in paths.items():
        print(f"{name:<11} {path.name}")

    examples = collections.defaultdict(list)
    generic_stats = collections.defaultdict(collections.Counter)
    generic = build_generic({n: p for n, p in paths.items() if n in GENERIC_SOURCES},
                            generic_stats, examples)
    lab_foods = {food[0]: dict(zip(NUTRIENTS, food[3:3 + len(NUTRIENTS)]))
                 for food in generic if food[0] in LABEL_ZERO_IDS}
    missing = LABEL_ZERO_IDS - set(lab_foods)
    if missing:
        print(f"Warning: SR Legacy foods {sorted(missing)} not found; their label zeros stay as they are.")
    branded_stats = collections.Counter()
    barcodes = build_branded(paths["branded"], branded_stats, examples, lab_foods)

    meta = write_output(args.out, generic, barcodes, releases)

    print()
    for source, counts in generic_stats.items():
        _print_counts(f"Generic foods: {source}", counts)
    _print_counts("Branded foods", branded_stats)
    print("\nExamples")
    for label, items in sorted(examples.items()):
        print(f"  {label}:")
        for item in items:
            print(f"    {item}")
    print(f"\nWrote {meta['generic']['count']:,} generic foods and {meta['barcodes']['count']:,} "
          f"barcodes ({meta['barcodes']['products']:,} products, {meta['barcodes']['files']} files) "
          f"to {args.out}")


if __name__ == "__main__":
    sys.exit(main())
