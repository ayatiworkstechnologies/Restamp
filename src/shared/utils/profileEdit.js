/**
 * Shared Edit Profile helpers (pure JS — safe to import in plain Node tests
 * as well as Buyer, Owner, and Dealer React Native screens).
 */
import {
  OWNER_NAME_MAX_LENGTH,
  initialOwnerNameDraft,
  validateOwnerName,
} from "../../features/owner/utils/ownerProfile.js";

export {
  OWNER_NAME_MAX_LENGTH,
  initialOwnerNameDraft,
  validateOwnerName,
  OWNER_NAME_MAX_LENGTH as PROFILE_NAME_MAX_LENGTH,
  initialOwnerNameDraft as initialProfileNameDraft,
  validateOwnerName as validateProfileName,
};

/**
 * Format an API/validation error thrown while saving profile details without
 * exposing internal error stacks or falsely claiming success.
 */
export function formatProfileSaveError(error) {
  if (error && (error.status === 401 || error.kind === "login")) {
    return "Your session has expired. Please log in again.";
  }
  if (error && (error.status === 422 || error.kind === "validation")) {
    const detail = typeof error.detail === "string" ? error.detail.trim() : "";
    if (detail) return detail;
    return "Please enter a valid name.";
  }
  if (error && (error.kind === "offline" || error.kind === "timeout")) {
    return "Couldn't reach the server. Please check your connection and try again.";
  }
  return "Couldn't save your details. Please check your connection and try again.";
}

/**
 * Derive honest read-only email status for the Edit Profile modal.
 * Only `email_verified === true` (or `emailStatus.verified === true`) counts as verified.
 */
export function formatProfileEmailSummary(emailStatus, authUser) {
  const hasServerStatus = Boolean(emailStatus && typeof emailStatus === "object");
  const email =
    (hasServerStatus && emailStatus.email) ||
    (authUser && typeof authUser.email === "string" && authUser.email.trim()) ||
    "";
  const verified = hasServerStatus
    ? Boolean(email && emailStatus.verified === true)
    : Boolean(email && authUser && authUser.email_verified === true);
  if (!email) {
    return {
      email: "",
      verified: false,
      statusLabel: "Not added",
      displayText: "Not added",
      actionLabel: "Add Email",
    };
  }
  return {
    email,
    verified,
    statusLabel: verified ? "Verified" : "Not verified",
    displayText: verified ? email : `${email} · Not verified`,
    actionLabel: "Manage",
  };
}

/**
 * Validate and persist Full Name across Buyer, Owner, and Dealer via the
 * authoritative backend endpoint (PATCH /users/me wrapped by AuthContext.saveProfileName).
 */
export async function submitProfileNameEdit({ draft, saveProfileName }) {
  const result = validateOwnerName(draft);
  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  if (typeof saveProfileName !== "function") {
    return { ok: false, error: "Profile saving is unavailable right now." };
  }
  const updatedUser = await saveProfileName(result.firstName, result.lastName);
  return { ok: true, user: updatedUser, parsed: result };
}
