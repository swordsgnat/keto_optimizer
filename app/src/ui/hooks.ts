/**
 * React hooks the screen shares: the food data, Balance in its worker, and keeping the keyboard
 * focus somewhere useful when what had it closes or goes away.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { BalanceClient } from "../balanceClient";
import { fetchJson, FoodData, type GenericFood } from "../foodData";
import type { BalanceResult } from "../ketoBalance";
import { toMealInput, type MealState } from "../meal";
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

/** One Balance run: for which meal (its input as JSON, and its ingredient ids), and how it went. */
export interface BalanceRun {
  key: string;
  ids: string[];
  goalRatio: number;
  /** Whether the meal counts net carbs, to name a carbs limit as Goals does. */
  netCarbs: boolean;
  running: boolean;
  result: BalanceResult | null;
  error: string | null;
}

/** Balance the meal on request; the run is shown only while the meal (and how it's rounded) is unchanged. */
export function useBalance(meal: MealState, settings: Settings): { run: BalanceRun | null; start: () => void } {
  const [run, setRun] = useState<BalanceRun | null>(null);
  const key = useMemo(() => JSON.stringify(toMealInput(meal, settings)), [meal, settings]);
  useEffect(() => {
    balanceClient();
  }, []);
  const start = useCallback(() => {
    const input = toMealInput(meal, settings);
    const runKey = JSON.stringify(input);
    setRun({ key: runKey, ids: meal.ingredients.map((item) => item.id), goalRatio: meal.goals.ratio, netCarbs: meal.goals.netCarbs,
             running: true,
             result: null, error: null });
    const finish = (changes: Partial<BalanceRun>) =>
      setRun((current) => (current !== null && current.key === runKey ? { ...current, ...changes, running: false } : current));
    balanceClient().balance(input).then(
      (result) => finish({ result }),
      (error: unknown) => finish({ error: error instanceof Error ? error.message : String(error) }),
    );
  }, [meal, settings]);
  return { run: run !== null && run.key === key ? run : null, start };
}

/** Whether the focus is lost: the control that had it was removed, so it's on the page itself. */
export function focusLost(): boolean {
  return document.activeElement === null || document.activeElement === document.body;
}

/**
 * For what's shown in place of the control that had the focus (the product for a guess or a
 * search result picked, the undo message after Remove): focuses it when it appears, if the focus
 * was lost with that control, so that it isn't left on the page and the next Tab doesn't start
 * from the top. Give the element tabIndex={-1} unless it's a control. Only for what appears
 * after something the user did: when the page loads, the focus is on the page as well.
 */
export function useFocusIfLost<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (focusLost()) ref.current?.focus();
  }, []);
  return ref;
}

/**
 * A panel shown by a button (Goals, Meals). Closing it puts the focus back on the button that
 * opened it, as its own Done button, which had the focus, goes with it.
 */
export function usePanel(): { open: boolean; show: () => void; close: () => void; toggle: () => void } {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const show = useCallback(() => {
    // (A tap doesn't focus a button on iPhones, so the focus may be on the page itself.)
    opener.current = document.activeElement instanceof HTMLElement && !focusLost() ? document.activeElement : null;
    setOpen(true);
  }, []);
  const close = useCallback(() => {
    setOpen(false);
    if (opener.current?.isConnected) opener.current.focus();
  }, []);
  return { open, show, close, toggle: () => (open ? setOpen(false) : show()) };
}
