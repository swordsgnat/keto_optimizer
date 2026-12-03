''' 
/************************************************
*   Program :   Keto Meal Optimizer             *
*   Devs    :   Tanner Lindsay  (main)          *
*               Nate Cope       (auxilliary)    *
*   Company :   Rite Solutions                  *
*   Version :   1.1                             *
*   Date    :   Jan 2023                        *
*   Notes   :   Linear equation solver version  *
************************************************/
'''

import numpy
import cvxopt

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
    #   keep_constant       # signifyer to not change the amount of this item 
    def __init__(self, food_name, starting_grams, 
                 fat_gram_ratio, protein_gram_ratio, carb_gram_ratio,
                 keep_constant = False):
        self.__name                         = food_name
        self.__grams                        = starting_grams
        self.__grams_fat_per_gram_food      = fat_gram_ratio
        self.__grams_protein_per_gram_food  = protein_gram_ratio
        self.__grams_carb_per_gram_food     = carb_gram_ratio
        self.__is_constant                  = keep_constant

         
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
        
    # setter; changes whether a food item amount will be changed by the 
    # by the optimization or not 
    def set_is_constant(self, new_is_constant):
        self.__is_constant = new_is_constant
        
    # getter; returns whether this food item is locked for changes or free 
    def get_is_constant(self):
        return self.__is_constant
        
    # returns the total grams of fat in the represented serving of the item  
    def get_fat_content(self):
        return self.__grams * self.__grams_fat_per_gram_food
        
    # returns the total grams of protein in the represented serving of the item 
    def get_protein_content(self):
        return self.__grams * self.__grams_protein_per_gram_food
        
    # returns the total grams of carbs in the represented serving of the item 
    def get_carb_content(self):
        return self.__grams * self.__grams_carb_per_gram_food
        
    # getter; return the fat gram ratio 
    def get_fat_content_coefficient(self):
        return self.__grams_fat_per_gram_food
        
    # getter; return the protein gram ratio 
    def get_protein_content_coefficient(self):
        return self.__grams_protein_per_gram_food
        
    # getter; return the fat carb ratio 
    def get_carb_content_coefficient(self):
        return self.__grams_carb_per_gram_food

    # getter; return the name
    def get_name(self):
        return self.__name


# A data structure representing a meal to be optimized for given goal nutrient
# ratios 
class Meal:
    
    # Constructor! Takes in:
    #   meal_name           # a name to use to refer to the meal
    #   fat_goal            # how many total grams of fat should be in the 
    #                         optimized meal (can also be set by class method)
    #   protein_goal        # how many total grams of protein should be in the 
    #                         optimized meal (can also be set by class method)  
    #   carb_goal           # how many total grams of carbs should be in the 
    #                         optimized meal (can also be set by class method)     
    #   starting_food_items # a list of the potential meal ingredients  
    #                         (ingredients can also be added via class method)
    #   rounding_digits     # how many decimal places the results should be   
    #                         displayed to 
    def __init__(self, meal_name = "default", fat_goal = 0, protein_goal = 0, 
                 carb_goal = 0, starting_food_items = [], rounding_digits = 2):
        self.__name                 = meal_name
        self.__food_items           = starting_food_items
        self.__fat_goal_grams       = fat_goal
        self.__protein_goal_grams   = protein_goal
        self.__carb_goal_grams      = carb_goal
        self.__rounding_digits      = rounding_digits
        
    # Include a new potential ingredient to the optimization 
    def add_food_item(self, new_food_item):
        self.__food_items.append(new_food_item)
        
    # Setter; choose how many total grams of fat should be in the optimized meal 
    def set_fat_goal_grams(self, new_fat_goal):
        self.__fat_goal_grams       = new_fat_goal
        
    # Setter; choose how many total grams of protein should be in the optimized meal
    def set_protein_goal_grams(self, new_protein_goal):
        self.__protein_goal_grams   = new_protein_goal
        
    # Setter; choose how many total grams of carbs should be in the optimized meal
    def set_carb_goal_grams(self, new_carb_goal):
        self.__carb_goal_grams      = new_carb_goal
        
    # Setter; choose how many digits post decimal point to display in prints
    def set_rounding_digits(self, new_rounding_digits):
        self.__rounding_digits      = new_rounding_digits
         
    # (currently) solve the system and calculate the exact right amount of each 
    # ingredient in the meal to hit the goals set for the meal. Change the grams
    # of each ingredient to reflect this solution. 
    # Alternatively, complain if the system is over- or under-constrained, or
    # if the solution is non-realistic (i.e., it has negative ingredient amounts)
    #
    # Returns a boolean indicating success
    def optimize(self):     
        
        # sort the held-constant food items from the others; 
        # subtract the nutrients in the constant foods from the goals 
        food_items_to_be_optimized          = []
        constant_food_items_fat_content     = 0
        constant_food_items_protein_content = 0
        constant_food_items_carb_content    = 0
        
        for food_item in self.__food_items:
            if food_item.get_is_constant():
                constant_food_items_fat_content     += food_item.get_fat_content    ();
                constant_food_items_protein_content += food_item.get_protein_content();
                constant_food_items_carb_content    += food_item.get_carb_content   ();                
            else:
                food_items_to_be_optimized.append(food_item)
                
        # build targets array (doing so now lets us check its length to 
        #                      determine solve feasbility instead of using a 
        #                      magic number, which is sweet) 
        targets = [] 
        targets.append(self.__fat_goal_grams     - constant_food_items_fat_content     )
        targets.append(self.__protein_goal_grams - constant_food_items_protein_content )
        targets.append(self.__carb_goal_grams    - constant_food_items_carb_content    )
                
        # figure out if we can solve the system even in theory  
        print("\nThere are " + str(len(targets))   + " goal equations and " + 
              str(len(food_items_to_be_optimized)) + " food items to be optimized.")
              
        if len(targets) > len(food_items_to_be_optimized):
            print("\nERROR: The system is overconstrained. Try locking down less food items!")
            return False 
        elif len(targets) < len(food_items_to_be_optimized):
            print("\nERROR: The system is underconstrained. Try locking down more food items!")
            return False
        else:
            print("\nProceeding with solving...")
            
        # build the system of equations 
        fat_coefficients        = []
        protein_coefficients    = []
        carb_coefficients       = []

        for food_item in food_items_to_be_optimized:
            fat_coefficients.append     ( food_item.get_fat_content_coefficient()     )
            protein_coefficients.append ( food_item.get_protein_content_coefficient() )
            carb_coefficients.append    ( food_item.get_carb_content_coefficient()    )
                
        coefficients_matrix = numpy.array([fat_coefficients, protein_coefficients, carb_coefficients])
        
        targets_matrix = numpy.array( [ targets ] )
        
        # solve the system of equations
        try:
            solution = numpy.linalg.solve(coefficients_matrix, numpy.transpose(targets_matrix))
        except Exception as e: 
            print("\nERROR: Solver complained! \"" + str(e) +"\"")
            return False
        
        # gotta get the results back out of the weird set of arrays they end up
        # in (flatten the array-of-arrays)
        new_grams = []
        for sublist in solution:
            for item in sublist:
                new_grams.append(item)
        
        # complain if the solution involves negative food amounts 
        for value in new_grams:
            if value < 0:
                print("\nERROR: Non-realistic result generated. No real solution possible for this optimization.")
                return False
                
        # adjust all the food totals 
        for food_item, new_amount in zip(food_items_to_be_optimized, new_grams):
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
        
        return_string += ("\nMeal:\n\t" + str(self.__name))
        return_string += ("\n\n\tIngredients:\n")
        
        for food_item in self.__food_items:
            return_string += ( "\n\t\t" + str(food_item.get_name())                      + 
                               "\n\t\t\t\t\t"                                            + 
                               str(round(food_item.get_grams(), self.__rounding_digits)) + 
                               "g\n" 
                             )
            fat_gram_total      += food_item.get_fat_content(); 
            protein_gram_total  += food_item.get_protein_content(); 
            carb_gram_total     += food_item.get_carb_content(); 
            
        
        # print out the fat content details 
        return_string += ("\n\n\tCurrent meal fat content              :\t"      + 
                          str(round(fat_gram_total, self.__rounding_digits))     + 
                          "g"
                         )    
        return_string += ("\n\tGoal meal fat content                 :\t"        + 
                          str(self.__fat_goal_grams)                             + 
                          "g"
                         )  
        return_string += ("\n\tPercent goal fat content achieved     :\t"        + 
                          str( 
                                round(
                                        (fat_gram_total/self.__fat_goal_grams) * 100,
                                        self.__rounding_digits
                                     )
                             )                                                   + 
                          "%"
                         )
                         
        # print out the protein content details 
        return_string += ("\n\n\tCurrent meal protein content          :\t"      + 
                          str(round(protein_gram_total, self.__rounding_digits)) + 
                          "g"
                         )    
        return_string += ("\n\tGoal meal protein content             :\t"        + 
                          str(self.__protein_goal_grams)                         + 
                          "g"
                         )  
        return_string += ("\n\tPercent goal protein content achieved :\t"        + 
                          str( 
                                round(
                                        (protein_gram_total/self.__protein_goal_grams) * 100,
                                        self.__rounding_digits
                                     )
                             )                                                   + 
                          "%"
                         ) 
           
        # print out the carb content details   
        return_string += ("\n\n\tCurrent meal carb content             :\t"      + 
                          str(round(carb_gram_total, self.__rounding_digits))    + 
                          "g"
                         )    
        return_string += ("\n\tGoal meal carb content                :\t"        + 
                          str(self.__carb_goal_grams)                            + 
                          "g"
                         )  
        return_string += ("\n\tPercent goal carb content achieved    :\t"        + 
                          str( 
                                round(
                                        (carb_gram_total/self.__carb_goal_grams) * 100,
                                        self.__rounding_digits
                                     )
                             )                                                   + 
                          "%"
                         ) 
             
        return return_string
        

# test case
if __name__=='__main__':
    
    # constant test
    brick = Food_Item("Brick",  12.4, 0.001, 0.889, 0.01, True)
    brick.set_grams(17.7)
    
    # make a new meal
    test_meal = Meal("Terri-Bad Breakfast")
    
    # add the goals (the hard way)
    test_meal.set_fat_goal_grams    (30.3); 
    test_meal.set_protein_goal_grams(50.5); 
    test_meal.set_carb_goal_grams   (15.1); 
    
    # add the "real" food, locked for changes
    test_meal.add_food_item( Food_Item("Bacon",  10, 0.231, 0.177, 0.05, True) )
    test_meal.add_food_item( Food_Item("Waffle", 15, 0.109, 0.03, 0.766, True) )
    
    # add the three "fixer" foods, able to be changed  
    test_meal.add_food_item( Food_Item("Protein powder", 0, 0.011, 0.821, 0.031, False) )
    test_meal.add_food_item( Food_Item("Olive oil"     , 0, 0.891, 0.072, 0    , False) )
    test_meal.add_food_item( Food_Item("Simple syrup"  , 0, 0    , 0    , 0.936, False) )
    
    # equivalent equations test 
    #test_meal.add_food_item( Food_Item("Olive oil"     , 0, 0    , 0    , 0.936, False) )
    
    # rounding digits test
    test_meal.set_rounding_digits(4)
    
    # pre-optimize print
    print(test_meal)
    
    # solve it
    it_worked = test_meal.optimize()
    
    # post-optimize print
    if it_worked:
        print(test_meal)

    # just get it to stay open
    #while (true):
#	sleep(1)

