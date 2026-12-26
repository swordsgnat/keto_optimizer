/** Numbers, amounts, names and dates as the app shows them. */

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

/** How many times the amount it was: "×0.87", "×2", "×10.8". */
export function formatTimes(times: number): string {
  return `×${trimmed(times, times < 10 ? 2 : 1)}`;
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

const NBSP = "\u00a0";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A date as "29 Oct 2026": the day, the month's abbreviation, then the year, which can't be
 * misread the way 10/29/2026 can. Takes a date as stored ("2026-10-29") or a time
 * ("2026-12-04T08:00:00.000Z", shown on the device's calendar); anything else is shown as it
 * is. No-break spaces keep a date on one line.
 */
export function formatDate(value: string): string {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (date !== null) {
    const month = MONTHS[Number(date[2]) - 1];
    return month === undefined ? value : [Number(date[3]), month, date[1]].join(NBSP);
  }
  const time = /^\d{4}-\d{2}-\d{2}T/.test(value) ? new Date(value) : null;
  if (time === null || Number.isNaN(time.getTime())) return value;
  return [time.getDate(), MONTHS[time.getMonth()], time.getFullYear()].join(NBSP);
}

/** A day on the device's calendar, as dates are stored: "2026-12-04" (toISOString gives the day in UTC). */
export function localDate(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Title case for names printed in capitals ("SIGGI'S SKYR" is "Siggi's Skyr"); other names are kept. */
export function displayName(name: string): string {
  if (name !== name.toUpperCase() || !/[A-Z]/.test(name)) return name;
  return name.toLowerCase().replace(/(^|[\s\-/(&,.])([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase());
}
