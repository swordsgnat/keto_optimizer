/** The app's icons, drawn as lines in the text's color. They're decoration: what they're on says the same in words. */

/** Each icon's lines, in a 24 by 24 box, with how thick to draw them. */
const ICONS = {
  arrow: ["M4 12h15M13 6l6 6-6 6", 2.6],
  close: ["M6 6l12 12M18 6L6 18", 2.2],
  more: ["M5 12h.01M12 12h.01M19 12h.01", 3.2],
  plus: ["M12 5v14M5 12h14", 2.4],
  unfold: ["M6 9l6 6 6-6", 2.2],
  trash: ["M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2", 1.9],
  folder: ["M4 6a1 1 0 0 1 1-1h4.5l2 2.5H19a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z", 1.9],
  limits: ["M4 6v12M20 6v12M8 12h8", 2.4],
  // what Balance may do with an ingredient (meal.ts's options)
  free: ["M12 4v16M8 8l4-4 4 4M8 16l4 4 4-4", 2.2],
  fixed: ["M8 11V8a4 4 0 0 1 8 0v3M7 11h10a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z", 2.2],
  up: ["M12 20V5M6 11l6-6 6 6", 2.4],
  down: ["M12 4v15M6 13l6 6 6-6", 2.4],
  most: ["M5 4h14M12 20V9M7 14l5-5 5 5", 2.4],
  least: ["M5 20h14M12 4v11M7 10l5 5 5-5", 2.4],
} satisfies Record<string, [lines: string, thickness: number]>;

export function Icon({ name, size = 20 }: { name: keyof typeof ICONS; size?: number }) {
  const [lines, thickness] = ICONS[name];
  return (
    <svg className="icon" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth={thickness} strokeLinecap="round" strokeLinejoin="round">
      <path d={lines} />
    </svg>
  );
}
