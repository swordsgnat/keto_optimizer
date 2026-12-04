/**
 * The main screen: the meal's ratio against its goal, its ingredients, the Balance button and
 * its suggestions, with the Goals and Meals panels and the Add an ingredient sheet. The meal and
 * the device's settings are saved on the device whenever they change. Bigger changes (using a
 * suggestion, clearing the meal, opening or deleting a saved meal, removing an ingredient,
 * filling in a label's zeros) offer Undo.
 */

import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import type { Suggestion } from "../ketoBalance";
import { EMPTY_MEAL, loadMeal, mealReducer, saveMeal, suggestionAmounts, summarize, type MealAction } from "../meal";
import { formatDate } from "../format";
import { restoreSavedMeal } from "../savedMeals";
import { newVersion } from "../serviceWorker";
import { loadSettings, saveSettings, type Settings } from "../settings";
import { AddIngredient } from "./AddIngredient";
import { GoalsPanel } from "./GoalsPanel";
import { focusLost, useBalance, useFocusIfLost, useFoodData, usePanel } from "./hooks";
import { IngredientRow } from "./IngredientRow";
import { MealsPanel } from "./MealsPanel";
import { OfflineProducts } from "./OfflineProducts";
import { RatioGauge } from "./RatioGauge";
import { balanceNews, Suggestions } from "./Suggestions";

/** The app's name, as the page shows it. */
export const APP_NAME = "Keto Balance";

/** What was just done, with a way back (`id` tells one from the next). */
interface Undo {
  id: number;
  message: string;
  run: () => void;
}

export function App() {
  const [meal, dispatch] = useReducer(mealReducer, null, () => loadMeal(localStorage) ?? EMPTY_MEAL);
  const [settings, setSettings] = useState(() => loadSettings(localStorage));
  const food = useFoodData();
  const { run, start } = useBalance(meal, settings);
  const summary = useMemo(() => summarize(meal), [meal]);
  const [adding, setAdding] = useState(false);
  const goals = usePanel();
  const meals = usePanel();
  const [savedVersion, setSavedVersion] = useState(0);
  const [undo, setUndo] = useState<Undo | null>(null);
  const undoCount = useRef(0);
  const addButton = useRef<HTMLButtonElement>(null);
  const balanceButton = useRef<HTMLButtonElement>(null);
  const update = useSyncExternalStore(newVersion.subscribe, newVersion.get);
  const running = run?.running === true;

  useEffect(() => saveMeal(localStorage, meal), [meal]);
  useEffect(() => saveSettings(localStorage, settings), [settings]);

  /** Change the meal; an Undo offered before no longer applies. */
  const change = (action: MealAction) => {
    setUndo(null);
    dispatch(action);
  };
  const offerUndo = (message: string, back: () => void) => setUndo({ id: ++undoCount.current, message, run: back });
  /** Change the meal with a way back to how it was. */
  const undoable = (message: string, action: MealAction) => {
    const before = meal;
    offerUndo(message, () => dispatch({ type: "load", meal: before }));
    dispatch(action);
  };
  const runUndo = (done: Undo) => {
    flushSync(() => {
      done.run();
      setUndo(null);
    });
    // The undo message, which had the focus, is gone: the focus goes to the button before it.
    if (focusLost()) (balanceButton.current?.disabled ? addButton.current : balanceButton.current)?.focus();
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
          <button type="button" className="secondary" aria-expanded={meals.open} onClick={meals.toggle}>
            Meals
          </button>
          <button type="button" className="secondary" aria-expanded={goals.open} onClick={goals.toggle}>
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
        {meals.open && (
          <MealsPanel
            meal={meal}
            version={savedVersion}
            onSaved={(saved) => change({ type: "name", name: saved.name })}
            onOpen={(saved) => {
              undoable(`Opened "${saved.name}".`, { type: "load", meal: saved.meal });
              meals.close();
            }}
            onDeleted={(saved) =>
              offerUndo(`Deleted "${saved.name}".`, () => {
                restoreSavedMeal(localStorage, saved);
                setSavedVersion((version) => version + 1);
              })
            }
            onClose={meals.close}
          />
        )}
        <RatioGauge summary={summary} goals={meal.goals} onEditGoals={goals.show} />
        {goals.open && (
          <GoalsPanel
            goals={meal.goals}
            settings={settings}
            onChange={(changes) => change({ type: "goals", goals: changes })}
            onSettings={(changes: Partial<Settings>) => setSettings((current) => ({ ...current, ...changes }))}
            onClose={goals.close}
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
          <button ref={addButton} type="button" className="secondary wide" onClick={() => setAdding(true)}>
            Add an ingredient
          </button>
        </section>
        <button
          ref={balanceButton}
          type="button"
          className="primary wide balance"
          disabled={meal.ingredients.length === 0}
          // Not disabled while it runs, which would take the focus away from it.
          aria-disabled={running || undefined}
          onClick={() => !running && start()}
        >
          Balance
        </button>
        {/* Kept on the page, so that screen readers read out each message put in it. */}
        <div role="status">
          {undo !== null && <UndoMessage key={undo.id} message={undo.message} onUndo={() => runUndo(undo)} />}
        </div>
        <p className="visually-hidden balance-news" role="status">
          {balanceNews(run)}
        </p>
        {run !== null && <Suggestions run={run} meal={meal} kitchenMeasures={settings.kitchenMeasures} onUse={use} />}
      </main>
      <footer className="app-footer">
        <p>
          <strong>Not medical advice.</strong> {APP_NAME} helps plan meals for a general keto diet. If you follow a
          ketogenic diet for a medical condition, follow your care team's plan.
        </p>
        <p>
          Food values from USDA FoodData Central
          {food.data !== null && ` (branded foods as of ${formatDate(food.data.meta.sources.branded)})`}, and, for products it doesn't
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
        <p>
          By Tanner Lindsay and Nathaniel Cope · MIT License ·{" "}
          {/* The page the build makes (scripts/licensesPlugin.ts); a new tab, as an installed app has no Back button. */}
          <a href="licenses.html" target="_blank" rel="noreferrer">
            Open-source licenses
          </a>
        </p>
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

/** What was just done, with Undo. It takes the focus if the control that did it is gone (an ingredient's Remove). */
function UndoMessage({ message, onUndo }: { message: string; onUndo: () => void }) {
  const ref = useFocusIfLost<HTMLDivElement>();
  return (
    <div className="undo" ref={ref} tabIndex={-1}>
      <span>{message}</span>
      <button type="button" className="link-button" onClick={onUndo}>
        Undo
      </button>
    </div>
  );
}
