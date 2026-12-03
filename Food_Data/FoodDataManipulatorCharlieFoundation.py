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
import sqlite3

# THINGS TO CHANGE
DEBUG_MODE      = False  # True
SQL_SAVE_PATH   = r"C:\Users\natha\Desktop\Software Development\Keto_Stuff\Food_Data\SQL\\"


CF_COLUMN_INDEX_TO_VARIABLE_NAMES =      {
                                                0: "description",
                                                1: "grams_protein_per_gram_food",
                                                3: "grams_carbohydrates_per_gram_food",
                                                2: "grams_fat_per_gram_food",
                                                5: "kcals_per_gram_food",
                                            }


def parse_food_database(filename, database_name, column_indices_to_key_strings):
    foods_to_return = list()

    with open(filename, newline='') as database_csv:
        file_lines = database_csv.readlines()

    skipped_first_line = False  # scuffed
    
    for line in file_lines:
        
        if not skipped_first_line:
            skipped_first_line = True
            continue

        food_details_dictionary = {}
        line                    = line.strip()
        columns                 = line.split(",")
        column_number           = 0
        
        for column in columns:
            if column_number in column_indices_to_key_strings:
                key_string = column_indices_to_key_strings[column_number]
                if column_number > 0:
                    column = float(column) / 100.0           # because they built their per 100g of the food 
                food_details_dictionary[key_string] = column
            column_number += 1

        foods_to_return.append(food_details_dictionary)

    return foods_to_return


def create_sql_table(connection, new_table_name, column_names):
    connection.execute("DROP TABLE IF EXISTS " + str(new_table_name))
    db_creation_string = "CREATE TABLE " + str(new_table_name) + " (\n"
    added_fields = 0
    for key_string in column_names:
        if added_fields != 0:
            db_creation_string += ","
        db_creation_string += key_string + " REAL\n"
        added_fields += 1
    db_creation_string += ");"

    connection.execute(db_creation_string)
    connection.commit()


def add_row_to_sql_table(connection, table_name, dict_of_row_data):
    command_string = "INSERT INTO {} ({}) VALUES({})".format(
        table_name,
        ",".join(dict_of_row_data.keys()),
        ",".join(["?"] * len(dict_of_row_data)),
    )
    connection.execute(command_string, tuple(dict_of_row_data.values()))
    connection.commit()


def save_foods_in_sql_db(sql_db_path, sql_db_name, new_table_name, column_names, parsed_foods):
    """
    assume db path ends in /??
    """
    database_connection = sqlite3.connect(str(sql_db_path) + str(sql_db_name))
    database_connection.row_factory = sqlite3.Row
    database_connection.enable_load_extension(True)

    create_sql_table(database_connection, new_table_name, column_names)

    for row in parsed_foods:
        add_row_to_sql_table(database_connection, new_table_name, row)

    database_connection.close()


# test case
if __name__ == "__main__":

    filepath = r"C:\Users\natha\Desktop\Software Development\Keto_Stuff\Food_Data\Charlie Foundation\table_cf.csv"
    database_name = "CharlieFoundation"
    sql_file_name = "CharlieFoundation_6_21_24.sqlite"

    foods = parse_food_database(
                                    filepath,
                                    database_name,
                                    CF_COLUMN_INDEX_TO_VARIABLE_NAMES,
                                )

    save_foods_in_sql_db(
                            SQL_SAVE_PATH,
                            sql_file_name,
                            database_name,
                            CF_COLUMN_INDEX_TO_VARIABLE_NAMES.values(),
                            foods,
                        )
