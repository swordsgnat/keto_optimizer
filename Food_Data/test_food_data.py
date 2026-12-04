"""
Tests for food_data.py.

Run from the repository root:
    python -m unittest discover -s Food_Data -v
"""

import collections
import itertools
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

import food_data as fd

VECTORS = Path(__file__).resolve().parent.parent / "test_vectors" / "barcodes.json"


def as_dict(record):
    """A built branded record by field name (records leave out trailing nulls)."""
    return dict(itertools.zip_longest(fd.BRANDED_FIELDS, record))


def nutrient(nid, amount, unit="g"):
    return {"nutrient": {"id": nid, "unitName": unit}, "amount": amount}


def branded(gtin, name="TEST FOOD", unit="g", modified="1/1/2024", fdc_id=1, discontinued=None,
            fat=10, protein=5, carbs=3, fiber=1, kcal=150):
    food = {"fdcId": fdc_id, "description": name, "gtinUpc": gtin, "brandOwner": "OWNER",
            "servingSize": 30, "servingSizeUnit": unit, "householdServingFullText": "2 Tbsp",
            "modifiedDate": modified,
            "foodNutrients": [nutrient(1004, fat), nutrient(1003, protein), nutrient(1005, carbs),
                              nutrient(1079, fiber), nutrient(1008, kcal, "KCAL")]}
    if discontinued:
        food["discontinuedDate"] = discontinued
    return food


class BarcodeTests(unittest.TestCase):
    def test_shared_vectors(self):
        for case in json.loads(VECTORS.read_text(encoding="utf-8"))["cases"]:
            with self.subTest(case["note"]):
                self.assertEqual(fd.barcode_keys(case["input"]), case["keys"])

    def test_check_digit(self):
        self.assertEqual(fd.gtin_check_digit("03600029145"), "2")
        self.assertEqual(fd.gtin_check_digit("400638133393"), "1")

    def test_upce_expansion_rules(self):
        # UPC-E's last data digit decides how the code expands; one case per rule.
        cases = {"123450": "1200000345", "123453": "1230000045",
                 "123454": "1234000005", "123457": "1234500007"}
        for upce_data, upca_body in cases.items():
            with self.subTest(upce_data):
                check = fd.gtin_check_digit("0" + upca_body)
                self.assertEqual(fd.expand_upce("0" + upce_data + check), "0" + upca_body + check)

    def test_upce_needs_number_system_0_or_1(self):
        self.assertIsNone(fd.expand_upce("96385074"))

    def test_shard_uses_digits_before_check_digit(self):
        self.assertEqual(fd.shard_of("00036000291452"), "145")


class NutrientTests(unittest.TestCase):
    def test_priority_order(self):
        values = fd.extract_nutrients([nutrient(1050, 9), nutrient(1005, 4)])
        self.assertEqual(values["carbs"], 4)

    def test_fallbacks_and_units(self):
        values = fd.extract_nutrients([
            nutrient(2047, 100, "KCAL"),        # Atwater general energy
            nutrient(1085, 2500, "mg"),         # total fat (NLEA) in mg
            nutrient(1053, 3),                  # adjusted protein
            nutrient(2039, 7),                  # "Carbohydrates"
            nutrient(2033, 1.5),                # AOAC fiber
        ])
        self.assertEqual(values, {"kcal": 100, "fat": 2.5, "protein": 3, "carbs": 7, "fiber": 1.5})

    def test_energy_in_kilojoules_only(self):
        values = fd.extract_nutrients([nutrient(1062, 418.4, "kJ")])
        self.assertAlmostEqual(values["kcal"], 100)

    def test_missing_values_are_none(self):
        self.assertEqual(fd.extract_nutrients([]), dict.fromkeys(fd.NUTRIENTS))

    GOOD = {"kcal": 100, "fat": 5, "protein": 5, "carbs": 5, "fiber": 1}

    def check(self, basis="g", **changes):
        values = {**self.GOOD, **changes}
        problem, repairs = fd.check_values(values, basis)
        return problem, repairs, values

    def test_plausible_values_pass_unchanged(self):
        self.assertEqual(self.check(), (None, [], self.GOOD))

    def test_small_negative_becomes_zero_but_large_is_rejected(self):
        problem, repairs, values = self.check(carbs=-0.4)
        self.assertIsNone(problem)
        self.assertEqual(values["carbs"], 0)
        self.assertEqual(self.check(fat=-3)[0], "negative value")

    def test_missing_macro_filled_only_when_energy_accounts_for_it(self):
        problem, repairs, values = self.check(kcal=884, fat=100, protein=None, carbs=None)  # an oil
        self.assertIsNone(problem)
        self.assertEqual((values["protein"], values["carbs"]), (0, 0))
        self.assertEqual(self.check(kcal=500, fat=35, protein=None, carbs=5)[0], "missing protein")
        self.assertEqual(self.check(kcal=None, carbs=None)[0], "missing kcal and carbs")

    def test_energy_estimated_when_missing_or_impossible(self):
        problem, repairs, values = self.check(kcal=None)
        self.assertEqual(values["kcal"], 9 * 5 + 4 * 10)
        self.assertEqual(repairs, ["missing energy estimated from macros"])
        problem, repairs, values = self.check(kcal=1000, fat=100, protein=0, carbs=0)
        self.assertEqual(values["kcal"], 900)

    def test_macro_total_limit_depends_on_basis(self):
        syrup = {"fat": 0, "protein": 0, "carbs": 120, "kcal": 480}
        self.assertEqual(self.check("g", **syrup)[0], "fat + protein + carbs too high")
        self.assertIsNone(self.check("ml", **syrup)[0])

    def test_fiber_larger_than_carbs_is_dropped(self):
        values = {"kcal": 50, "fat": 0, "protein": 0, "carbs": 5, "fiber": 9}
        self.assertTrue(fd.clean_fiber(values))
        self.assertIsNone(values["fiber"])

    def test_energy_mismatch(self):
        self.assertFalse(fd.energy_mismatch({"kcal": 100, "fat": 10, "protein": 1, "carbs": 1}))
        self.assertTrue(fd.energy_mismatch({"kcal": 500, "fat": 10, "protein": 1, "carbs": 1}))

    def test_compact(self):
        self.assertEqual(fd.compact(3.0), 3)
        self.assertEqual(fd.compact(3.14159), 3.14)
        self.assertIsNone(fd.compact(None))


class LabelZeroTests(unittest.TestCase):
    CREAM = {"kcal": 340, "fat": 36.1, "protein": 2.84, "carbs": 2.84, "fiber": 0}

    def test_names_matched_to_lab_foods(self):
        cases = {
            "HEAVY WHIPPING CREAM": 170859, "SOUR CREAM": None, "ICE CREAM, HEAVY CREAM BASE": None,
            "HALF & HALF": 171255, "HALF & HALF ICED TEA LEMONADE": None,
            "GRADE A LARGE BROWN EGGS": 171287, "DRIED EGG PRODUCT WHOLE EGGS": None,
            "SALTED BUTTER": 173410, "SWEET CREAM BUTTER, UNSALTED": 173410, "PEANUT BUTTER": None,
            "APPLE BUTTER": None, "REAL MAYONNAISE": 171009, "LIGHT MAYONNAISE": None,
            "100% LEMON JUICE": 167748, "PEACHES IN LEMON JUICE": None, "SWEETENED LIME JUICE": None,
            "OLIVE OIL NO-STICK COOKING SPRAY": 171413, "COOKING SPRAY, ORIGINAL": 172336,
            "STONE GROUND MUSTARD": 172234, "GROUND MUSTARD": None, "HONEY MUSTARD": None,
            "HICKORY SMOKED BACON": 168322, "TURKEY BACON": None,
        }
        for name, expected in cases.items():
            match = fd.label_zero_food(name)
            self.assertEqual(match[1] if match else None, expected, name)

    def test_zeros_filled_only_when_the_label_allows(self):
        cream = {"kcal": 333, "fat": 33.3, "protein": 0, "carbs": 0, "fiber": None}
        self.assertEqual(fd.fill_label_zeros(cream, "ml", 15, self.CREAM), ["protein", "carbs"])
        self.assertEqual((cream["protein"], cream["carbs"], cream["fiber"]), (2.84, 2.84, None))
        # 0 g carbs in a 28 g serving means under 1.8 g per 100 g, so 2.44 g doesn't fit this cheese
        cheese = {"kcal": 400, "fat": 33, "protein": 25, "carbs": 0, "fiber": None}
        self.assertEqual(fd.fill_label_zeros(cheese, "g", 28, {"carbs": 2.44, "kcal": 409}), [])
        self.assertEqual(cheese["carbs"], 0)
        unknown_serving = {"kcal": 333, "fat": 33.3, "protein": 0, "carbs": 0, "fiber": None}
        self.assertEqual(fd.fill_label_zeros(unknown_serving, "ml", None, self.CREAM), [])

    def test_fill_converts_ml_and_includes_energy_and_fiber(self):
        spray = {"kcal": 0, "fat": 0, "protein": 0, "carbs": 0, "fiber": None}
        oil = {"kcal": 884, "fat": 100, "protein": 0, "carbs": 0, "fiber": 0}
        self.assertEqual(fd.fill_label_zeros(spray, "ml", 0.25, oil, 0.92), ["kcal", "fat"])
        self.assertAlmostEqual(spray["fat"], 92)
        juice = {"kcal": 0, "fat": 0, "protein": 0, "carbs": 0, "fiber": None}
        lemon = {"kcal": 17, "fat": 0.07, "protein": 0.45, "carbs": 5.62, "fiber": 0.7}
        self.assertEqual(fd.fill_label_zeros(juice, "ml", 5, lemon),
                         ["kcal", "fat", "protein", "carbs", "fiber"])
        self.assertEqual(juice, lemon)

    def test_branded_record_fills_label_zeros(self):
        food = branded("036000291452", name="HEAVY WHIPPING CREAM", unit="ml",
                       fat=33.3, protein=0, carbs=0, fiber=0, kcal=333)
        food["servingSize"] = 15
        stats, examples = collections.Counter(), collections.defaultdict(list)
        _, _, record = fd.branded_record(food, stats, examples, {170859: self.CREAM})
        product = as_dict(record)
        self.assertEqual((product["protein"], product["carbs"], product["precise"]),
                         (2.84, 2.84, [170859, ["protein", "carbs"]]))
        self.assertEqual(stats["kept, label zeros from lab values: heavy cream"], 1)


class ReadingTests(unittest.TestCase):
    FOODS = [{"description": "tricky ], { text", "n": [1, {"x": "]"}]}, {"description": "plain"}]

    def write(self, folder, text, name="data.json"):
        path = Path(folder) / name
        path.write_text(text, encoding="utf-8")
        return path

    def test_reads_every_food_across_chunk_boundaries(self):
        text = json.dumps({"BrandedFoods": self.FOODS}, indent=1)
        with tempfile.TemporaryDirectory() as folder:
            path = self.write(folder, text)
            for chunk_size in (3, 7, 64, 1 << 20):
                with self.subTest(chunk_size=chunk_size):
                    self.assertEqual(list(fd.iter_foods(path, "BrandedFoods", chunk_size)), self.FOODS)

    def test_reads_inside_zip(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "FoodData_Central_branded_food_json_2026-10-29.zip"
            with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
                archive.writestr("anything.json", json.dumps({"BrandedFoods": self.FOODS}))
            self.assertEqual(list(fd.iter_foods(path, "BrandedFoods")), self.FOODS)

    def test_truncated_file_is_an_error(self):
        with tempfile.TemporaryDirectory() as folder:
            path = self.write(folder, '{"BrandedFoods": [{"a": 1},')
            with self.assertRaises(ValueError):
                list(fd.iter_foods(path, "BrandedFoods"))

    def test_release_dates(self):
        self.assertEqual(fd.release_of("FoodData_Central_branded_food_json_2026-10-29.zip"), "2026-10-29")
        self.assertEqual(fd.release_of("FoodData_Central_sr_legacy_food_json_2018-04.zip"), "2018-04")
        self.assertEqual(fd.release_of("surveyDownload.json"), "unknown")


class BuildTests(unittest.TestCase):
    def build(self, foods):
        stats, examples = collections.Counter(), collections.defaultdict(list)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "branded.json"
            path.write_text(json.dumps({"BrandedFoods": foods}), encoding="utf-8")
            return fd.build_branded(path, stats, examples), stats

    def test_branded_record(self):
        barcodes, stats = self.build([branded("036000291452", unit="ml", fdc_id=7)])
        self.assertEqual(len(barcodes["00036000291452"]), fd.BRANDED_FIELDS.index("updatedYear") + 1)
        record = as_dict(barcodes["00036000291452"])
        self.assertEqual(record, {"name": "TEST FOOD", "brand": "OWNER", "basis": "ml", "kcal": 150,
                                  "fat": 10, "protein": 5, "carbs": 3, "fiber": 1, "serving": 30,
                                  "servingUnit": "ml", "household": "2 Tbsp", "fdcId": 7,
                                  "updatedYear": 2024, "precise": None, "labelCarbs": None})
        self.assertEqual(stats["kept, per 100 ml"], 1)

    def test_new_zealand_carbs_get_their_fiber_back(self):
        nz_code, nz_code_2 = (code + fd.gtin_check_digit(code) for code in ("941576700001", "940054700001"))
        oats = dict(fat=6.75, protein=14, carbs=54.2, fiber=12, kcal=361)   # Harraways Wholegrain Oats, per 100 g
        nz, nz_no_fiber = branded(nz_code, fdc_id=2, **oats), branded(nz_code_2, fdc_id=3, **{**oats, "fiber": None})
        for food in (nz, nz_no_fiber):
            food["marketCountry"] = "New Zealand"
        us = branded("036000291452", fdc_id=1, **oats)
        us["marketCountry"] = "United States"
        barcodes, stats = self.build([us, nz, nz_no_fiber])
        record = lambda code: as_dict(barcodes[fd.barcode_keys(code)[0]])
        self.assertEqual([record(code)["carbs"] for code in ("036000291452", nz_code, nz_code_2)], [54.2, 66.2, 54.2])
        self.assertEqual(stats["kept, New Zealand label: fiber added to carbs"], 1)
        # The app shows the label's own carbohydrate (without fiber) when the user edits them.
        self.assertEqual([record(code)["labelCarbs"] for code in ("036000291452", nz_code, nz_code_2)],
                         [None, "available", "available"])

    def test_updated_year_falls_back_to_other_dates(self):
        self.assertEqual(fd.updated_year({"modifiedDate": "4/27/2018", "publicationDate": "3/19/2021"}), 2018)
        self.assertEqual(fd.updated_year({"availableDate": "", "publicationDate": "2021-03-19"}), 2021)
        self.assertIsNone(fd.updated_year({}))

    def test_newest_record_wins_and_discontinued_loses(self):
        barcodes, stats = self.build([
            branded("036000291452", name="OLD", modified="1/1/2020", fdc_id=1),
            branded("36000291452", name="NEW", modified="2/1/2024", fdc_id=2),
            branded("036000291452", name="GONE", modified="3/1/2025", fdc_id=3, discontinued="4/1/2025"),
        ])
        self.assertEqual(barcodes["00036000291452"][0], "NEW")
        self.assertEqual(stats["barcode seen more than once (newest kept)"], 2)

    def test_unusable_products_are_skipped(self):
        barcodes, stats = self.build([
            branded("036000291453"),                      # bad check digit
            branded("036000291452", fat=90, carbs=40),    # more than 100 g per 100 g
        ])
        self.assertEqual(barcodes, {})
        self.assertEqual(stats["skipped: no valid barcode"], 1)
        self.assertEqual(stats["skipped: fat + protein + carbs too high"], 1)

    def test_portions(self):
        food = {"foodPortions": [
            {"amount": 1.0, "modifier": "cup, chopped", "gramWeight": 150,
             "measureUnit": {"name": "undetermined"}},
            {"value": 2.0, "measureUnit": {"name": "tablespoon"}, "gramWeight": 33.9},
            {"value": 1.0, "measureUnit": {"name": "RACC"}, "gramWeight": 30},
            {"portionDescription": "1 cup", "modifier": "10205", "gramWeight": 246},
            {"portionDescription": "Quantity not specified", "modifier": "90000", "gramWeight": 246},
            {"portionDescription": "1 cup", "gramWeight": 240},
            {"portionDescription": "no weight", "gramWeight": 0},
        ]}
        self.assertEqual(fd.portions_of(food),
                         [["1 cup, chopped", 150], ["2 tablespoon", 33.9], ["1 cup", 246]])

    def test_write_output(self):
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder)
            (out / "barcodes").mkdir()
            (out / "barcodes" / "999.json").write_text("{}", encoding="utf-8")   # left from an older build
            record = ["X", None, "g", 1, 0, 0, 0, 0, None, None, None, 5, 2024, None]
            other = ["Y", None, "g", 1, 0, 0, 0, 0, None, None, None, 6, 2024, None]
            meta = fd.write_output(out, [[1, "Butter", "sr", 717, 81, 1, 0, 0, []]],
                                   {"00036000291452": record, "00000001234565": record,
                                    "00012345000065": other}, {"branded": "2026-10-29"})
            self.assertEqual(sorted(p.name for p in (out / "barcodes").iterdir()),
                             ["006.json", "145.json", "456.json"])
            shard = json.loads((out / "barcodes" / "145.json").read_text(encoding="utf-8"))
            self.assertEqual(shard, {"items": {"00036000291452": record}})
            self.assertEqual((meta["barcodes"]["count"], meta["barcodes"]["products"]), (3, 2))
            self.assertEqual(meta["barcodes"]["bytes"],
                             sum(p.stat().st_size for p in (out / "barcodes").iterdir()))
            self.assertEqual(json.loads((out / "meta.json").read_text(encoding="utf-8")), meta)

    def test_lookup_finds_products_like_the_app(self):
        import lookup_barcode
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder)
            cream = ["HEAVY CREAM", "DAIRY", "ml", 340, 36, 2, 3, 0, 15, "ml", "1 Tbsp", 9, 2024, None]
            lemon = ["LEMON JUICE", None, "ml", 0, 0, 0, 0, None, 5, "ml", "1 tsp", 10, 2021, None]
            filled = ["HEAVY WHIPPING CREAM", None, "ml", 333, 33.3, 2.84, 2.84, None, 15, "ml", "1 Tbsp",
                      11, 2024, [170859, ["protein", "carbs"]]]
            generic = [[170859, "Cream, fluid, heavy whipping", "sr", 340, 36.1, 2.84, 2.84, 0, []]]
            fd.write_output(out, generic, {"00036000291452": cream, "00036192122152": lemon,
                                           "00012345678905": filled}, {"branded": "2026-10-29"})
            lookup = lookup_barcode.Lookup(out)
            keys, key, product = lookup.find("36000291452")   # leading zero dropped
            self.assertEqual((key, product["name"], product["basis"]), ("00036000291452", "HEAVY CREAM", "ml"))
            text = lookup_barcode.report(lookup, "036000291452")
            self.assertIn('Per serving (15 ml, "1 Tbsp"): 51 kcal · fat 5.4 g', text)
            self.assertIn("ratio, fat : (protein + net carbs): 7.20 : 1", text)   # 36 / (2 + 3 - 0)
            self.assertIn("USDA record, last updated 2024:", text)
            self.assertNotIn("rounds", text)
            self.assertIn("the zero fat, protein and carbs could each really be up to 10 g per 100 ml",
                          lookup_barcode.report(lookup, "036192122152"))
            text = lookup_barcode.report(lookup, "012345678905")
            self.assertIn("protein 0.4 g · carbs 0.4 g", text)
            self.assertIn("The label rounds protein and carbs down to 0; these values are USDA's lab "
                          'measurements for "Cream, fluid, heavy whipping".', text)
            self.assertNotIn("could each really be", text)
            self.assertIn("Not in the USDA data. The app will try Open Food Facts next "
                          "(https://world.openfoodfacts.org/product/4006381333931)",
                          lookup_barcode.report(lookup, "4006381333931"))
            self.assertIn("Not a valid barcode", lookup_barcode.report(lookup, "036000291453"))
            # only the 10 large printed digits typed: the small first and last digits are recovered
            guess = lookup_barcode.report(lookup, "3600029145")
            self.assertIn("3600029145 looks like 036000291452 with the small first and last digits added", guess)
            self.assertIn("HEAVY CREAM", guess)
            self.assertIn("looks like 036000291452 with the small last digit added",
                          lookup_barcode.report(lookup, "03600029145"))
            missing = lookup_barcode.report(lookup, "3945704090")
            self.assertIn("most likely 039457040901", missing)
            self.assertIn("https://world.openfoodfacts.org/product/0039457040901", missing)

    def test_open_food_facts_code(self):
        import lookup_barcode
        self.assertEqual(lookup_barcode.off_code("00036000291452"), "0036000291452")   # UPC-A
        self.assertEqual(lookup_barcode.off_code("00000001234565"), "01234565")        # EAN-8
        self.assertEqual(lookup_barcode.off_code("10036000291459"), "10036000291459")  # case GTIN-14

    def test_net_carbs_never_negative_or_minus_zero(self):
        import lookup_barcode
        self.assertEqual(lookup_barcode.net_carbs(1.02, 1.0200000001), 0)
        self.assertEqual(lookup_barcode.amount(-0.0001), "0 g")
        self.assertEqual(lookup_barcode.amount(-0.2, "kcal"), "0 kcal")


if __name__ == "__main__":
    unittest.main()
