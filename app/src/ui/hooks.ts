/** The app's connections to the food data and the Balance worker. */

import { useCallback, useEffect, useMemo, useState } from "react";
import { BalanceClient } from "../balanceClient";
import { fetchJson, FoodData, type GenericFood } from "../foodData";
import type { BalanceResult } from "../ketoBalance";
import { toMealInput, type MealState } from "../meal";
import type { Settings } from "../settings";

export interface FoodDataState {
  data: FoodData | null;
  error: string | null;
}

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
    setRun({ key: runKey, ids: meal.ingredients.map((item) => item.id), goalRatio: meal.goals.ratio, running: true,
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
