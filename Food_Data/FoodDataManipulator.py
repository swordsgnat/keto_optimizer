"""
/************************************************
*   Program :   FoodDataManipultor              *
*   Devs    :   Nate Cope                       *
*   Version :   2.1                             *
*   Date    :   June 2024                       *
*                                               *
************************************************/
"""

# imports
import json
import sqlite3
from pathlib import Path


# THINGS TO CHANGE
DEBUG_MODE      = False  # True
FOOD_DATA_DIR   = Path(__file__).resolve().parent
SQL_SAVE_PATH   = FOOD_DATA_DIR / "SQL"

FOUNDATION_FOODS_DATABASE_NAME  = "FoundationFoods"

FOOD_NUTRIENT_LABEL             = "foodNutrients"
FOOD_NUTRIENT_ID_LABEL          = "id"
FOOD_NUTRIENT_AMOUNT_LABEL      = "amount"

CARBS_NUTRIENT_IDS_IN_PRIORITY_ORDER    =   (
                                                2039,   # "Carbohydrates"
                                                1050,   # "Carbohydrate, by summation"
                                                1005,   # "Carbohydrate, by difference"
                                                1072,   # "Carbohydrate, other"
                                            )

PROTEIN_NUTRIENT_IDS_IN_PRIORITY_ORDER  =   (
                                                1003,   # "Protein"
                                                1053,   # "Adjusted Protein"
                                            )

FAT_NUTRIENT_IDS_IN_PRIORITY_ORDER      =   (
                                                1004,   # "Total lipid (fat)"
                                                1085,   # "Total fat (NLEA)"
                                            )

ENERGY_NUTRIENT_IDS_IN_PRIORITY_ORDER   =   (
                                                1008,   # "Energy",
                                                2047,   # "Energy (Atwater General Factors)"
                                                2048,   # "Energy (Atwater Specific Factors)"
                                            )


DESIRED_FOOD_DETAILS_TO_VARIABLE_NAMES =    {
                                                "description": "description",
                                                "publicationDate": "publication_date",
                                                #"gtinUpc": "barcode",
                                            }


DESIRED_ID_OPTIONS_TO_VARIABLE_NAMES =      {
                                                PROTEIN_NUTRIENT_IDS_IN_PRIORITY_ORDER: "grams_protein_per_gram_food",
                                                CARBS_NUTRIENT_IDS_IN_PRIORITY_ORDER: "grams_carbohydrates_per_gram_food",
                                                FAT_NUTRIENT_IDS_IN_PRIORITY_ORDER: "grams_fat_per_gram_food",
                                                ENERGY_NUTRIENT_IDS_IN_PRIORITY_ORDER: "kcals_per_gram_food",
                                            }


def parse_food_database(filename, database_name, food_details_to_key_strings, nutrient_id_options_to_key_strings):
    foods_to_return = list()

    # read the whole file in and interpret it as json
    with open(filename, "r", encoding="utf8") as input_file:
        database_json_representation = json.loads(input_file.read())

    # go through each food item in the json
    for food in database_json_representation[database_name]:
        food_details_dictionary = {}

        missing_field_detected = False
        warning_string =    (
                                "\nWARNING: Food with description \""                           + 
                                str( food["description"] )                   + # TODO cheating a bit here 
                                "\" is missing nutritional information of the following types:" 
                            )

        # add the easy ones
        for detail, key_string in food_details_to_key_strings.items():
            food_details_dictionary[key_string] = food[detail]
            # bar code presumably fits in here, TODO

        # create a dictionary of all the nutrients we have for this food, for ease of access
        nutrient_id_to_amount_details_for_current_food = {}
        for food_nutrient in food[FOOD_NUTRIENT_LABEL]:
            food_nutrient_id = food_nutrient["nutrient"]["id"]

            # skip entries with no reported amount, so a lower-priority nutrient ID
            # that does have a value can be used instead of silently storing 0.0
            if "amount" not in food_nutrient:
                if DEBUG_MODE:
                    print(
                            "Strangely, no amount found for nutrient "  +
                            str(food_nutrient_id)                       +
                            " in food \""                               +
                            str(food["description"])                    +
                            "\"\n"
                        )
                continue

            nutrient_id_to_amount_details_for_current_food[food_nutrient_id] =  {
                                                                                    "amount": food_nutrient["amount"],
                                                                                    "unit": food_nutrient["nutrient"]["unitName"],
                                                                                }

        # go through the nutrients and take the ones we're interested in, in priority order for each
        for nutrient_id_options, key_string in nutrient_id_options_to_key_strings.items():
            for nutrient_id in nutrient_id_options:
                if nutrient_id in nutrient_id_to_amount_details_for_current_food:

                    amount  = nutrient_id_to_amount_details_for_current_food[nutrient_id]["amount"]
                    unit    = nutrient_id_to_amount_details_for_current_food[nutrient_id]["unit"]

                    if nutrient_id_options == ENERGY_NUTRIENT_IDS_IN_PRIORITY_ORDER:
                        converted_amount = convert_usda_amount_to_kcals_nutrient_per_gram_food(amount, unit)
                    else:
                        converted_amount = convert_usda_amount_to_grams_nutrient_per_gram_food(amount, unit)

                    food_details_dictionary[key_string] = converted_amount
                    break

            if key_string not in food_details_dictionary:  # i.e. we didn't find any of the options we wanted
                missing_field_detected = True
                food_details_dictionary[key_string] = 0.0
                warning_string += "\n\t" + str(key_string)

        if missing_field_detected:
            warning_string += "\n"
            print(warning_string)

        if DEBUG_MODE:
            print(food_details_dictionary)

        foods_to_return.append(food_details_dictionary)

    return foods_to_return


def convert_usda_amount_to_grams_nutrient_per_gram_food(reported_amount, unit_code):
    """
    amounts of nutrients are reported "per 100g of food",
    "Specified in unit defined in the nutrient table".
    Also converts to kcal
    """

    # start with 1/100, to get to nutrient unit per one gram of underlying food
    conversion_factor = 1.0e-2

    if unit_code == "µg":
        conversion_factor *= 1.0e-6
    elif unit_code == "mg":
        conversion_factor *= 1.0e-3
    elif unit_code == "g":
        conversion_factor *= 1.0
    else:
        raise Exception("Unknown unit code encountered: " + str(unit_code))

    return reported_amount * conversion_factor


def convert_usda_amount_to_kcals_nutrient_per_gram_food(reported_amount, unit_code):
    """
    amounts of nutrients are reported "per 100g of food",
    "Specified in unit defined in the nutrient table".
    """

    # start with 1/100, to get to nutrient unit per one gram of underlying food
    conversion_factor = 1.0e-2

    if unit_code == "kcal":
        conversion_factor *= 1.0
    else:
        # throw a fit
        raise Exception("Unknown unit code encountered: " + str(unit_code))

    return reported_amount * conversion_factor


def create_sql_table(connection, new_table_name, column_names, text_column_names=()):
    """
    Columns listed in text_column_names are created as TEXT; all others as REAL.
    """
    connection.execute("DROP TABLE IF EXISTS " + str(new_table_name))
    column_definitions = [
        key_string + (" TEXT" if key_string in text_column_names else " REAL")
        for key_string in column_names
    ]
    db_creation_string = (
        "CREATE TABLE " + str(new_table_name) + " (\n"
        + ",\n".join(column_definitions)
        + "\n);"
    )

    connection.execute(db_creation_string)
    connection.commit()


def add_rows_to_sql_table(connection, table_name, column_names, rows_of_data):
    """
    Inserts every row in a single transaction; committing per row is very slow
    for large datasets like Branded Foods.
    """
    command_string = "INSERT INTO {} ({}) VALUES({})".format(
        table_name,
        ",".join(column_names),
        ",".join(["?"] * len(column_names)),
    )
    connection.executemany(
        command_string,
        (tuple(row[column] for column in column_names) for row in rows_of_data),
    )
    connection.commit()


def save_foods_in_sql_db(
    sql_db_path, sql_db_name, new_table_name, column_names, parsed_foods, text_column_names=()
):
    database_path = Path(sql_db_path) / sql_db_name
    database_path.parent.mkdir(parents=True, exist_ok=True)

    database_connection = sqlite3.connect(database_path)
    database_connection.row_factory = sqlite3.Row

    try:
        create_sql_table(database_connection, new_table_name, column_names, text_column_names)
        add_rows_to_sql_table(database_connection, new_table_name, column_names, parsed_foods)
    finally:
        database_connection.close()


# test case
if __name__ == "__main__":

    filepath = FOOD_DATA_DIR / "SR_Legacy" / "FoodData_Central_sr_legacy_food_json_2021-10-28.json"
    database_name = "SRLegacyFoods"
    sql_file_name = "SRLegacyFoods_6_21_24.sqlite"


    # FOOD_DATA_DIR / "FNDDS" / "FoodData_Central_survey_food_json_2022-10-28.json"
    # FOOD_DATA_DIR / "Foundation_Foods" / "no_returns_test.json"
    # FOOD_DATA_DIR / "Foundation_Foods" / "foundationDownload.json"
    # FOOD_DATA_DIR / "Branded" / "brandedDownload.json"

    foods = parse_food_database(
                                    filepath,
                                    database_name,
                                    DESIRED_FOOD_DETAILS_TO_VARIABLE_NAMES,
                                    DESIRED_ID_OPTIONS_TO_VARIABLE_NAMES,
                                )

    text_column_names = list(DESIRED_FOOD_DETAILS_TO_VARIABLE_NAMES.values())
    all_column_names  = text_column_names + list(DESIRED_ID_OPTIONS_TO_VARIABLE_NAMES.values())

    save_foods_in_sql_db(
                            SQL_SAVE_PATH,
                            sql_file_name,
                            database_name,
                            all_column_names,
                            foods,
                            text_column_names,
                        )
