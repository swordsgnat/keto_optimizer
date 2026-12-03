/** Asks the Balance worker (balanceWorker.ts) to balance meals, one promise per request. */

import type { BalanceResult, MealInput } from "./ketoBalance";

export interface BalanceRequest {
  id: number;
  meal: MealInput;
}

export type BalanceResponse = { id: number; result: BalanceResult } | { id: number; error: string };

type Pending = { resolve: (result: BalanceResult) => void; reject: (error: Error) => void };

export class BalanceClient {
  private next = 1;
  private readonly pending = new Map<number, Pending>();

  /** `worker` runs balanceWorker.ts; the app creates it, since bundlers need to see `new Worker(new URL(...))`. */
  constructor(private readonly worker: Worker) {
    worker.addEventListener("message", (event: MessageEvent<BalanceResponse>) => {
      const response = event.data;
      const waiting = this.pending.get(response.id);
      if (waiting === undefined) return;
      this.pending.delete(response.id);
      if ("result" in response) waiting.resolve(response.result);
      else waiting.reject(new Error(response.error));
    });
    worker.addEventListener("error", (event) => {
      const error = new Error(event.message || "the solver couldn't start");
      for (const waiting of this.pending.values()) waiting.reject(error);
      this.pending.clear();
    });
  }

  balance(meal: MealInput): Promise<BalanceResult> {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const request: BalanceRequest = { id, meal };
      this.worker.postMessage(request);
    });
  }
}
