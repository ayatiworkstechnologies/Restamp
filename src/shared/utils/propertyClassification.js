/**
 * Shared property posting classification helpers for Restamp Mobile App.
 * Classification ("OWNER" | "MEDIATOR") belongs to each property listing under
 * the existing OWNER account role.
 */

export const MEDIATOR_DISCLOSURE_TEXT =
  "Listed by a Mediator on behalf of the owner. Confirm any applicable brokerage terms directly.";

export const POSTED_AS_OPTIONS = [
  {
    value: "OWNER",
    title: "OWNER",
    badge: "POSTED BY OWNER",
    description: "I am the actual owner of this property.",
  },
  {
    value: "MEDIATOR",
    title: "MEDIATOR",
    badge: "POSTED BY MEDIATOR",
    description: "I am posting this property on behalf of the owner.",
  },
];

export function normalizePostedAs(value, fallback = "OWNER") {
  const upper = String(value ?? "").trim().toUpperCase();
  if (upper === "MEDIATOR") return "MEDIATOR";
  if (upper === "OWNER") return "OWNER";
  return fallback;
}

export function isMediatorListing(postedAs) {
  return String(postedAs ?? "").trim().toUpperCase() === "MEDIATOR";
}

export function formatPostedByBadge(postedAs) {
  return isMediatorListing(postedAs) ? "POSTED BY MEDIATOR" : "POSTED BY OWNER";
}

export function contactRoleLabel(postedAs) {
  return isMediatorListing(postedAs) ? "Mediator" : "Owner";
}

export function contactActionLabel(postedAs) {
  return isMediatorListing(postedAs) ? "Contact Mediator" : "Contact Owner";
}
