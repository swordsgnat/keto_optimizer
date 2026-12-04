"""
Look up barcodes in the app's food data the same way the web app will, to check
products against their packages.

Usage (after building the data with food_data.py):
    python Food_Data/lookup_barcode.py 036000291452 [more barcodes...]

Per-serving values are worked out from USDA's per-100 values, so expect small
differences from the package where the label rounds (e.g. "<1 g").
"""

import itertools
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import food_data as fd  # noqa: E402

FDC_PAGE = "https://fdc.nal.usda.gov/food-details/{}/nutrients"
OFF_PAGE = "https://world.openfoodfacts.org/product/{}"


def amount(value, unit="g"):
    """Rounded like a nutrition label: whole kcal, grams to one decimal."""
    if value is None:
        return "not listed"
    if unit == "kcal":
        return f"{round(value) + 0:.0f} kcal"   # + 0 turns -0 into 0
    return f"{round(value, 1) + 0:.1f}".rstrip("0").rstrip(".") + f" {unit}"


def join_words(words):
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + " and " + words[-1]


def net_carbs(carbs, fiber):
    """Total carbs minus fiber, never below zero."""
    return max(0.0, carbs - (fiber or 0))


def describe(values, factor, unit_label):
    """One line of nutrition facts for `factor` x the per-100 values."""
    scaled = {k: None if values[k] is None else values[k] * factor for k in fd.NUTRIENTS}
    return (f"{unit_label}: {amount(scaled['kcal'], 'kcal')} · fat {amount(scaled['fat'])} · "
            f"protein {amount(scaled['protein'])} · carbs {amount(scaled['carbs'])} "
            f"(fiber {amount(scaled['fiber'])}, net {amount(net_carbs(scaled['carbs'], scaled['fiber']))})")


def ratio(values):
    """Ketogenic ratio fat : (protein + net carbs)."""
    denominator = values["protein"] + net_carbs(values["carbs"], values["fiber"])
    if denominator <= 0:
        return "no protein or net carbs"
    return f"{values['fat'] / denominator:.2f} : 1"


def typed_candidates(raw):
    """
    Full barcodes someone may have meant when typing only the large printed digits.

    A UPC-A barcode prints its first and last digits small, outside the bars, so people
    often type just the 10 large digits, or leave off the last one.
    """
    digits = only_digits(raw)
    if len(digits) == 10:
        return [first + digits + fd.gtin_check_digit(first + digits) for first in "0123456789"]
    if len(digits) == 11:
        return ([digits + fd.gtin_check_digit(digits)]
                + [first + digits for first in "0123456789" if fd.is_valid_gtin(first + digits)])
    return []


def only_digits(raw):
    return "".join(ch for ch in str(raw) if ch in "0123456789")


def digits_added(raw, code):
    """Which small digits typed_candidates added to `raw` to make `code`."""
    digits = only_digits(raw)
    if len(digits) == 10:
        return "the small first and last digits"
    return "the small last digit" if code.startswith(digits) else "the small first digit"


def off_code(key):
    """How Open Food Facts writes a 14-digit key: 13 digits, or 8 for an EAN-8."""
    if key[0] != "0":
        return key
    return key[6:] if key.startswith("000000") else key[1:]


class Lookup:
    def __init__(self, data_dir=fd.DEFAULT_OUT):
        self.data_dir = Path(data_dir)
        self.meta = json.loads((self.data_dir / "meta.json").read_text(encoding="utf-8"))
        self.fields = self.meta["barcodes"]["fields"]
        self.files = {}
        self.generic_names = None

    def generic_name(self, fdc_id):
        """Name of a generic (lab-measured) food, read from generic.json the first time it's needed."""
        if self.generic_names is None:
            path = self.data_dir / self.meta["generic"]["file"]
            foods = json.loads(path.read_text(encoding="utf-8"))["foods"] if path.exists() else []
            fields = self.meta["generic"]["fields"]
            self.generic_names = {f[fields.index("id")]: f[fields.index("name")] for f in foods}
        return self.generic_names.get(fdc_id, f"USDA food {fdc_id}")

    def find(self, barcode):
        """(key, product dict) for the first key with a product, (None, None) if none; [] keys if invalid."""
        keys = fd.barcode_keys(barcode)
        for key in keys:
            shard = key[self.meta["barcodes"]["shardStart"]:self.meta["barcodes"]["shardEnd"]]
            if shard not in self.files:
                path = self.data_dir / self.meta["barcodes"]["dir"] / f"{shard}.json"
                self.files[shard] = (json.loads(path.read_text(encoding="utf-8"))["items"]
                                     if path.exists() else {})
            if key in self.files[shard]:
                # Records leave out trailing nulls.
                return keys, key, dict(itertools.zip_longest(self.fields, self.files[shard][key]))
        return keys, None, None


def report(lookup, barcode):
    keys, key, product = lookup.find(barcode)
    if product is not None:
        return f"{barcode}  (looked up as {key})\n" + describe_product(lookup, product)
    candidates = typed_candidates(barcode)
    guesses = [(code, *lookup.find(code)[1:]) for code in candidates]
    guesses = [(code, key, product) for code, key, product in guesses if product]
    if guesses:
        return "\n\n".join(
            f"{barcode} looks like {code} with {digits_added(barcode, code)} added:\n"
            + describe_product(lookup, product) for code, key, product in guesses)
    next_step = ("The app will try Open Food Facts next ({}), "
                 "or you can enter the values from the label.")
    if keys:
        return f"{barcode}\n  Not in the USDA data. " + next_step.format(OFF_PAGE.format(off_code(keys[0])))
    if candidates:
        best = candidates[0]
        return (f"{barcode}\n  Not in the USDA data. With {len(only_digits(barcode))} digits it's probably "
                f"missing {digits_added(barcode, best)}, so the full barcode is most likely {best}.\n  "
                + next_step.format(OFF_PAGE.format(off_code(fd.barcode_keys(best)[0]))))
    return (f"{barcode}\n  Not a valid barcode. Check the digits, including the small "
            f"ones printed at the start and end.")


def describe_product(lookup, product):
    basis = product["basis"]
    lines = [f"  {product['name']}" + (f" — {product['brand']}" if product["brand"] else "")]
    serving, unit = product["serving"], product["servingUnit"]
    if serving and unit == basis:
        household = f', "{product["household"]}"' if product["household"] else ""
        lines.append("  " + describe(product, serving / 100, f"Per serving ({serving:g} {unit}{household})"))
    lines.append("  " + describe(product, 1, f"Per 100 {basis}"))
    if product.get("precise"):
        lab_id, filled = product["precise"]
        names = [{"kcal": "calories"}.get(n, n) for n in filled if n != "fiber"]
        lines.append(f"  The label rounds {join_words(names)} down to 0; these values are USDA's lab "
                     f'measurements for "{lookup.generic_name(lab_id)}".')
    zeros = [n for n in ("fat", "protein", "carbs") if product[n] == 0]
    # US labels may show anything under 0.5 g per serving as 0 g. (Zeros left after lab values
    # were used are lab-confirmed.)
    if zeros and not product.get("precise") and serving and unit == basis and serving <= 50:
        if serving < 0.5:
            lines.append(f"  The serving is so small that the label's zero {join_words(zeros)} "
                         f"say little about the amounts per 100 {basis}.")
        else:
            lines.append(f"  The label rounds under 0.5 g per serving down to 0, so the zero "
                         f"{join_words(zeros)} could each really be up to {amount(50 / serving)} per 100 {basis}.")
    if product.get("labelCarbs") == "available":
        lines.append("  The label, from New Zealand, lists fiber apart from carbohydrate: "
                     + ("the fiber is added to the carbs here, as US labels count them, so the label's "
                        "carbohydrate is the net carbs." if product["fiber"] else
                        "with no fiber listed, the carbs here are the label's carbohydrate."))
    lines.append(f"  Keto ratio, fat : (protein + net carbs): {ratio(product)}")
    updated = f", last updated {product['updatedYear']}" if product.get("updatedYear") else ""
    lines.append(f"  USDA record{updated}: {FDC_PAGE.format(product['fdcId'])}")
    return "\n".join(lines)


def main(argv=None):
    barcodes = sys.argv[1:] if argv is None else argv
    if not barcodes:
        print(__doc__.strip())
        return 1
    lookup = Lookup()
    print(f"USDA data from {lookup.meta['sources']['branded']} "
          f"({lookup.meta['barcodes']['products']:,} products)\n")
    print("\n\n".join(report(lookup, code) for code in barcodes))
    return 0


if __name__ == "__main__":
    sys.exit(main())
