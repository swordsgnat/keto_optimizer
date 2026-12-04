/** The Meals panel: saving the meal by name, the saved meals, and the day plan (DayPlan.tsx). */

import { useMemo, useState, type FormEvent } from "react";
import { formatDate, formatRatio } from "../format";
import type { MealState } from "../meal";
import { deleteSavedMeal, loadSavedMeals, saveMealAs, type SavedMeal } from "../savedMeals";
import { DayPlanSection } from "./DayPlan";

interface Props {
  meal: MealState;
  /** Changes whenever saved meals change elsewhere (an undone delete), to list them again. */
  version: number;
  onSaved: (saved: SavedMeal) => void;
  onOpen: (saved: SavedMeal) => void;
  onDeleted: (saved: SavedMeal) => void;
  onClose: () => void;
}

/** Save the current meal by name, open or delete saved meals, and plan a day with them (all kept on the device). */
export function MealsPanel({ meal, version, onSaved, onOpen, onDeleted, onClose }: Props) {
  const [name, setName] = useState(meal.name ?? "");
  const [changes, setChanges] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const meals = useMemo(() => loadSavedMeals(localStorage), [version, changes]);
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
    setMessage(replacing ? `Saved, replacing the earlier "${saved.name}".` : `Saved "${saved.name}".`);
    setChanges((count) => count + 1);
    onSaved(saved);
  };

  return (
    <section className="card meals" aria-labelledby="meals-title">
      <h2 id="meals-title">Saved meals</h2>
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
      {message !== null && (
        <p role="status" className="muted">
          {message}
        </p>
      )}
      {meals.length === 0 ? (
        <p className="muted">No saved meals yet. They're kept on this device only.</p>
      ) : (
        <ul className="plain saved-meals">
          {meals.map((saved) => (
            <li key={saved.id} className="saved-meal">
              <div>
                <strong>{saved.name}</strong>
                <span className="muted">
                  {" "}
                  · {saved.meal.ingredients.length} {saved.meal.ingredients.length === 1 ? "ingredient" : "ingredients"} · goal{" "}
                  {formatRatio(saved.meal.goals.ratio)} · saved {formatDate(saved.saved)}
                </span>
              </div>
              <div className="actions">
                <button type="button" className="secondary" onClick={() => onOpen(saved)}>
                  Open
                </button>
                <button
                  type="button"
                  className="link-button"
                  aria-label={`Delete ${saved.name}`}
                  onClick={() => {
                    deleteSavedMeal(localStorage, saved.id);
                    setChanges((count) => count + 1);
                    onDeleted(saved);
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
      <button type="button" className="secondary" onClick={onClose}>
        Done
      </button>
    </section>
  );
}
