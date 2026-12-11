/**
 * The Meals sheet: saving the meal by name, the saved meals, the folder of meals that come with
 * the app (MealBank.tsx), and the day plan (DayPlan.tsx).
 */

import { useMemo, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { isCurrent } from "../balanced";
import { formatDate, formatRatio } from "../format";
import type { MealState } from "../meal";
import { deleteSavedMeal, loadSavedMeals, restoreSavedMeal, saveMealAs, type SavedMeal } from "../savedMeals";
import { DayPlanSection } from "./DayPlan";
import { Sheet } from "./dialogs";
import { MealBankFolder } from "./MealBank";
import { UndoMessage } from "./Undo";

interface Props {
  meal: MealState;
  onSaved: (saved: SavedMeal) => void;
  onOpen: (name: string, meal: MealState) => void;
  onClose: () => void;
}

/** "goal 2:1", and whether the meal was saved with amounts balanced for it. */
function goalText(meal: MealState): string {
  const balanced = meal.balanced !== undefined && isCurrent(meal.balanced, meal);
  return `goal ${formatRatio(meal.goals.ratio)}, ${balanced ? "balanced" : "not balanced"}`;
}

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/**
 * The name to offer for saving the meal: the one it was opened with, or its recipe's, unless
 * that would replace a saved meal of the user's own.
 */
function nameFor({ name, credit }: MealState, meals: readonly SavedMeal[]): string {
  if (name !== undefined) return name;
  return credit === undefined || meals.some((saved) => sameName(saved.name, credit.recipe)) ? "" : credit.recipe;
}

/**
 * Save the current meal by name, with its balanced amounts, open or delete saved meals, and plan
 * a day with them (all kept on the device).
 */
export function MealsPanel({ meal, onSaved, onOpen, onClose }: Props) {
  const [changes, setChanges] = useState(0);
  const meals = useMemo(() => loadSavedMeals(localStorage), [changes]);
  const [name, setName] = useState(() => nameFor(meal, meals));
  const [message, setMessage] = useState<string | null>(null);
  const [deleted, setDeleted] = useState<SavedMeal | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const empty = meal.ingredients.length === 0;

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === "" || empty) return;
    const replacing = meals.some((saved) => sameName(saved.name, name));
    const saved = saveMealAs(localStorage, name, meal);
    if (saved === null) {
      setMessage("The meal couldn't be saved: the browser's storage is full or turned off.");
      return;
    }
    setDeleted(null);
    setMessage(replacing ? `Saved, replacing the earlier "${saved.name}".` : `Saved "${saved.name}".`);
    setChanges((count) => count + 1);
    onSaved(saved);
  };
  const undoDelete = (saved: SavedMeal) => {
    flushSync(() => {
      restoreSavedMeal(localStorage, saved);
      setDeleted(null);
      setChanges((count) => count + 1);
    });
    // Undo, which had the focus, is gone: the focus goes to the meal that's back.
    list.current?.querySelector<HTMLButtonElement>(`[data-meal="${saved.id}"] button`)?.focus();
  };

  const contents = (close: () => void) => (
    <>
      <form onSubmit={save} className="inline-form">
        <label htmlFor="meal-name">Save this meal as</label>
        <div className="row">
          <input
            id="meal-name"
            autoComplete="off"
            value={name}
            placeholder="such as Breakfast"
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" className="primary" disabled={empty || name.trim() === ""}>
            Save
          </button>
        </div>
        {empty && <p className="muted">Add ingredients to save a meal.</p>}
      </form>
      {/* Kept on the page, so that screen readers read out each message put in it. */}
      <div role="status" className="meals-news">
        {deleted !== null ? (
          <UndoMessage key={deleted.id} message={`Deleted "${deleted.name}".`} onUndo={() => undoDelete(deleted)} />
        ) : (
          message !== null && <p className="muted">{message}</p>
        )}
      </div>
      {meals.length === 0 ? (
        <p className="muted">No saved meals yet. They're kept on this device only.</p>
      ) : (
        <ul ref={list} className="plain saved-meals">
          {meals.map((saved) => (
            <li key={saved.id} className="saved-meal" data-meal={saved.id}>
              <div>
                <strong>{saved.name}</strong>
                <span className="muted">
                  {" "}
                  · {saved.meal.ingredients.length} {saved.meal.ingredients.length === 1 ? "ingredient" : "ingredients"} ·{" "}
                  {goalText(saved.meal)} · saved {formatDate(saved.saved)}
                  {saved.meal.credit !== undefined && ` · recipe by ${saved.meal.credit.author}`}
                </span>
              </div>
              <div className="actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    onOpen(saved.name, saved.meal);
                    close();
                  }}
                >
                  Open
                </button>
                <button
                  type="button"
                  className="link-button"
                  aria-label={`Delete ${saved.name}`}
                  onClick={() => {
                    deleteSavedMeal(localStorage, saved.id);
                    setChanges((count) => count + 1);
                    setDeleted(saved);
                  }}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <MealBankFolder
        onOpen={(name, bankMeal) => {
          onOpen(name, bankMeal);
          close();
        }}
      />
      {meals.length > 0 && <DayPlanSection meals={meals} />}
    </>
  );
  return (
    <Sheet title="Meals" className="meals" onClose={onClose}>
      {contents}
    </Sheet>
  );
}
