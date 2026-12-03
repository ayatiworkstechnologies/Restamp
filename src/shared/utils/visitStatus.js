/**
 * Visit status presentation — the single source of labels and colors for
 * site visits, shared by buyer and owner screens (CONTRACT.md §C).
 *
 * Pure module (no React / react-native imports) so it is unit-tested from
 * scripts/visit-status.test.mjs and reused by StatusBadge.
 *
 * Server statuses (app/services/visits.py): PENDING (every new visit),
 * CONFIRMED, REJECTED (a PENDING visit turned down), CANCELLED, COMPLETED,
 * plus the legacy REQUESTED / PROPOSED / DECLINED rows that predate Phase 5.
 * Open = PENDING, REQUESTED, PROPOSED, CONFIRMED; the rest are terminal.
 * "Rescheduled" is a DISPLAY state only, for legacy open rows whose
 * `rescheduled_at` the server still reports (rescheduling no longer exists).
 * Action buttons never follow the status or this label: they follow the
 * server's per-viewer `actions` flags (shared/api/visits.js toUiVisit).
 */
import COLORS from "../constants/colors";

export const VISIT_STATUSES = [
  "PENDING",
  "REQUESTED",
  "PROPOSED",
  "CONFIRMED",
  "REJECTED",
  "DECLINED",
  "CANCELLED",
  "COMPLETED",
];
export const OPEN_VISIT_STATUSES = ["PENDING", "REQUESTED", "PROPOSED", "CONFIRMED"];
export const TERMINAL_VISIT_STATUSES = ["REJECTED", "DECLINED", "CANCELLED", "COMPLETED"];

/** True for an open visit (a new request on the same listing is blocked). */
export function isOpenVisitStatus(status) {
  return OPEN_VISIT_STATUSES.includes(String(status || "").toUpperCase());
}

// Color roles from the contract. COLORS has no purple token; the purple pair
// is the one StatusBadge already used for visit accents.
export const VISIT_TONES = {
  orange: { color: COLORS.warning, background: COLORS.warningBg },
  green: { color: COLORS.success, background: COLORS.successBg },
  red: { color: COLORS.danger, background: COLORS.errorBg },
  grey: { color: COLORS.muted, background: COLORS.pillGray },
  blue: { color: COLORS.info, background: COLORS.primaryLight },
  purple: { color: "#9333EA", background: "#FAF5FF" },
};

// Display key -> tone. Lower-case keys are what StatusBadge receives.
// PENDING / REJECTED use "visit_"-prefixed keys: StatusBadge also renders
// LISTING statuses, where "pending" means "PENDING VERIFICATION" and
// "rejected" a rejected listing — those must never take visit colors.
export const VISIT_TONE_BY_KEY = {
  rescheduled: "purple",
  visit_pending: "orange",
  requested: "orange",
  proposed: "orange",
  confirmed: "green",
  declined: "red",
  visit_rejected: "red",
  cancelled: "grey",
  completed: "blue",
};

// Server status -> display key (only the two that collide with listing keys differ).
const DISPLAY_KEY = { PENDING: "visit_pending", REJECTED: "visit_rejected" };

function normalizeStatus(visit) {
  const raw = visit ? visit.serverStatus ?? visit.status : null;
  const status = String(raw || "").toUpperCase();
  return VISIT_STATUSES.includes(status) ? status : null;
}

function rescheduledAtOf(visit) {
  if (!visit) return null;
  const value = visit.rescheduledAt ?? visit.rescheduled_at ?? null;
  return value ? value : null;
}

/** True when the visit is open and the server says its time was rescheduled. */
export function isVisitRescheduled(visit) {
  const status = normalizeStatus(visit);
  return Boolean(status && OPEN_VISIT_STATUSES.includes(status) && rescheduledAtOf(visit));
}

/**
 * Presentation for one visit, from the viewer's side.
 * @param {object} visit - a toUiVisit() row ({serverStatus, rescheduledAt}) or a raw VisitOut ({status, rescheduled_at})
 * @param {"buyer"|"owner"} viewer - "owner" covers Dealers acting on their own listings
 * @returns {{key: string, label: string, tone: string, color: string, background: string, serverStatus: string|null, isRescheduled: boolean}}
 */
export function getVisitDisplay(visit, viewer = "owner") {
  const serverStatus = normalizeStatus(visit);
  if (!serverStatus) {
    const tone = VISIT_TONES.grey;
    return { key: "unknown", label: "Status unavailable", tone: "grey", ...tone, serverStatus: null, isRescheduled: false };
  }
  const isRescheduled = isVisitRescheduled(visit);
  const key = isRescheduled ? "rescheduled" : DISPLAY_KEY[serverStatus] || serverStatus.toLowerCase();
  const labels = {
    rescheduled: "Rescheduled",
    visit_pending: viewer === "buyer" ? "Awaiting owner" : "Awaiting your decision",
    requested: viewer === "buyer" ? "Requested" : "Requested by buyer",
    proposed: viewer === "buyer" ? "Awaiting your reply" : "Proposed",
    confirmed: "Confirmed",
    declined: "Declined",
    visit_rejected: "Rejected",
    cancelled: "Cancelled",
    completed: "Completed",
  };
  const tone = VISIT_TONE_BY_KEY[key];
  return { key, label: labels[key], tone, ...VISIT_TONES[tone], serverStatus, isRescheduled };
}

/**
 * Who set the current time, from the viewer's side, or null when unknown.
 * PROPOSED always means the owner's time awaiting the buyer — either an
 * owner-started proposal or the owner's counter to a buyer request.
 * @param {object} visit - a toUiVisit() row ({serverStatus, initiator})
 * @param {"buyer"|"owner"} viewer
 */
export function getVisitOriginLabel(visit, viewer = "owner") {
  const status = normalizeStatus(visit);
  const initiator = String((visit && visit.initiator) || "").toUpperCase();
  if (!status || (initiator !== "BUYER" && initiator !== "OWNER")) return null;
  const buyer = viewer === "buyer";
  if (status === "PROPOSED") {
    if (initiator === "BUYER") return buyer ? "Owner proposed a new time" : "You proposed a new time";
    return buyer ? "Proposed by the owner" : "Proposed by you";
  }
  if (initiator === "BUYER") return buyer ? "Requested by you" : "Requested by the buyer";
  return buyer ? "Proposed by the owner" : "Proposed by you";
}

/**
 * The server's refusal of a visit write whose lead the owner has closed
 * (422 "Lead is closed"; backend services/visits.py). Closing a lead also
 * cancels its active visits, so the buyer's copy says both.
 */
export const VISIT_LEAD_CLOSED_DETAIL = "Lead is closed";

export function isVisitLeadClosedError(error) {
  return !!error && error.status === 422 && error.detail === VISIT_LEAD_CLOSED_DETAIL;
}

/** Buyer copy: changing an existing visit, or asking for a new one. */
export function buyerLeadClosedCopy(kind = "change") {
  return kind === "request"
    ? {
        title: "Enquiry Closed",
        message: "The owner closed your enquiry on this property. Send a new enquiry to arrange a visit.",
      }
    : {
        title: "Enquiry Closed",
        message: "The owner closed your enquiry on this property, so this visit was cancelled and can't be changed.",
      };
}
