/**
 * Pure validation & formatting helpers for permanent account deletion in the
 * mobile application (shared with scripts/account-deletion.test.mjs).
 */

export const ACCOUNT_DELETION_CONFIRM_WORD = "DELETE";
export const ACCOUNT_DELETION_RESEND_SECONDS = 60;

export const ACCOUNT_DELETION_DELETED_ITEMS = [
  "Profile details (name, email address, mobile number, and linked Google sign-in — both email and mobile number are released immediately)",
  "Active sessions, refresh tokens, and push notification device tokens",
  "Property drafts, saved/viewed lists, and unpublished/active listings with photos & coordinates",
  "Active subscriptions and Dealer PIN/area access (immediately cancelled/revoked)",
];

export const ACCOUNT_DELETION_RETAINED_ITEMS = [
  "Historical enquiries and chat messages are anonymized to \"Deleted User\" so the other party keeps their thread without your personal details.",
  "Payment transactions, GST tax invoices, refunds, and subscription ledger records are retained only as required under applicable Indian tax, GST, and accounting laws (active entitlements are cancelled immediately).",
  "Non-PII security and deletion audit references (DEL-...) are retained only as needed for security, fraud prevention, and proof of completion without OTPs, tokens, emails, or phone numbers.",
];

export function sanitizeOtpCode(value) {
  return String(value || "")
    .replace(/\D/g, "")
    .slice(0, 6);
}

export function isValidDeletionOtp(value) {
  return /^\d{6}$/.test(String(value || "").trim());
}

export function isValidDeletionConfirmWord(value) {
  return String(value || "").trim().toUpperCase() === ACCOUNT_DELETION_CONFIRM_WORD;
}

export function isPermanentDeletionResult(result) {
  return Boolean(result && result.status === "COMPLETED" && result.request_ref);
}

export function formatAccountDeletionError(err, stage = "confirm") {
  if (!err) {
    return "Could not complete your request right now. Please try again.";
  }
  const kind = err.kind || "";
  const status = err.status || 0;
  const detail = typeof err.detail === "string" ? err.detail.trim() : "";

  if (kind === "offline" || status === 0) {
    return kind === "timeout"
      ? "The server took too long to respond. Please check your connection and try again."
      : "No internet connection. Please connect to the internet and try again.";
  }
  if (status === 429 || kind === "rate_limit") {
    return detail || "Too many requests. Please wait a minute before trying again.";
  }
  if (status === 422 || kind === "validation") {
    return detail || "Please check your details and type DELETE to confirm.";
  }
  if (status === 401) {
    if (stage === "confirm") {
      return detail || "Invalid or expired verification code. Please check the code or request a new one.";
    }
    return "Your session has expired. Please log in again and retry.";
  }
  if (status === 403 || kind === "denied") {
    return detail || "You are not permitted to delete this account here.";
  }
  if (status === 503) {
    return detail || "Email verification service is temporarily unavailable. Please try again later.";
  }
  return detail || "Could not process your deletion request right now. Your account has not been deleted.";
}
