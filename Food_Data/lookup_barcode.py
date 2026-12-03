"""
Look up barcodes in the app's food data the same way the web app will, to check
products against their packages.

Usage (after building the data with food_data.py):
    python Food_Data/lookup_barcode.py 036000291452 [more barcodes...]

Per-serving values are worked out from USDA's per-100 values, so expect small
differences from the package where the label rounds (e.g. "<1 g").
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import food_data as fd  # noqa: E402

FDC_PAGE = "https://fdc.nal.usda.gov/food-details/{}/nutrients"


def amount(value, unit="g"):
    """Rounded like a nutrition label: whole kcal, grams to one decimal."""
    if value is None:
        return "not listed"
    if unit == "kcal":
        return f"{value:.0f} kcal"
    return f"{value:.1f}".rstrip("0").rstrip(".") + f" {unit}"


def describe(values, factor, unit_label):
    """One line of nutrition facts for `factor` x the per-100 values."""
    scaled = {k: None if values[k] is None else values[k] * factor for k in fd.NUTRIENTS}
    net = scaled["carbs"] - (scaled["fiber"] or 0)
    return (f"{unit_label}: {amount(scaled['kcal'], 'kcal')} · fat {amount(scaled['fat'])} · "
            f"protein {amount(scaled['protein'])} · carbs {amount(scaled['carbs'])} "
            f"(fiber {amount(scaled['fiber'])}, net {amount(net)})")


def ratio(values):
    """Ketogenic ratio fat : (protein + net carbs)."""
    denominator = values["protein"] + values["carbs"] - (values["fiber"] or 0)
    if denominator <= 0:
        return "no protein or net carbs"
    return f"{values['fat'] / denominator:.2f} : 1"


class Lookup:
    def __init__(self, data_dir=fd.DEFAULT_OUT):
        self.data_dir = Path(data_dir)
        self.meta = json.loads((self.data_dir / "meta.json").read_text(encoding="utf-8"))
        self.fields = self.meta["barcodes"]["fields"]
        self.files = {}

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
                return keys, key, dict(zip(self.fields, self.files[shard][key]))
        return keys, None, None


def report(lookup, barcode):
    keys, key, product = lookup.find(barcode)
    if not keys:
        return f"{barcode}\n  Not a valid barcode. Check the digits (the last one is a check digit)."
    if product is None:
        return (f"{barcode}\n  Not in the USDA data. The app will try Open Food Facts next, "
                f"or you can enter the label values yourself.")
    basis = product["basis"]
    lines = [f"{barcode}  (looked up as {key})",
             f"  {product['name']}" + (f" — {product['brand']}" if product["brand"] else "")]
    serving, unit = product["serving"], product["servingUnit"]
    if serving and unit == basis:
        household = f', "{product["household"]}"' if product["household"] else ""
        lines.append("  " + describe(product, serving / 100, f"Per serving ({serving:g} {unit}{household})"))
    lines.append("  " + describe(product, 1, f"Per 100 {basis}"))
    lines.append(f"  Keto ratio, fat : (protein + net carbs): {ratio(product)}")
    lines.append(f"  USDA record: {FDC_PAGE.format(product['fdcId'])}")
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
