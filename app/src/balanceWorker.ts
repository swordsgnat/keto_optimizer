/**
 * Balance in a Web Worker, so that solving never freezes the screen. Messages in are
 * BalanceRequest, messages out BalanceResponse (see balanceClient.ts).
 */

import wasmUrl from "highs/runtime?url";
import { balance, loadSolver } from "./ketoBalance";
import type { BalanceRequest, BalanceResponse } from "./balanceClient";

const ready = loadSolver({ locateFile: () => wasmUrl });

self.addEventListener("message", async (event: MessageEvent<BalanceRequest>) => {
  const { id, meal } = event.data;
  let response: BalanceResponse;
  try {
    await ready;
    response = { id, result: balance(meal) };
  } catch (error) {
    response = { id, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(response);
});
