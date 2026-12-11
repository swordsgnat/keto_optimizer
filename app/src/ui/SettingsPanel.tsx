/** The Settings sheet: the app's colors, and offline use (OfflineProducts.tsx). Both are for the device. */

import type { Settings, Theme } from "../settings";
import { Choice, Choices } from "./Choices";
import { Sheet } from "./dialogs";
import type { FoodDataState } from "./hooks";
import { OfflineProducts } from "./OfflineProducts";

const THEMES: [Theme, string][] = [
  ["dark", "Dark"],
  ["light", "Light"],
  ["device", "Same as this device"],
];

interface Props {
  settings: Settings;
  food: FoodDataState;
  onSettings: (settings: Partial<Settings>) => void;
  onClose: () => void;
}

export function SettingsPanel({ settings, food, onSettings, onClose }: Props) {
  return (
    <Sheet title="Settings" className="settings" onClose={onClose}>
      {() => (
        <>
          <Choices title="Colors" className="three">
            {THEMES.map(([theme, text]) => (
              <Choice key={theme} on={settings.theme === theme} onPick={() => onSettings({ theme })}>
                {text}
              </Choice>
            ))}
          </Choices>
          <OfflineProducts food={food} />
        </>
      )}
    </Sheet>
  );
}
