/**
 * Settings for the device rather than for one meal (how the cook measures), kept on their own
 * so that opening a saved meal doesn't change them.
 */

export interface Settings {
  /**
   * Balance rounds amounts to kitchen measures (spoons, cups, whole eggs or slices) instead of
   * whole grams or ml, for cooking without a scale.
   */
  kitchenMeasures: boolean;
}

export const DEFAULT_SETTINGS: Settings = { kitchenMeasures: false };

const STORAGE_KEY = "keto-balance/settings/v1";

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
    const kitchenMeasures = typeof stored === "object" && stored !== null ? (stored as Partial<Settings>).kitchenMeasures : undefined;
    return typeof kitchenMeasures === "boolean" ? { ...DEFAULT_SETTINGS, kitchenMeasures } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}
