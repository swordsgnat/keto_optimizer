/**
 * Settings for the device rather than for one meal (how the cook measures, how Balance changes
 * a meal, the colors), kept on their own so that opening a saved meal doesn't change them.
 */

/** How Balance changes a meal: as few ingredients as it can, all of them a little, or all in proportion, as a recipe. */
export const METHODS = ["fewest", "spread", "proportional"] as const;
export type Method = (typeof METHODS)[number];

/** The app's colors: dark, light, or as the device is set. */
export const THEMES = ["dark", "light", "device"] as const;
export type Theme = (typeof THEMES)[number];

export interface Settings {
  /**
   * Balance rounds amounts to kitchen measures (spoons, cups, whole eggs or slices) instead of
   * whole grams or ml, for cooking without a scale.
   */
  kitchenMeasures: boolean;
  method: Method;
  theme: Theme;
}

export const DEFAULT_SETTINGS: Settings = { kitchenMeasures: false, method: "fewest", theme: "dark" };

export const STORAGE_KEY = "keto-balance/settings/v1";

type Store = Pick<Storage, "getItem" | "setItem">;

export function saveSettings(storage: Store, settings: Settings): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // storage full or turned off: the settings just aren't kept
  }
}

/** The settings kept on the device; the default for any that are missing or can't be read. */
export function loadSettings(storage: Store): Settings {
  try {
    const stored: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
    if (typeof stored !== "object" || stored === null) return DEFAULT_SETTINGS;
    const { kitchenMeasures, method, theme } = stored as Partial<Settings>;
    return {
      kitchenMeasures: typeof kitchenMeasures === "boolean" ? kitchenMeasures : DEFAULT_SETTINGS.kitchenMeasures,
      method: METHODS.find((known) => known === method) ?? DEFAULT_SETTINGS.method,
      theme: THEMES.find((known) => known === theme) ?? DEFAULT_SETTINGS.theme,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}
