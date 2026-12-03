/** Numbers as the app shows them. */

/** At most `digits` decimals, without trailing zeros: 2.00 is "2", 1.50 is "1.5". */
export function trimmed(value: number, digits: number): string {
  return String(Number(value.toFixed(digits)) + 0);   // + 0 turns -0 into 0
}

/** A ketogenic ratio as "2:1" or "1.96:1"; a dash when there's no ratio. */
export function formatRatio(ratio: number | null): string {
  if (ratio === null || Number.isNaN(ratio)) return "–";
  if (ratio === Infinity) return "pure fat";
  return `${trimmed(ratio, 2)}:1`;
}

/** An ingredient amount (whole steps on a kitchen scale, or a tenth when rounding failed). */
export function formatAmount(amount: number): string {
  return trimmed(amount, 1);
}

/** Grams of a nutrient, rounded like a label: one decimal under 10 g, whole grams above. */
export function formatGrams(grams: number): string {
  return trimmed(grams, Math.abs(grams) < 10 ? 1 : 0);
}

export function formatKcal(kcal: number): string {
  return trimmed(kcal, 0);
}

/** A change in amount, with its sign: "+12", "−30" (a true minus sign). */
export function formatChange(change: number): string {
  const text = formatAmount(Math.abs(change));
  if (text === "0") return "0";
  return (change > 0 ? "+" : "−") + text;
}

/**
 * Parse a number as typed: "12", "12.5", "12,5" (decimal comma), ".5". Returns null for
 * anything else, including negatives and blanks.
 */
export function parseAmount(text: string): number | null {
  const cleaned = text.trim().replace(",", ".");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** Title case for names printed in capitals ("SIGGI'S SKYR" is "Siggi's Skyr"); other names are kept. */
export function displayName(name: string): string {
  if (name !== name.toUpperCase() || !/[A-Z]/.test(name)) return name;
  return name.toLowerCase().replace(/(^|[\s\-/(&,.])([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase());
}
