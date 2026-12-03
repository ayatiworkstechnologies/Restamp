/**
 * Buyer-side site-visit helpers (pure; tested from scripts/visit-actions.test.mjs).
 *
 * Buttons come ONLY from the server's per-viewer `actions` flags
 * (toUiVisit -> visit.actions): the app never derives them from the status.
 * For a buyer the server offers, for example, Cancel on PENDING / CONFIRMED,
 * Confirm + Decline + Cancel on a legacy owner-PROPOSED visit, and nothing on
 * a closed lead or a terminal visit. There is no rescheduling.
 */
import { NO_VISIT_ACTIONS, VISIT_ACTION_FLAGS } from "../../../shared/api/visits.js";

/** The buyer's buttons for one visit: exactly the server's flags. */
export function buyerVisitActions(visit) {
  const out = { ...NO_VISIT_ACTIONS };
  const actions = visit && visit.actions;
  if (!actions || typeof actions !== "object") return out;
  for (const key of Object.keys(VISIT_ACTION_FLAGS)) out[key] = actions[key] === true;
  return out;
}

/** Ordered button list for rendering: [{ action, label, tone }]. */
export function buyerVisitButtons(visit) {
  const flags = buyerVisitActions(visit);
  return [
    { action: "confirm", label: "Confirm Visit", tone: "primary" },
    { action: "complete", label: "Mark Completed", tone: "primary" },
    { action: "reject", label: "Reject", tone: "danger" },
    { action: "decline", label: "Decline", tone: "danger" },
    { action: "cancel", label: "Cancel Visit", tone: "danger" },
  ].filter((b) => flags[b.action]);
}

/** Confirmation dialog copy per action, before anything is sent. */
export function buyerVisitPrompt(action, visit) {
  switch (action) {
    case "confirm":
      return { title: "Confirm Site Visit", message: `Confirm the visit on ${visit?.date} at ${visit?.time}?`, button: "Confirm", destructive: false };
    case "decline":
      return { title: "Decline Site Visit", message: "Decline this proposed visit? The owner will be notified.", button: "Decline", destructive: true };
    case "reject":
      return { title: "Reject Site Visit", message: "Reject this visit? The owner will be notified.", button: "Reject", destructive: true };
    case "complete":
      return { title: "Complete Site Visit", message: "Mark this visit as completed?", button: "Complete", destructive: false };
    default:
      return { title: "Cancel Site Visit", message: "Cancel this site visit? The owner will be notified.", button: "Cancel Visit", destructive: true };
  }
}

/**
 * Success copy by the status that was actually sent (never a fixed
 * "Confirmed"/"Declined" pair: a cancel says Cancelled).
 */
export function buyerVisitSuccess(status) {
  switch (String(status || "").toUpperCase()) {
    case "CONFIRMED":
      return { title: "Visit Confirmed", message: "The site visit is confirmed." };
    case "DECLINED":
      return { title: "Visit Declined", message: "The proposed site visit has been declined." };
    case "REJECTED":
      return { title: "Visit Rejected", message: "The site visit has been rejected." };
    case "CANCELLED":
      return { title: "Visit Cancelled", message: "The site visit has been cancelled." };
    case "COMPLETED":
      return { title: "Visit Completed", message: "The site visit was marked as completed." };
    default:
      return { title: "Visit Updated", message: "The site visit was updated." };
  }
}

/** Failure title by action ("Couldn't cancel visit"). */
export function buyerVisitFailureTitle(action) {
  const verb = { confirm: "confirm", decline: "decline", reject: "reject", cancel: "cancel", complete: "complete" }[action] || "update";
  return `Couldn't ${verb} visit`;
}

/**
 * True when a failed write means the visit may have changed on the server
 * (refused transition, gone, conflict): the screen must reload it so the
 * status and buttons show the server's current truth.
 */
export function shouldReloadAfterVisitError(error) {
  const status = error && error.status;
  return status === 422 || status === 409 || status === 404 || status === 400;
}
