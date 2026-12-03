/**
 * Pure contact-email logic (no React / React Native imports) so it can be
 * tested with plain Node (scripts/email-settings.test.mjs).
 *
 * The backend is authoritative for every rule (format, verification, rate
 * limits); the checks here only give fast, friendly feedback and mirror the
 * backend's normalisation (trim + lower-case, plain ASCII addresses).
 */

const LOCAL_RE = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** Same canonical form the backend stores. */
export function normalizeEmailInput(raw) {
  return String(raw == null ? "" : raw).trim().toLowerCase();
}

/** Client-side mirror of the backend's address rules (the server decides). */
export function isPlausibleEmail(raw) {
  const value = normalizeEmailInput(raw);
  if (!value || value.length > 254) return false;
  // eslint-disable-next-line no-control-regex
  if (!/^[\x21-\x7e]+$/.test(value)) return false; // ASCII, no spaces or control characters
  const parts = value.split("@");
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (local.length < 1 || local.length > 64 || !LOCAL_RE.test(local)) return false;
  const labels = domain.split(".");
  if (domain.length > 253 || labels.length < 2 || !labels.every((l) => LABEL_RE.test(l))) return false;
  const tld = labels[labels.length - 1];
  return tld.length >= 2 && !/^\d+$/.test(tld);
}

/** Six digits, exactly what the backend accepts. */
export function isCodeShape(raw) {
  return /^\d{6}$/.test(String(raw == null ? "" : raw).trim());
}

/** Backend EmailStatus -> UI shape (safe defaults for a partial response). */
export function toEmailStatus(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const prefs = r.preferences && typeof r.preferences === "object" ? r.preferences : {};
  const email = typeof r.email === "string" && r.email ? r.email : null;
  return {
    email,
    verified: !!email && r.verified === true,
    verifiedAt: typeof r.verified_at === "string" ? r.verified_at : null,
    deliveryAvailable: r.delivery_available === true,
    preferences: {
      enquiries: prefs.enquiries !== false,
      visits: prefs.visits !== false,
      listings: prefs.listings !== false,
    },
    // Development backends only; production never sends it.
    debugCode: typeof r.debug_code === "string" && isCodeShape(r.debug_code) ? r.debug_code : null,
  };
}

/** "Not added" | "Verified" | "Not verified" */
export function emailStatusLabel(status) {
  if (!status || !status.email) return "Not added";
  return status.verified ? "Verified" : "Not verified";
}

/** Optional notification email the user can switch off (account email cannot). */
export const EMAIL_PREFERENCE_ITEMS = [
  { key: "enquiries", label: "Enquiries & replies", hint: "New enquiries, replies and enquiry updates" },
  { key: "visits", label: "Site visits", hint: "Requests, proposals, confirmations and changes" },
  { key: "listings", label: "Listing updates", hint: "Verification results for your listings" },
];

export const MANDATORY_EMAIL_NOTE =
  "Verification codes and important account emails (such as suspension or reactivation) are always sent to your verified address.";

export const RESEND_COOLDOWN_SECONDS = 60;

/**
 * Plain-language message for a failed email action. `action`:
 * "load" | "save" | "resend" | "verify" | "prefs" | "remove".
 * Never echoes server text other than the fixed meanings below.
 */
export function emailErrorMessage(error, action) {
  const kind = error && error.kind;
  const status = error && error.status;
  if (kind === "offline" || kind === "timeout") {
    return "Couldn't reach the server. Check your connection and try again.";
  }
  if (kind === "login" || status === 401) return "Your session has expired. Please log in again.";
  if (kind === "denied" || status === 403) return "Your account can't change email settings right now.";
  if (status === 429) return "Too many requests. Please wait a minute and try again.";
  if (action === "verify" && (status === 422 || kind === "validation")) {
    return "That code is invalid or has expired. Check the latest email or request a new code.";
  }
  if (action === "save" && (status === 422 || kind === "validation")) return "Please enter a valid email address.";
  if (status === 409) {
    if (action === "resend" || action === "prefs") return "Add an email address first.";
    return "Please try again.";
  }
  if (action === "load") return "Couldn't load your email settings.";
  return "Something went wrong. Please try again.";
}

/**
 * What the screen should say after a save/resend response, honestly:
 * - verified: nothing to send;
 * - delivery available: a code was emailed;
 * - development code present: a local code is shown instead;
 * - otherwise: the address is saved but no email can be sent yet.
 */
export function codeSentMessage(status) {
  if (!status || !status.email || status.verified) return null;
  if (status.deliveryAvailable) return `We've sent a 6-digit code to ${status.email}.`;
  if (status.debugCode) return "Email delivery is off on this development server. Use the development code below.";
  return "Your address is saved, but email delivery isn't switched on yet, so no code could be sent.";
}

/** Profile-header line: the address (marked when unverified) or `fallback`. */
export function emailHeaderText(status, fallback = "") {
  if (!status || !status.email) return fallback;
  return status.verified ? status.email : `${status.email} · Not verified`;
}
