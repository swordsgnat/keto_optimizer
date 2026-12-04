import { useEffect, useMemo, useReducer, useState, useSyncExternalStore } from "react";
import type { Suggestion } from "../ketoBalance";
import { EMPTY_MEAL, loadMeal, mealReducer, saveMeal, suggestionAmounts, summarize, type MealAction } from "../meal";
import { restoreSavedMeal } from "../savedMeals";
import { newVersion } from "../serviceWorker";
import { loadSettings, saveSettings, type Settings } from "../settings";
import { AddIngredient } from "./AddIngredient";
import { GoalsPanel } from "./GoalsPanel";
import { useBalance, useFoodData } from "./hooks";
import { IngredientRow } from "./IngredientRow";
import { MealsPanel } from "./MealsPanel";
import { OfflineProducts } from "./OfflineProducts";
import { RatioGauge } from "./RatioGauge";
import { Suggestions } from "./Suggestions";

/** The app's name (decided by the user, 2026-12-03). */
export const APP_NAME = "Keto Balance";

export function App() {
  const [meal, dispatch] = useReducer(mealReducer, null, () => loadMeal(localStorage) ?? EMPTY_MEAL);
  const [settings, setSettings] = useState(() => loadSettings(localStorage));
  const food = useFoodData();
  const { run, start } = useBalance(meal, settings);
  const summary = useMemo(() => summarize(meal), [meal]);
  const [adding, setAdding] = useState(false);
  const [goalsOpen, setGoalsOpen] = useState(false);
  const [mealsOpen, setMealsOpen] = useState(false);
  const [savedVersion, setSavedVersion] = useState(0);
  const [undo, setUndo] = useState<{ message: string; run: () => void } | null>(null);
  const update = useSyncExternalStore(newVersion.subscribe, newVersion.get);

  useEffect(() => saveMeal(localStorage, meal), [meal]);
  useEffect(() => saveSettings(localStorage, settings), [settings]);

  const change = (action: MealAction) => {
    setUndo(null);
    dispatch(action);
  };
  /** Change the meal with a way back to how it was. */
  const undoable = (message: string, action: MealAction) => {
    const before = meal;
    setUndo({ message, run: () => dispatch({ type: "load", meal: before }) });
    dispatch(action);
  };
  const use = (suggestion: Suggestion) => {
    if (run !== null) undoable("Amounts updated.", { type: "apply", amounts: suggestionAmounts(run.ids, suggestion) });
  };
  const clear = () => undoable("Meal cleared.", { type: "load", meal: { ...EMPTY_MEAL, goals: meal.goals } });

  return (
    <>
      <header className="app-header">
        <h1>{APP_NAME}</h1>
        <div className="header-actions">
          <button type="button" className="secondary" aria-expanded={mealsOpen} onClick={() => setMealsOpen(!mealsOpen)}>
            Meals
          </button>
          <button type="button" className="secondary" aria-expanded={goalsOpen} onClick={() => setGoalsOpen(!goalsOpen)}>
            Goals
          </button>
        </div>
      </header>
      <main>
        {update !== null && (
          <div className="update-notice" role="status">
            <span>A new version of {APP_NAME} is ready.</span>
            <button type="button" className="link-button" onClick={() => update()}>
              Reload
            </button>
          </div>
        )}
        {mealsOpen && (
          <MealsPanel
            meal={meal}
            version={savedVersion}
            onSaved={(saved) => change({ type: "name", name: saved.name })}
            onOpen={(saved) => {
              undoable(`Opened "${saved.name}".`, { type: "load", meal: saved.meal });
              setMealsOpen(false);
            }}
            onDeleted={(saved) =>
              setUndo({
                message: `Deleted "${saved.name}".`,
                run: () => {
                  restoreSavedMeal(localStorage, saved);
                  setSavedVersion((version) => version + 1);
                },
              })
            }
            onClose={() => setMealsOpen(false)}
          />
        )}
        <RatioGauge summary={summary} goals={meal.goals} onEditGoals={() => setGoalsOpen(true)} />
        {goalsOpen && (
          <GoalsPanel
            goals={meal.goals}
            settings={settings}
            onChange={(goals) => change({ type: "goals", goals })}
            onSettings={(changes: Partial<Settings>) => setSettings((current) => ({ ...current, ...changes }))}
            onClose={() => setGoalsOpen(false)}
          >
            <OfflineProducts food={food} />
          </GoalsPanel>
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
              Add the foods in your meal: scan or type a barcode, search for a food, or enter the values from a label. Then
              Balance suggests amounts that reach your goal.
            </p>
          ) : (
            <ul className="ingredients">
              {meal.ingredients.map((item) => (
                <IngredientRow key={item.id} item={item} netCarbs={meal.goals.netCarbs} food={food} onChange={change}
                               onUndoableChange={undoable} />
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
                undo.run();
                setUndo(null);
              }}
            >
              Undo
            </button>
          </div>
        )}
        {run !== null && <Suggestions run={run} meal={meal} kitchenMeasures={settings.kitchenMeasures} onUse={use} />}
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
          Privacy: your meals and saved products stay on this device. A barcode is sent to Open Food Facts when it isn't in
          the app's own data, or when you compare a product's values with theirs.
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
