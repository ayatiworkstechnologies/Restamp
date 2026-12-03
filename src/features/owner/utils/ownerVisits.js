import { NO_VISIT_ACTIONS, proposeOwnerVisit, toVisitPayload } from "../../../shared/api/visits.js";

// M9 contact privacy refusal: 422 {"detail": {"code": "CONTACT_DETAILS_NOT_ALLOWED", ...}};
// client.js puts the structured detail on error.data. Kept inline (no import) so
// this module stays loadable on its own; must equal utils/contactPrivacy.js.
const CONTACT_DETAILS_MESSAGE = "Phone numbers can be shared after the buyer unlocks your contact.";
const isContactDetailsRefusal = (error) =>
  !!error && error.status === 422 && !!error.data && error.data.code === "CONTACT_DETAILS_NOT_ALLOWED";

// Server details for writes on a closed lead (backend enquiries.py /
// visits.py): the lead itself, and any visit that belongs to it.
export const LEAD_CLOSED_DETAIL = "Lead is closed";
export const LEAD_ALREADY_CLOSED_DETAIL = "Lead is already closed";

/**
 * A closed lead (any outcome: Rented, Sold, Leased, Not Converted) is
 * read-only: no close, no visit proposal, no visit change. The backend
 * enforces this; screens use it to hide the controls.
 */
export function isLeadClosed(lead) {
  return String((lead && lead.status) || "").toLowerCase() === "closed";
}

/** True for the server's refusal of a write on a closed lead or its visit. */
export function isClosedLeadError(error) {
  const detail = error && typeof error.detail === "string" ? error.detail : "";
  return error?.status === 422 && (detail === LEAD_CLOSED_DETAIL || detail === LEAD_ALREADY_CLOSED_DETAIL);
}

/**
 * The owner-side buttons for one visit: EXACTLY the server's per-viewer
 * `actions` flags (toUiVisit -> visit.actions), never derived from the status
 * or the app mode — so Owners and Dealers see what the backend allows them.
 * A missing visit or flag means no button. `leadClosed` (the screen knows the
 * lead is closed) can only hide buttons, never add one.
 *
 * Each action sends one status: confirm -> CONFIRMED, reject -> REJECTED
 * (PENDING), decline -> DECLINED (legacy REQUESTED), cancel -> CANCELLED,
 * complete -> COMPLETED (see VISIT_ACTION_STATUS).
 */
export function ownerVisitActions(visit, { leadClosed = false } = {}) {
  const flags = visit && visit.actions ? normalizeFlags(visit.actions) : { ...NO_VISIT_ACTIONS };
  if (leadClosed) return { ...NO_VISIT_ACTIONS };
  return flags;
}

// toUiVisit already normalised the flags; re-check so a hand-built object
// with a truthy non-boolean never shows a button.
function normalizeFlags(actions) {
  const out = { ...NO_VISIT_ACTIONS };
  for (const key of Object.keys(NO_VISIT_ACTIONS)) out[key] = actions[key] === true;
  return out;
}

/** Success copy for an owner/Dealer status change, by the status sent. */
export function ownerVisitSuccess(status) {
  switch (String(status || "").toUpperCase()) {
    case "CONFIRMED":
      return { title: "Visit Confirmed", message: "The buyer has been notified." };
    case "REJECTED":
      return { title: "Visit Rejected", message: "The buyer has been notified." };
    case "DECLINED":
      return { title: "Visit Declined", message: "The buyer has been notified." };
    case "CANCELLED":
      return { title: "Visit Cancelled", message: "The buyer has been notified." };
    case "COMPLETED":
      return { title: "Visit Completed", message: "The visit was marked as completed." };
    default:
      return { title: "Visit Updated", message: "The visit was updated." };
  }
}

// ---- OwnerVisits list helpers (pure; tested from scripts) -----------------

/** Page size for /owner/visits (the backend's maximum is 100). */
export const OWNER_VISITS_PAGE_SIZE = 50;

/** Filter tabs: PENDING and legacy REQUESTED/PROPOSED await a decision. */
export function matchesOwnerVisitFilter(visit, filter) {
  const status = String(visit?.serverStatus || "").toUpperCase();
  if (filter === "awaiting") return status === "PENDING" || status === "REQUESTED" || status === "PROPOSED";
  if (filter === "upcoming") return status === "CONFIRMED";
  if (filter === "completed") return status === "COMPLETED";
  if (filter === "closed") return status === "REJECTED" || status === "DECLINED" || status === "CANCELLED";
  return true;
}

/**
 * Append a newly fetched page to the loaded rows: a row already present (the
 * list shifted between page fetches) is replaced in place, never duplicated.
 */
export function mergeVisitPages(existing, incoming) {
  const out = Array.isArray(existing) ? existing.slice() : [];
  const index = new Map(out.map((v, i) => [v.id, i]));
  for (const visit of Array.isArray(incoming) ? incoming : []) {
    if (!visit || visit.id == null) continue;
    if (index.has(visit.id)) out[index.get(visit.id)] = visit;
    else {
      index.set(visit.id, out.length);
      out.push(visit);
    }
  }
  return out;
}

/** Replace one row with its fresh server copy; `null` removes it (404). */
export function replaceVisit(list, visitId, fresh) {
  const rows = Array.isArray(list) ? list : [];
  if (!fresh) return rows.filter((v) => v.id !== visitId);
  return rows.some((v) => v.id === visitId) ? rows.map((v) => (v.id === visitId ? fresh : v)) : [fresh, ...rows];
}

/** True while the server reports more rows than are loaded. */
export function hasMoreOwnerVisits(loadedCount, total) {
  const t = Number(total);
  return Number.isFinite(t) && loadedCount < t;
}

/** A notification's visit id -> a positive integer, or null. */
export function highlightVisitId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** The highlighted visit first (when present), the rest in server order. */
export function pinHighlightedVisit(list, visitId) {
  const rows = Array.isArray(list) ? list : [];
  const hit = visitId == null ? null : rows.find((v) => v.id === visitId);
  return hit ? [hit, ...rows.filter((v) => v !== hit)] : rows;
}

/**
 * Why a NEW visit cannot be proposed on this lead's listing, or null when
 * it can. Visits need a live listing (backend: VERIFIED + AVAILABLE, not
 * removed); leads outlive their listing, so the owner's Buyer Leads can show
 * leads on closed, removed or under-review listings. `property` is the
 * owner's own listing row (toOwnerProperty) or the "no longer available"
 * group entry; when it is unknown (not loaded yet) nothing is blocked and
 * the server stays the authority.
 */
export function leadVisitBlockedReason(property, lead) {
  if (isLeadClosed(lead)) {
    return "This lead is closed, so visits can't be scheduled on it.";
  }
  if ((property && property.unavailable) || (lead && lead.propertyUnavailable)) {
    return "This listing was removed, so visits can't be scheduled on it.";
  }
  if (!property) return null;
  const verification = String(property.verification_status || "").toUpperCase();
  const listingStatus = String(property.listing_status || "").toUpperCase();
  if (!verification && !listingStatus) return null;
  if (verification === "VERIFIED" && listingStatus === "AVAILABLE") return null;
  if (verification === "REJECTED") {
    return "This listing wasn't approved, so visits can't be scheduled on it.";
  }
  if (verification && verification !== "VERIFIED") {
    return "This listing isn't live yet (under review), so visits can't be scheduled on it.";
  }
  return "This listing isn't live (closed or completed), so visits can't be scheduled on it.";
}

export function ownerVisitErrorMessage(error, action = "update") {
  // M9: contact details in the note before the buyer unlocked this listing.
  if (isContactDetailsRefusal(error)) {
    return { title: `Couldn't ${action} visit`, message: CONTACT_DETAILS_MESSAGE };
  }
  if (error?.status === 404) {
    return {
      title: `Couldn't ${action} visit`,
      message: "The visit or listing could not be found.",
    };
  }
  if (error?.status === 403 || error?.kind === "denied") {
    return {
      title: "Owner Mode Required",
      message: "Switch back to Owner mode and try again.",
    };
  }
  if (error?.status === 401 || error?.kind === "login") {
    return {
      title: "Session Expired",
      message: "Please log in again to manage visits.",
    };
  }
  if (isClosedLeadError(error)) {
    return {
      title: `Couldn't ${action} visit`,
      message: "This lead has been closed, so its site visit can no longer be changed.",
    };
  }
  if (error?.status === 422) {
    // Business-rule 422s carry short static text and the UI shows it
    // as-is, never paraphrased into a guess. For a proposal that is all.
    if (action === "propose") {
      return {
        title: `Couldn't ${action} visit`,
        message: error?.detail || "This visit may have changed. Refresh and try again.",
      };
    }
    // A refused status change (the visit changed elsewhere: already
    // confirmed, cancelled by the buyer...). Screens reload the visit so the
    // buttons follow the server's fresh `actions`, and say so.
    return {
      title: `Couldn't ${action} visit`,
      message: error?.detail && error.detail !== "Invalid request"
        ? `${error.detail}. The visit has been refreshed.`
        : "This visit has changed. It has been refreshed with its latest status.",
    };
  }
  return {
    title: `Couldn't ${action} visit`,
    message: "Please check your connection and try again.",
  };
}

export function buildOwnerVisitPayload(lead, visitData) {
  const listingId = Number(lead?.property_listing_id);
  const buyerUserId = Number(lead?.buyer_user_id);
  if (!Number.isFinite(listingId) || listingId <= 0 || !Number.isFinite(buyerUserId) || buyerUserId <= 0) {
    const error = new Error("This lead is missing the buyer or property reference.");
    error.kind = "invalid_lead";
    throw error;
  }
  let scheduledAtISO;
  try {
    scheduledAtISO = toVisitPayload({
      date: visitData?.date || visitData?.fullDate,
      time: visitData?.time,
      note: visitData?.note,
    }).scheduled_at;
  } catch (error) {
    error.kind = "invalid_time";
    throw error;
  }
  return {
    listingId,
    buyerUserId,
    scheduledAtISO,
    note: visitData?.note,
  };
}

export async function proposeVisitForLead(lead, visitData) {
  return proposeOwnerVisit(buildOwnerVisitPayload(lead, visitData));
}
