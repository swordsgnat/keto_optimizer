import { useEffect, useMemo, useReducer, useState } from "react";
import type { Suggestion } from "../ketoBalance";
import { EMPTY_MEAL, loadMeal, mealReducer, saveMeal, suggestionAmounts, summarize, type MealAction, type MealState } from "../meal";
import { AddIngredient } from "./AddIngredient";
import { GoalsPanel } from "./GoalsPanel";
import { useBalance, useFoodData } from "./hooks";
import { IngredientRow } from "./IngredientRow";
import { RatioGauge } from "./RatioGauge";
import { Suggestions } from "./Suggestions";

/** Working title; see the plan in CLAUDE.md. */
export const APP_NAME = "Keto Balance";

export function App() {
  const [meal, dispatch] = useReducer(mealReducer, null, () => loadMeal(localStorage) ?? EMPTY_MEAL);
  const food = useFoodData();
  const { run, start } = useBalance(meal);
  const summary = useMemo(() => summarize(meal), [meal]);
  const [adding, setAdding] = useState(false);
  const [goalsOpen, setGoalsOpen] = useState(false);
  const [undo, setUndo] = useState<{ meal: MealState; message: string } | null>(null);

  useEffect(() => saveMeal(localStorage, meal), [meal]);

  const change = (action: MealAction) => {
    setUndo(null);
    dispatch(action);
  };
  const use = (suggestion: Suggestion) => {
    if (run === null) return;
    setUndo({ meal, message: "Amounts updated." });
    dispatch({ type: "apply", amounts: suggestionAmounts(run.ids, suggestion) });
  };
  const clear = () => {
    setUndo({ meal, message: "Meal cleared." });
    dispatch({ type: "load", meal: { ...EMPTY_MEAL, goals: meal.goals } });
  };

  return (
    <>
      <header className="app-header">
        <h1>{APP_NAME}</h1>
        <button type="button" className="secondary" aria-expanded={goalsOpen} onClick={() => setGoalsOpen(!goalsOpen)}>
          Goals
        </button>
      </header>
      <main>
        <RatioGauge summary={summary} goals={meal.goals} onEditGoals={() => setGoalsOpen(true)} />
        {goalsOpen && (
          <GoalsPanel goals={meal.goals} onChange={(goals) => change({ type: "goals", goals })} onClose={() => setGoalsOpen(false)} />
        )}
        <section className="card" aria-labelledby="ingredients-title">
          <div className="section-head">
            <h2 id="ingredients-title">Ingredients</h2>
            {meal.ingredients.length > 0 && (
              <button type="button" className="link-button" onClick={clear}>
                Clear the meal
              </button>
            )}
          </div>
          {meal.ingredients.length === 0 ? (
            <p className="muted">
              Add the foods in your meal: type a barcode, search for a food, or enter the values from a label. Then
              Balance suggests amounts that reach your goal.
            </p>
          ) : (
            <ul className="ingredients">
              {meal.ingredients.map((item) => (
                <IngredientRow key={item.id} item={item} netCarbs={meal.goals.netCarbs} onChange={change} />
              ))}
            </ul>
          )}
          <button type="button" className="secondary wide" onClick={() => setAdding(true)}>
            Add an ingredient
          </button>
        </section>
        <button
          type="button"
          className="primary wide balance"
          disabled={meal.ingredients.length === 0 || run?.running === true}
          onClick={start}
        >
          Balance
        </button>
        {undo !== null && (
          <div className="undo" role="status">
            <span>{undo.message}</span>
            <button
              type="button"
              className="link-button"
              onClick={() => {
                dispatch({ type: "load", meal: undo.meal });
                setUndo(null);
              }}
            >
              Undo
            </button>
          </div>
        )}
        {run !== null && <Suggestions run={run} meal={meal} onUse={use} />}
      </main>
      <footer className="app-footer">
        <p>
          <strong>Not medical advice.</strong> {APP_NAME} helps plan meals for a general keto diet. If you follow a
          ketogenic diet for a medical condition, follow your care team's plan.
        </p>
        <p>
          Food values from USDA FoodData Central
          {food.data !== null && ` (branded foods as of ${food.data.meta.sources.branded})`}, and, for products it doesn't
          have, from{" "}
          <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">
            Open Food Facts
          </a>{" "}
          under the Open Database License.
        </p>
        <p>
          Privacy: your meals and saved products stay on this device. A barcode is sent to Open Food Facts only when you
          choose to look it up there.
        </p>
        <p>By Tanner Lindsay and Nathaniel Cope · MIT License</p>
      </footer>
      {adding && (
        <AddIngredient
          food={food}
          netCarbs={meal.goals.netCarbs}
          onAdd={(ingredient) => change({ type: "add", ingredient })}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
}
