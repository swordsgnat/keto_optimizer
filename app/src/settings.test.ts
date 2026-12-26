/** Tests for settings.ts: settings kept for the device, and the defaults for anything else. */

import { expect, test } from "vitest";
import { DEFAULT_SETTINGS, loadSettings, METHODS, saveSettings, type Settings } from "./settings";

const storage = () => {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), items };
};

test("settings are kept on the device", () => {
  const store = storage();
  expect(loadSettings(store)).toEqual({ kitchenMeasures: false, method: "fewest", theme: "dark" });
  for (const method of METHODS) {
    const settings: Settings = { kitchenMeasures: true, method, theme: "device" };
    saveSettings(store, settings);
    expect(loadSettings(store)).toEqual(settings);
  }
});

test("anything else kept there gives the defaults", () => {
  const store = storage();
  for (const kept of ["not json", "null", "[]", "7", JSON.stringify({ kitchenMeasures: "yes" }), JSON.stringify({})]) {
    store.items.set("keto-balance/settings/v1", kept);
    expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);
  }
  // One that can't be read doesn't change the others (and older versions kept only kitchenMeasures).
  store.items.set("keto-balance/settings/v1", JSON.stringify({ kitchenMeasures: true, method: "favorites", theme: "blue" }));
  expect(loadSettings(store)).toEqual({ ...DEFAULT_SETTINGS, kitchenMeasures: true });
});

test("a full or blocked storage doesn't break the app", () => {
  const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } };
  expect(loadSettings(blocked)).toEqual(DEFAULT_SETTINGS);
  expect(() => saveSettings(blocked, DEFAULT_SETTINGS)).not.toThrow();
});
