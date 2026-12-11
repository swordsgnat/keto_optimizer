/** The Meals sheet: saving the meal by name, the saved meals, and the day plan (DayPlan.tsx). */

import { useMemo, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { isCurrent } from "../balanced";
import { formatDate, formatRatio } from "../format";
import type { MealState } from "../meal";
import { deleteSavedMeal, loadSavedMeals, restoreSavedMeal, saveMealAs, type SavedMeal } from "../savedMeals";
import { DayPlanSection } from "./DayPlan";
import { Sheet } from "./dialogs";
import { UndoMessage } from "./Undo";

interface Props {
  meal: MealState;
  onSaved: (saved: SavedMeal) => void;
  onOpen: (saved: SavedMeal) => void;
  onClose: () => void;
}

/** "goal 2:1", and whether the meal was saved with amounts balanced for it. */
function goalText(meal: MealState): string {
  const balanced = meal.balanced !== undefined && isCurrent(meal.balanced, meal);
  return `goal ${formatRatio(meal.goals.ratio)}, ${balanced ? "balanced" : "not balanced"}`;
}

/**
 * Save the current meal by name, with its balanced amounts, open or delete saved meals, and plan
 * a day with them (all kept on the device).
 */
export function MealsPanel({ meal, onSaved, onOpen, onClose }: Props) {
  const [name, setName] = useState(meal.name ?? "");
  const [changes, setChanges] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [deleted, setDeleted] = useState<SavedMeal | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const meals = useMemo(() => loadSavedMeals(localStorage), [changes]);
  const empty = meal.ingredients.length === 0;

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === "" || empty) return;
    const replacing = meals.some((saved) => saved.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase());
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
                </span>
              </div>
              <div className="actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    onOpen(saved);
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
      {meals.length > 0 && <DayPlanSection meals={meals} />}
    </>
  );
  return (
    <Sheet title="Saved meals" className="meals" onClose={onClose}>
      {contents}
    </Sheet>
  );
}
