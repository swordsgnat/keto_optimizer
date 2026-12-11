/**
 * React hooks the screen shares: the food data, Balance in its worker, the screen's width, and
 * keeping the keyboard focus somewhere useful when what had it goes away.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { BalanceClient } from "../balanceClient";
import { balancedFrom, balanceKey, summarizeBalanced } from "../balanced";
import { balancedNotes, changeCount, explainProblem, type Explanation } from "../explain";
import { fetchJson, FoodData, type GenericFood } from "../foodData";
import { formatRatio } from "../format";
import { toMealInput, type BalancedMeal, type MealState } from "../meal";
import type { Settings } from "../settings";

export interface FoodDataState {
  data: FoodData | null;
  error: string | null;
}

/** The food data being opened, or open: one for the whole app. */
let opening: Promise<FoodData> | null = null;

function openFoodData(): Promise<FoodData> {
  if (opening === null) {
    opening = FoodData.open(fetchJson(`${import.meta.env.BASE_URL}data/`));
    opening.catch(() => {
      opening = null;   // let a later visit try again
    });
  }
  return opening;
}

/** The food data, once open (meta.json read); `error` says why it couldn't be. */
export function useFoodData(): FoodDataState {
  const [state, setState] = useState<FoodDataState>({ data: null, error: null });
  useEffect(() => {
    let live = true;
    openFoodData().then(
      (data) => live && setState({ data, error: null }),
      (error: unknown) => live && setState({ data: null, error: error instanceof Error ? error.message : String(error) }),
    );
    return () => {
      live = false;
    };
  }, []);
  return state;
}

/** The foods without barcodes, once the food data is open (read on first use, then kept). */
export function useGenericFoods(food: FoodDataState): { foods: GenericFood[] | null; error: string | null } {
  const [state, setState] = useState<{ foods: GenericFood[] | null; error: string | null }>({ foods: null, error: null });
  useEffect(() => {
    if (food.data === null) return;
    let live = true;
    food.data.generic().then(
      (foods) => live && setState({ foods, error: null }),
      (error: unknown) => live && setState({ foods: null, error: error instanceof Error ? error.message : String(error) }),
    );
    return () => {
      live = false;
    };
  }, [food.data]);
  return state;
}

let client: BalanceClient | null = null;

/** The Balance worker, started once; starting it early loads the solver before it's needed. */
export function balanceClient(): BalanceClient {
  client ??= new BalanceClient(new Worker(new URL("../balanceWorker.ts", import.meta.url), { type: "module" }));
  return client;
}

/** Why the last run found no amounts, and the meal (and settings) it was for, as balanceKey's text. */
export interface Failure {
  key: string;
  explanation: Explanation;
}

const TECHNICAL: Explanation = { headline: "Balance didn't work.", advice: "There was a technical error. Try again, or reload the page.", details: [] };

/** Balance's answer in a sentence, for screen readers. */
function balancedNews(balanced: BalancedMeal): string {
  if (balanced.strategy === null) return balancedNotes(balanced)[0];
  const changes = changeCount(balanced);
  return `Balanced at ${formatRatio(summarizeBalanced(balanced).ratio)}, with ${changes} ${changes === 1 ? "amount" : "amounts"} changed.`;
}

/**
 * Balance the meal on request. `onBalanced` gets the amounts found (or null, and `failure` says
 * why); `forget` drops a run still going and the last failure, as the meal is another one now.
 */
export function useBalance(meal: MealState, settings: Settings, onBalanced: (balanced: BalancedMeal | null) => void) {
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  /** The answer in a sentence, for a status message that stays on the page (which screen readers read out). */
  const [news, setNews] = useState("");
  const latest = useRef(0);
  useEffect(() => {
    balanceClient();
  }, []);
  const forget = useCallback(() => {
    latest.current += 1;
    setRunning(false);
    setFailure(null);
    setNews("");
  }, []);
  const start = () => {
    latest.current += 1;
    const run = latest.current;
    const finish = (balanced: BalancedMeal | null, explanation: Explanation | null) => {
      if (run !== latest.current) return;
      setRunning(false);
      setFailure(explanation === null ? null : { key: balanceKey(meal, settings), explanation });
      setNews(balanced !== null ? balancedNews(balanced) : explanation?.headline ?? "");
      onBalanced(balanced);
    };
    setRunning(true);
    setNews("Balancing…");
    balanceClient().balance(toMealInput(meal, settings)).then(
      (result) => {
        const balanced = balancedFrom(meal, settings, result);
        finish(balanced, balanced !== null ? null
          : explainProblem(result.problem ?? { code: "unknown" }, meal.goals.ratio, meal.goals.netCarbs));
      },
      (error: unknown) => {
        console.error(error);
        finish(null, TECHNICAL);
      },
    );
  };
  return { running, failure, news, start, forget };
}

/** Screens too narrow for both sides of the meal next to each other: phones, and small tablets held upright. */
const NARROW = "(max-width: 55.99rem)";

export const isNarrow = () => matchMedia(NARROW).matches;

/** Whether the screen is narrow, kept up to date as a phone is turned or a window resized. */
export function useNarrow(): boolean {
  return useSyncExternalStore((changed) => {
    const screen = matchMedia(NARROW);
    screen.addEventListener("change", changed);
    return () => screen.removeEventListener("change", changed);
  }, isNarrow);
}

/** Whether the focus is lost: the control that had it was removed, so it's on the page itself. */
export function focusLost(): boolean {
  return document.activeElement === null || document.activeElement === document.body;
}

/**
 * For what's shown in place of the control that had the focus (the product for a guess or a
 * search result picked, the undo message after removing an ingredient): focuses it when it
 * appears, if the focus was lost with that control, so that it isn't left on the page and the
 * next Tab doesn't start from the top. Give the element tabIndex={-1} unless it's a control. Only
 * for what appears after something the user did: when the page loads, the focus is on the page as well.
 */
export function useFocusIfLost<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (focusLost()) ref.current?.focus();
  }, []);
  return ref;
}
