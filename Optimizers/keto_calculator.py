''' 
/************************************************
*   Program :   Keto Meal Optimizer             *
*   Devs    :   Tanner Lindsay  (main)          *
*               Nate Cope       (auxilliary)    *
*   Company :   Rite Solutions                  *
*   Version :   2.0                             *
*   Date    :   Feb 2023                        *
*   Notes   :   Convex optimization version     *
************************************************/
'''

#import numpy
import sys
import math 
from cvxopt.modeling import op, dot, variable
from cvxopt          import matrix

# A data structure representing an individual food item in the meal to be 
# optimized. Should be interacted with only through its methods
class Food_Item: 
    
    # Constructor! Takes in:
    #   food_name           # a name to use to refer to the food
    #   starting_grams      # a starting point for how many grams of the food
    #                         are present in the meal 
    #   fat_gram_ratio      # how many grams of fat there are for each gram of 
    #                         the food item 
    #   protein_gram_ratio  # how many grams of protein there are for each gram 
    #                         of the food item 
    #   carb_gram_ratio     # how many grams of carbs there are for each gram of 
    #                         the food item 
    #   keep_constant       # signifier to not change the amount of this item
    #   minimize            # signifier to try to have as little of this item as possible 
    def __init__(self, food_name, starting_grams, 
                 fat_gram_ratio, protein_gram_ratio, carb_gram_ratio, calories,
                 keep_constant = False, minimize = False):
        self.__name                         = food_name
        self.__grams                        = starting_grams
        self.__grams_fat_per_gram_food      = fat_gram_ratio
        self.__grams_protein_per_gram_food  = protein_gram_ratio
        self.__grams_carb_per_gram_food     = carb_gram_ratio
        self.__calories_per_gram_food       = calories
        self.__is_constant                  = keep_constant
        self.__should_minimize              = minimize

         
    # getter; returns grams of the food represented 
    def get_grams(self):
        return self.__grams
        
    # setter; changes the number of grams of food represented
    def set_grams(self, new_grams):
        # can't set if it's constant!!
        if self.__is_constant:
            print("\nERROR: Illegal attempt to modify food item \"" +
                  str(self.__name) + "\", which is set as constant!")
        else:
            self.__grams = new_grams
        
    # setter; changes whether a food item amount will be changed
    # by the optimization or not 
    def set_is_constant(self, new_is_constant):
        self.__is_constant = new_is_constant
        
    # getter; returns whether this food item is locked for changes or free 
    def get_is_constant(self):
        return self.__is_constant

    # setter; changes whether a food item amount will be minimized  
    # by the optimization or not 
    def set_should_minimize(self, new_should_minimize):
        self.__should_minimize = new_should_minimize
        
    # getter; returns whether this food item is to be minimized 
    def get_should_minimize(self):
        return self.__should_minimize
        
    # returns the total grams of fat in the represented serving of the item  
    def get_fat_content(self):
        return self.__grams * self.__grams_fat_per_gram_food
        
    # returns the total grams of protein in the represented serving of the item 
    def get_protein_content(self):
        return self.__grams * self.__grams_protein_per_gram_food
        
    # returns the total grams of carbs in the represented serving of the item 
    def get_carb_content(self):
        return self.__grams * self.__grams_carb_per_gram_food

    # returns the total calories in the represented serving of the item 
    def get_calorie_content(self):
        return self.__grams * self.__calories_per_gram_food
        
    # getter; return the fat gram ratio 
    def get_fat_content_coefficient(self):
        return self.__grams_fat_per_gram_food
        
    # getter; return the protein gram ratio 
    def get_protein_content_coefficient(self):
        return self.__grams_protein_per_gram_food
        
    # getter; return the fat carb ratio 
    def get_carb_content_coefficient(self):
        return self.__grams_carb_per_gram_food

    # getter; return caloric density 
    def get_calorie_coefficient(self):
        return self.__calories_per_gram_food

    # getter; return the name
    def get_name(self):
        return self.__name


# A data structure representing a meal to be optimized for given goal nutrient
# ratios 
class Meal:
    
    # Constructor! Takes in: 
    #   meal_name           # a name to use to refer to the meal
    #   ratio_goal          # the minimum for the  macronutrient ratio (total grams fat) / (total grams protein + total grams carbs)
    #   calorie_goal_min    # the minimum calorie content of the optimized meal 
    #   calorie_goal_max    # the maximum calorie content of the optimized meal
    #   protein_goal        # the minimum protein content (in grams) of the optimized meal
    #   starting_food_items # a list of the potential meal ingredients (ingredients can also be added via class method)
    #   rounding_digits     # how many decimal places the results should be displayed to 
    def __init__( self,
                  meal_name             = "default",
                  ratio_goal            = 3.0,
                  calorie_goal_min      = 0.0,
                  calorie_goal_max      = sys.float_info.max,
                  protein_goal          = 0.0,
                  starting_food_items   = None,
                  rounding_digits       = 2
                ):
        
        self.__name                     = meal_name

        # apparently you have to do this in Python; that's wack 
        if starting_food_items == None:
            self.__food_items           = []
        else:
            self.__food_items           = starting_food_items
            
        self.__ratio_goal               = ratio_goal
        self.__calorie_goal_min         = calorie_goal_min
        self.__calorie_goal_max         = calorie_goal_max
        self.__protein_gram_goal_min    = protein_goal
        self.__rounding_digits          = rounding_digits
        
    # Include a new potential ingredient to the optimization 
    def add_food_item(self, new_food_item):
        self.__food_items.append(new_food_item)
        
    # Setter; choose how many total grams of fat should be in the optimized meal 
    def set_ratio_goal(self, new_ratio_goal):
        self.__ratio_goal               = new_ratio_goal

    # Setter; choose how many total grams of fat should be in the optimized meal 
    def set_calorie_goal_min(self, new_calorie_goal):
        self.__calorie_goal_min         = new_calorie_goal

    # Setter; choose how many total grams of fat should be in the optimized meal 
    def set_calorie_goal_max(self, new_calorie_goal):
        self.__calorie_goal_max         = new_calorie_goal
        # TODO check this is more than the min, also check that min is more than the max 

    # Setter; choose how many total grams of fat should be in the optimized meal 
    def protein_gram_goal_min(self, new_protein_goal):
        self.__protein_gram_goal_min    = new_protein_goal
        
        
    # Setter; choose how many digits post decimal point to display in prints
    def set_rounding_digits(self, new_rounding_digits):
        self.__rounding_digits          = new_rounding_digits
         
    # Optimize the food amounts via convex optimization to satisfy all given 
    # constraints and do as well with the objective function (currently minimizing unwanted foods) as possible
    #
    # Returns a boolean indicating success
    def optimize(self):     
        
        # sort the held-constant food items from the others; 
        # subtract the nutrients in the constant foods from the goals 
        food_items_to_be_optimized          = []
        constant_food_items_fat_content     = 0
        constant_food_items_protein_content = 0
        constant_food_items_carb_content    = 0
        
        #for food_item in self.__food_items:  TODO curremtly no-op; not too hard to implement tho 
        #    if food_item.get_is_constant():
        #        constant_food_items_fat_content     += food_item.get_fat_content    ()
        #        constant_food_items_protein_content += food_item.get_protein_content()
        #        constant_food_items_carb_content    += food_item.get_carb_content   ()               
        #    else:
        #        food_items_to_be_optimized.append(food_item)
            
        # build the system of equations 
        fat_coefficients        = []
        protein_coefficients    = []
        carb_coefficients       = []
        calorie_coefficients    = []
        minimize_flags          = []
        
        for food_item in self.__food_items:
            fat_coefficients.append                 ( food_item.get_fat_content_coefficient()       )
            protein_coefficients.append             ( food_item.get_protein_content_coefficient()   )
            carb_coefficients.append                ( food_item.get_carb_content_coefficient()      )
            calorie_coefficients.append             ( food_item.get_calorie_coefficient()           )
            if food_item.get_should_minimize():
                minimize_flags.append               ( 1.0                                           )
            else:
                minimize_flags.append               ( 0.0                                           )


        opt_food_grams          = variable(len(self.__food_items))

 
        non_neg_constraint      = (opt_food_grams                                       >= 0                                                    )
        ratio_constraint        = (
                                    dot(matrix(fat_coefficients), opt_food_grams)       >=
                                      ( dot(matrix(protein_coefficients), opt_food_grams) + dot(matrix(carb_coefficients), opt_food_grams) ) * self.__ratio_goal
                                  )
        min_protein_constraint  = ( dot(matrix(protein_coefficients), opt_food_grams)   >= self.__protein_gram_goal_min                         )
        min_calorie_constraint  = ( dot(matrix(calorie_coefficients), opt_food_grams)   >= self.__calorie_goal_min                              )
        max_calorie_constraint  = ( self.__calorie_goal_max                             >= dot(matrix(calorie_coefficients), opt_food_grams)    )

        optimization = op (
                            dot(matrix(minimize_flags), opt_food_grams),
                            [
                                non_neg_constraint,
                                ratio_constraint,
                                min_protein_constraint,
                                min_calorie_constraint,
                                max_calorie_constraint
                            ]
                          )
        
        optimization.solve()
        #for food_gram in opt_food_grams.value:
         #   print(round(food_gram,2))

        
        # solve the system of equations
        #try:
        #    solution = numpy.linalg.solve(coefficients_matrix, numpy.transpose(targets_matrix))
       # except Exception as e: 
       #     print("\nERROR: Solver complained! \"" + str(e) +"\"")
       #     return False
                
        # adjust all the food totals 
        for food_item, new_amount in zip(self.__food_items, opt_food_grams.value):
            food_item.set_grams(new_amount)
            
        return True
     
    # pretty print method! overrides normal print behavior!   
    #   list all the ingredients and their amounts, as well as the total nutrient
    #   levels and the comparison between them and the goals
    def __repr__(self):
        return_string           = ""
        fat_gram_total          = 0
        protein_gram_total      = 0
        carb_gram_total         = 0
        calorie_total           = 0
        
        return_string += ("\nMeal:\n\t" + str(self.__name))
        return_string += ("\n\n\tIngredients:\n")
        
        for food_item in self.__food_items:
            return_string += ( "\n\t\t" + str(food_item.get_name())                      + 
                               "\n\t\t\t\t\t"                                            + 
                               str(round(food_item.get_grams(), self.__rounding_digits)) + 
                               "g\n" 
                             )
            fat_gram_total      += food_item.get_fat_content() 
            protein_gram_total  += food_item.get_protein_content()
            carb_gram_total     += food_item.get_carb_content()
            calorie_total       += food_item.get_calorie_content()
            
        
        # print out the fat content details 
        return_string += ("\n\n\tCurrent meal fat content              :\t"      + 
                          str(round(fat_gram_total, self.__rounding_digits))     + 
                          "g"
                         )    
                         
        # print out the protein content details 
        return_string += ("\n\n\tCurrent meal protein content          :\t"      + 
                          str(round(protein_gram_total, self.__rounding_digits)) + 
                          "g"
                         )    
           
        # print out the carb content details   
        return_string += ("\n\n\tCurrent meal carb content             :\t"      + 
                          str(round(carb_gram_total, self.__rounding_digits))    + 
                          "g"
                         )

        # print out the ratio details
        if math.isclose(protein_gram_total + fat_gram_total, 0.0):
            return_string += ("\n\n\tCurrent meal macronutrient ratio      :\tN/A")
        else:
            return_string += ("\n\n\tCurrent meal macronutrient ratio      :\t"      + 
                              str(round(fat_gram_total/(protein_gram_total + carb_gram_total), self.__rounding_digits))
                             )    

        # print out the calorie details 
        return_string += ("\n\n\tCurrent meal calorie content          :\t"  + 
                          str(round(calorie_total, self.__rounding_digits))
                         )    
             
        return return_string
        

# test case
if __name__=='__main__':
    
    # make a new meal
    meal_one                        = Meal("Bacon & Fruit")
    
    # add the goals / constraints 
    calorie_target                  = 286.0
    calorie_wiggle_ratio            = 0.02
    meal_one.set_ratio_goal(3.50)
    meal_one.set_calorie_goal_min(calorie_target * (1.0 - calorie_wiggle_ratio))
    meal_one.set_calorie_goal_max(calorie_target * (1.0 + calorie_wiggle_ratio))
    meal_one.protein_gram_goal_min(5.700)

    # food_name, starting_grams, fat_gram_ratio, protein_gram_ratio, carb_gram_ratio, keep_constant = False, minimize = False
    
    # add the "real" food, locked for changes
    meal_one.add_food_item( Food_Item("Cream"  ,   0, 0.360, 0.020, 0.030, 3.440, False, False) )
    meal_one.add_food_item( Food_Item("Fruit",     0, 0.000, 0.010, 0.100, 0.440, False, False) )
    meal_one.add_food_item( Food_Item("Bacon",     0, 0.389, 0.389, 0.028, 5.170, False, False) )
    meal_one.add_food_item( Food_Item("Olive Oil", 0, 1.000, 0.000, 0.000, 9.000, False, False) )

    # rounding digits adjustment 
    meal_one.set_rounding_digits(4)
    
    # pre-optimize print
    #print(meal_one)
    
    # solve it
    it_worked = meal_one.optimize()
    
    # post-optimize print
    if it_worked:
        print(meal_one)

    # harder this time!
    meal_two                        = Meal("Eggs Benedict with Canadian Bacon") # WHERE'S THE BACON THO 
    
    # add the goals / constraints 
    calorie_target                  = 286.0
    calorie_wiggle_ratio            = 0.02
    meal_two.set_ratio_goal(3.50)
    meal_two.set_calorie_goal_min(calorie_target * (1.0 - calorie_wiggle_ratio))
    meal_two.set_calorie_goal_max(calorie_target * (1.0 + calorie_wiggle_ratio))
    meal_two.protein_gram_goal_min(5.700)

    # food_name, starting_grams, fat_gram_ratio, protein_gram_ratio, carb_gram_ratio, keep_constant = False, minimize = False
    
    # add the "real" food, locked for changes
    meal_two.add_food_item( Food_Item("Cream"                , 0, 0.360, 0.020, 0.030, 3.440, False, False) )
    meal_two.add_food_item( Food_Item("Fruit"                , 0, 0.000, 0.010, 0.100, 0.440, False, False) )
    meal_two.add_food_item( Food_Item("Egg (raw, mixed well)", 0, 0.095, 0.126, 0.007, 1.390, False, False) )
    meal_two.add_food_item( Food_Item("Kraft American Cheese", 0, 0.333, 0.190, 0.023, 3.850, False, False) )
    meal_two.add_food_item( Food_Item("Butter"               , 0, 0.811, 0.009, 0.001, 7.340, False, False) )

    # rounding digits adjustment 
    meal_two.set_rounding_digits(4)
    
    # pre-optimize print
    #print(meal_two)
    
    # solve it
    it_worked = meal_two.optimize()
    
    # post-optimize print
    if it_worked:
        print(meal_two)

# TODO keep_constant vs. minimize flags check each other
# TODO min / max value flag for each food?
# TODO equality constraint options for everything?
# TODO database file read-in for food items and/or meals
# TODO score system? points per gram food?
# TODO hold items constant 
