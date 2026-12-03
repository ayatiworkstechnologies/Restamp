/**
 * RERA registration (Add / Edit Property) — pure rules, mirrored from the
 * backend (app/schemas.py normalize_rera_number). Framework-free so
 * scripts/rera-and-location.test.mjs can test it.
 *
 * Every State/UT RERA authority uses its own number format (and some have
 * changed format over time), so this is a STRUCTURAL check only:
 * 6-50 characters, letters/digits and / - . _ ( ) or space, starts and ends
 * with a letter/digit, contains a digit, no doubled separators. Passing it
 * means "plausibly formatted" — the app must never call a number verified.
 */

export const RERA_NUMBER_MAX_LENGTH = 50;
export const RERA_REQUIRED_ERROR = "Enter the RERA registration number.";
export const RERA_INVALID_ERROR =
  "Enter a valid RERA registration number (6-50 letters, digits and / - . _ ( ) only).";

const RERA_RE = /^[A-Z0-9](?:[A-Z0-9]|[/\-._() ](?![/\-._ ])){4,48}[A-Z0-9)]$/;

/** Trimmed, upper-cased, inner whitespace collapsed ("" when empty). */
export function normalizeReraNumber(value) {
  if (value === null || value === undefined) return "";
  return String(value).split(/\s+/).filter(Boolean).join(" ").toUpperCase();
}

export function isValidReraNumber(value) {
  const s = normalizeReraNumber(value);
  return s.length > 0 && s.length <= RERA_NUMBER_MAX_LENGTH && RERA_RE.test(s) && /\d/.test(s);
}

/**
 * Validation message for the form, or null when OK.
 * hasRera: "Yes" | "No" | "" (unanswered; the section is optional).
 */
export function reraError(hasRera, number) {
  if (hasRera !== "Yes") return null;
  const s = normalizeReraNumber(number);
  if (!s) return RERA_REQUIRED_ERROR;
  return isValidReraNumber(s) ? null : RERA_INVALID_ERROR;
}

/** Switching the answer: No (or unanswered) always clears the number. */
export function applyReraChoice(choice, currentNumber) {
  if (choice === "Yes") return { hasRera: "Yes", reraNumber: currentNumber || "" };
  if (choice === "No") return { hasRera: "No", reraNumber: "" };
  return { hasRera: "", reraNumber: "" };
}

/** API fields for create / PATCH (both keys always sent together). */
export function reraPayload(hasRera, number) {
  if (hasRera === "Yes") return { has_rera: true, rera_number: normalizeReraNumber(number) };
  if (hasRera === "No") return { has_rera: false, rera_number: null };
  return { has_rera: null, rera_number: null };
}

/** Backend OwnerListingOut -> form state. */
export function reraFromListing(detail) {
  if (detail && detail.has_rera === true) {
    return { hasRera: "Yes", reraNumber: detail.rera_number || "" };
  }
  if (detail && detail.has_rera === false) return { hasRera: "No", reraNumber: "" };
  return { hasRera: "", reraNumber: "" };
}

/** Display line for detail views; null when not answered. Never "verified". */
export function reraDisplay(detail) {
  if (!detail) return null;
  if (detail.has_rera === true && detail.rera_number) return detail.rera_number;
  if (detail.has_rera === false) return "Not registered";
  return null;
}
