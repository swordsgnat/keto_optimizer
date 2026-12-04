/**
 * Barcodes: the 14-digit keys the food data is looked up under, the likely full barcode when
 * someone types one with digits left out, the code Open Food Facts knows a product by, and
 * where a barcode was issued. barcodeKeys must give the same keys as the data build
 * (food_data.barcode_keys): test_vectors/barcodes.json has the cases both are tested on.
 */

import type { LabelCarbs } from "./nutrition";

const DIGITS = /^[0-9]+$/;

function onlyDigits(raw: unknown): string {
  return [...String(raw ?? "")].filter((ch) => ch >= "0" && ch <= "9").join("");
}

/** GS1 check digit for the digits of a barcode without its last (check) digit. */
export function gtinCheckDigit(body: string): string {
  let total = 0;
  [...body].reverse().forEach((d, i) => {
    total += Number(d) * (i % 2 === 0 ? 3 : 1);
  });
  return String((10 - (total % 10)) % 10);
}

/** Whether a code of 8 digits or more ends in the right check digit. */
export function isValidGtin(code: string): boolean {
  return code.length >= 8 && DIGITS.test(code) && gtinCheckDigit(code.slice(0, -1)) === code.slice(-1);
}

/** Expand an 8-digit UPC-E code to its 12-digit UPC-A form; null if it isn't valid UPC-E. */
export function expandUpcE(code: string): string | null {
  if (code.length !== 8 || !DIGITS.test(code) || !"01".includes(code[0])) return null;
  const [system, d, check] = [code[0], code.slice(1, 7), code[7]];
  const last = d[5];
  let body: string;
  if ("012".includes(last)) body = d.slice(0, 2) + last + "0000" + d.slice(2, 5);
  else if (last === "3") body = d.slice(0, 3) + "00000" + d.slice(3, 5);
  else if (last === "4") body = d.slice(0, 4) + "00000" + d[4];
  else body = d.slice(0, 5) + "0000" + last;
  const upca = system + body + check;
  return isValidGtin(upca) ? upca : null;
}

/**
 * The 14-digit GTIN keys a barcode should be looked up under ([] if it isn't valid).
 *
 * UPC-A, EAN-13 and GTIN-14 codes (including ones whose leading zeros were dropped) are
 * left-padded with zeros. An 8-digit code may be EAN-8 or UPC-E, so it maps to every
 * reading whose check digit is valid; try them in order. All zeros, a placeholder in some
 * USDA records, isn't valid either.
 */
export function barcodeKeys(raw: unknown): string[] {
  let digits = onlyDigits(raw);
  if (digits.length > 14) {
    const excess = digits.length - 14;
    if (/[^0]/.test(digits.slice(0, excess))) return [];
    digits = digits.slice(excess);
  }
  if (digits.length < 8 || !/[^0]/.test(digits)) return [];
  const keys: string[] = [];
  const padded = digits.padStart(14, "0");
  if (isValidGtin(padded)) keys.push(padded);
  if (digits.length === 8) {
    const upca = expandUpcE(digits);
    if (upca && !keys.includes(upca.padStart(14, "0"))) keys.push(upca.padStart(14, "0"));
  }
  return keys;
}

/**
 * Full barcodes someone may have meant when typing only the large printed digits, most
 * likely first. A UPC-A barcode prints its first and last digits small, outside the bars,
 * so people often type just the 10 large digits, or leave off the last one.
 */
export function typedCandidates(raw: unknown): string[] {
  const digits = onlyDigits(raw);
  const firsts = [..."0123456789"];
  if (digits.length === 10) {
    return firsts.map((first) => first + digits + gtinCheckDigit(first + digits));
  }
  if (digits.length === 11) {
    return [digits + gtinCheckDigit(digits), ...firsts.map((first) => first + digits).filter(isValidGtin)];
  }
  return [];
}

/** Which small digits typedCandidates added to `raw` to make `code`, for telling the user. */
export function digitsAdded(raw: unknown, code: string): string {
  const digits = onlyDigits(raw);
  if (digits.length === 10) return "the small first and last digits";
  return code.startsWith(digits) ? "the small last digit" : "the small first digit";
}

/** How Open Food Facts writes a 14-digit key: 13 digits, or 8 for an EAN-8. */
export function offCode(key: string): string {
  if (key[0] !== "0") return key;
  return key.startsWith("000000") ? key.slice(6) : key.slice(1);
}

/**
 * Whether a barcode (a 14-digit key) was issued in the US or Canada: GS1 prefixes 000–139 and
 * 754–755, which take in every UPC-A code. An 8-digit code counts by its own first digits, as
 * UPC-E codes start with 0 or 1 and EAN-8 codes from elsewhere don't.
 */
export function northAmerican(key: string): boolean {
  const code = offCode(key);   // 13 digits, 8 for an EAN-8 or UPC-E, 14 for a case code
  const prefix = Number((code.length === 14 ? code.slice(1) : code).slice(0, 3));
  return prefix <= 139 || prefix === 754 || prefix === 755;
}

/**
 * How the label of a product with this barcode most likely counts carbohydrate: as total
 * carbohydrate in the US and Canada, with fiber apart elsewhere (see nutrition.LabelCarbs).
 * A product sold far from where its barcode was issued can have the other kind of label.
 */
export function labelCarbsOf(key: string): LabelCarbs {
  return northAmerican(key) ? "total" : "available";
}

/**
 * A scanned code as printed on the package. Barcode readers can return a UPC-A as 13 digits
 * with a leading 0, which people take for a misread; the package prints the 12.
 */
export function asPrinted(code: string): string {
  return /^0\d{12}$/.test(code) ? code.slice(1) : code;
}
