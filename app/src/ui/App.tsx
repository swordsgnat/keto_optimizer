/**
 * The main screen, from left to right: the meal as it's typed, the Balance button, and the
 * balanced amounts, with each side's totals underneath. On a narrow screen one side shows at a
 * time, under a bar with both sides' names and Balance between them. Add an ingredient, Meals and
 * Settings open as sheets over it. The meal (with its balanced amounts) and the device's settings
 * are saved on the device whenever they change.
 */

import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { balanceKey, isCurrent, summarizeBalanced } from "../balanced";
import { formatDate, formatRatio } from "../format";
import { EMPTY_MEAL, loadMeal, mealReducer, saveMeal, summarize, type BalancedMeal, type MealAction } from "../meal";
import { newVersion } from "../serviceWorker";
import { loadSettings, saveSettings, type Settings } from "../settings";
import { followTheme } from "../theme";
import { AddIngredient } from "./AddIngredient";
import { BalanceControl } from "./BalanceControl";
import { BalancedSide } from "./BalancedSide";
import { focusLost, useBalance, useFoodData, useNarrow } from "./hooks";
import { MealsPanel } from "./MealsPanel";
import { MealSide } from "./MealSide";
import { SettingsPanel } from "./SettingsPanel";
import type { Undo } from "./Undo";

/** The app's name, as the page shows it. */
export const APP_NAME = "Keto Balance";

type Side = "meal" | "balanced";

export function App() {
  const [meal, dispatch] = useReducer(mealReducer, null, () => loadMeal(localStorage) ?? EMPTY_MEAL);
  const [settings, setSettings] = useState(() => loadSettings(localStorage));
  const food = useFoodData();
  const keepBalanced = useCallback((balanced: BalancedMeal | null) => dispatch({ type: "balanced", balanced }), []);
  const { running, failure, news, start, forget } = useBalance(meal, settings, keepBalanced);
  const [sheet, setSheet] = useState<"add" | "meals" | "settings" | null>(null);
  const narrow = useNarrow();
  const [side, setSide] = useState<Side>("meal");   // the one shown on a narrow screen
  const [undo, setUndo] = useState<Undo | null>(null);
  const undoCount = useRef(0);
  const addButton = useRef<HTMLButtonElement>(null);
  const balanceButton = useRef<HTMLButtonElement>(null);
  const update = useSyncExternalStore(newVersion.subscribe, newVersion.get);

  useEffect(() => saveMeal(localStorage, meal), [meal]);
  useEffect(() => saveSettings(localStorage, settings), [settings]);
  useEffect(() => followTheme(settings.theme), [settings.theme]);

  /** Change the meal; an Undo offered before no longer applies. */
  const change = (action: MealAction) => {
    setUndo(null);
    dispatch(action);
  };
  /** Change the meal with a way back to how it was. */
  const undoable = (message: string, action: MealAction) => {
    const before = meal;
    undoCount.current += 1;
    setUndo({ id: undoCount.current, message, run: () => dispatch({ type: "load", meal: before }) });
    dispatch(action);
  };
  const runUndo = (done: Undo) => {
    flushSync(() => {
      done.run();
      setUndo(null);
    });
    // The undo message, which had the focus, is gone: the focus goes to the button next to it.
    if (focusLost()) addButton.current?.focus();
  };
  const clear = () => {
    forget();
    undoable("Meal cleared.", { type: "load", meal: { ...EMPTY_MEAL, goals: meal.goals } });
  };
  const changeSettings = (changes: Partial<Settings>) => setSettings((current) => ({ ...current, ...changes }));
  const closeSheet = () => setSheet(null);

  const balanced = meal.balanced ?? null;
  const explanation = failure?.explanation ?? null;
  const outdated = failure !== null ? failure.key !== balanceKey(meal, settings)
    : balanced !== null && !isCurrent(balanced, meal, settings);
  const control = (
    <BalanceControl
      meal={meal}
      settings={settings}
      running={running}
      news={news}
      balanceButton={balanceButton}
      compact={narrow}
      onBalance={() => {
        setUndo(null);
        setSide("balanced");
        start();
      }}
      onGoals={(goals) => change({ type: "goals", goals })}
      onSettings={changeSettings}
    />
  );
  /** A side's name and ratio, in the bar of a narrow screen; pressing it shows that side. */
  const tab = (shows: Side, name: string, ratio: number | null) => (
    <button type="button" className="side-tab" aria-pressed={side === shows} aria-controls={`side-${shows}`}
            onClick={() => setSide(shows)}>
      <span className="side-tab-name">{name}</span>
      <span>{formatRatio(ratio)}</span>
    </button>
  );

  return (
    <>
      <header className="app-header">
        <h1>{APP_NAME}</h1>
        <div className="header-actions">
          {/* Safari doesn't focus a pressed button, and the focus comes back here after opening a meal: else the page
              would scroll down to the undo message, which takes a lost focus. */}
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={(event) => {
              event.currentTarget.focus();
              setSheet("meals");
            }}
          >
            Meals
          </button>
          <button type="button" aria-haspopup="dialog" onClick={() => setSheet("settings")}>
            Settings
          </button>
        </div>
      </header>
      {update !== null && (
        <div className="update-notice" role="status">
          <span>A new version of {APP_NAME} is ready.</span>
          <button type="button" className="link-button" onClick={() => update()}>
            Reload
          </button>
        </div>
      )}
      <main className={narrow ? "sides narrow" : "sides"}
            style={{ "--rows": Math.max(1, meal.ingredients.length, balanced?.ingredients.length ?? 0) } as CSSProperties}>
        {narrow && (
          <div className="side-bar">
            {tab("meal", "Your meal", summarize(meal).ratio)}
            {control}
            {tab("balanced", "Balanced", balanced === null || failure !== null ? null : summarizeBalanced(balanced).ratio)}
          </div>
        )}
        <MealSide
          meal={meal}
          food={food}
          undo={undo}
          addButton={addButton}
          hidden={narrow && side !== "meal"}
          onChange={change}
          onUndoableChange={undoable}
          onAdd={() => setSheet("add")}
          onClear={clear}
          onUndo={runUndo}
        />
        {!narrow && control}
        <BalancedSide
          balanced={balanced}
          explanation={explanation}
          outdated={outdated}
          running={running}
          goals={meal.goals}
          hidden={narrow && side !== "balanced"}
        />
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
      {sheet === "add" && (
        <AddIngredient food={food} netCarbs={meal.goals.netCarbs} onAdd={(ingredient) => change({ type: "add", ingredient })}
                       onClose={closeSheet} />
      )}
      {sheet === "meals" && (
        <MealsPanel
          meal={meal}
          onSaved={(saved) => change({ type: "name", name: saved.name })}
          onOpen={(name, opened) => {
            forget();
            undoable(`Opened "${name}".`, { type: "load", meal: opened });
            setSide("meal");
          }}
          onClose={closeSheet}
        />
      )}
      {sheet === "settings" && (
        <SettingsPanel settings={settings} food={food} onSettings={changeSettings} onClose={closeSheet} />
      )}
    </>
  );
}
