/**
 * Property visit scheduling API (real backend; replaces the local mock store).
 *
 * Backend contract (see backend app/routers/buyer.py, owner.py + services/visits.py):
 * - POST /buyer/visits {property_listing_id, scheduled_at (ISO datetime), note?}
 *   -> 201 VisitOut (PENDING, initiator BUYER). Listing must be
 *   VERIFIED+AVAILABLE, scheduled_at must be in the future.
 * - GET /buyer/visits?status?&page?&page_size? -> VisitsResponse (own visits).
 * - GET /buyer/visits/{id} -> VisitOut (own only, else 404).
 * - PATCH /buyer/visits/{id} {status} and PATCH /owner/visits/{id} {status}:
 *   status is CONFIRMED / REJECTED / DECLINED / CANCELLED / COMPLETED. There
 *   is NO rescheduling and no note editing (every time/note edit is a 422).
 * - POST /owner/visits {property_listing_id, buyer_user_id, scheduled_at, note?}
 *   -> 201 VisitOut (PENDING, initiator OWNER). Buyer must hold an enquiry or
 *   contact relationship on the listing.
 * - GET /owner/visits?property_listing_id?&status?&page?&page_size? (page_size
 *   1..100) -> { items, page, page_size, total }; GET /owner/visits/{id}.
 *
 * Permissions: every VisitOut carries `actions` {can_confirm, can_reject,
 * can_decline, can_cancel, can_complete}, computed by the server for THIS
 * viewer (status, buyer vs owner side, closed lead). They are the ONLY source
 * of which buttons a screen shows (toUiVisit -> `actions`); the app never
 * derives permissions from the status or the app mode. A missing or
 * non-boolean flag means "not allowed". Each action sends exactly one status
 * (VISIT_ACTION_STATUS), so REJECTED is only ever sent where the server
 * offered can_reject (PENDING) and DECLINED where it offered can_decline
 * (legacy REQUESTED/PROPOSED).
 * All calls require the matching role (401 anonymous / 403 wrong role);
 * invisible listings and foreign visits are 404; invalid moves are 422.
 *
 * VisitOut (CONTRACT.md §C/§E) carries no phone numbers. Names are the
 * buyer's chosen name (buyer_display_name) and the owner's public name
 * (owner_display_name) — null when there is none; never phone-based.
 * rescheduled_at (explicit UTC) drives the "Rescheduled" display state; the
 * visit `note` is visible to BOTH parties ("Notes for Visit"). Labels and
 * colors live in src/utils/visitStatus.js.
 */
import { apiGetAuth, apiPatchAuth, apiPost } from "./client.js";
import { PARTNER_LABEL } from "../constants/features.js";
import { withBuyerMode } from "../../features/buyer/api/buyerMode.js";

/** UI action -> the backend flag that allows it. */
export const VISIT_ACTION_FLAGS = {
  confirm: "can_confirm",
  reject: "can_reject",
  decline: "can_decline",
  cancel: "can_cancel",
  complete: "can_complete",
};

/** UI action -> the one PATCH status it sends. */
export const VISIT_ACTION_STATUS = {
  confirm: "CONFIRMED",
  reject: "REJECTED",
  decline: "DECLINED",
  cancel: "CANCELLED",
  complete: "COMPLETED",
};

export const NO_VISIT_ACTIONS = Object.freeze({ confirm: false, reject: false, decline: false, cancel: false, complete: false });

/**
 * The server's per-viewer `actions` object -> { confirm, reject, decline,
 * cancel, complete } booleans. Fail-safe: a flag is true ONLY when the server
 * sent exactly `true`; a missing object, a missing flag, a string "true" or
 * any other value is false (the button is hidden).
 */
export function normalizeVisitActions(raw) {
  const out = { ...NO_VISIT_ACTIONS };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [action, flag] of Object.entries(VISIT_ACTION_FLAGS)) {
    out[action] = raw[flag] === true;
  }
  return out;
}

/** True when the server offered at least one action to this viewer. */
export function hasAnyVisitAction(actions) {
  return !!actions && Object.keys(VISIT_ACTION_FLAGS).some((a) => actions[a] === true);
}

const MONTHS = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/**
 * Map the ScheduleVisitModal payload ({date: "30 Oct 2026", time: "04:30 PM"})
 * to a backend ISO datetime. Visit times are UTC everywhere: the picked
 * date/time is the user's local wall clock, and it is sent as an explicit
 * UTC instant (toISOString, "...Z"). The backend stores that instant as
 * naive UTC and returns it without a suffix; toUiVisit reads it back as UTC
 * (see parseApiDateTime) and displays it in the user's local time.
 * Throws a readable Error when the date or time cannot be understood —
 * callers surface validation errors instead of POSTing and must never claim
 * the visit was scheduled.
 */
export function toVisitPayload({ date, time, note } = {}) {
  const m = String(date || "").trim().match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/);
  if (!m) throw new Error("Please choose a valid visit date.");
  const month = MONTHS[m[2].slice(0, 3).toLowerCase()];
  if (month === undefined) throw new Error("Please choose a valid visit date.");
  const t = String(time || "10:00 am").trim().match(/^(\d{1,2}):(\d{2})\s*([AaPp])\.?\s*[Mm]\.?$/);
  if (!t) throw new Error("Please choose a valid visit time (e.g. 04:30 PM).");
  let hour = parseInt(t[1], 10) % 12;
  if (/^[Pp]/.test(t[3])) hour += 12;
  const local = new Date(Number(m[3]), month, Number(m[1]), hour, parseInt(t[2], 10), 0, 0);
  if (Number.isNaN(local.getTime())) throw new Error("Please choose a valid visit date.");
  if (local.getTime() <= Date.now()) throw new Error("Visits must be scheduled in the future.");
  // Explicit UTC instant: the backend validates "in the future" against UTC
  // now, which a zone-less local wall-clock string would skew by the
  // device's UTC offset.
  const body = { scheduled_at: local.toISOString() };
  if (note !== undefined && note !== null && String(note).trim() !== "") {
    body.note = String(note).slice(0, 2000);
  }
  return body;
}

function pad(n) {
  return String(n).padStart(2, "0");
}

// "2030-12-30T11:00:00" style values with no zone designator.
const NAIVE_ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;

/**
 * Parse a backend datetime into an instant (Date), or null when absent or
 * invalid. The backend stores visit times as naive UTC and returns them
 * without a zone designator, so zone-less ISO values are read as UTC
 * (JavaScript would otherwise treat them as device-local time). Values that
 * already end in "Z" or an explicit offset (+05:30) are parsed unchanged —
 * never shifted twice. No manual offset arithmetic: display code formats
 * the resulting instant in the user's own time zone.
 */
export function parseApiDateTime(value) {
  if (value === null || value === undefined || value === "") return null;
  const s = String(value).trim();
  const parsed = new Date(NAIVE_ISO_DATETIME.test(s) ? `${s}Z` : s);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Map a backend VisitOut to the shape visit screens render. Server status
 * vocabulary (REQUESTED/PROPOSED/CONFIRMED/DECLINED/CANCELLED/COMPLETED) maps
 * onto the UI buckets upcoming/completed/cancelled: anything awaiting or
 * confirmed is upcoming; DECLINED joins cancelled. No agent names or phones
 * are invented — contact stays behind the authorized reveal endpoint.
 */
export function toUiVisit(row) {
  // UTC instant from the API; date/time below render it in local time.
  const valid = parseApiDateTime(row?.scheduled_at);
  const created = parseApiDateTime(row?.created_at);
  const status = String(row?.status || "").toUpperCase();
  const uiStatus =
    status === "COMPLETED"
      ? "completed"
      : status === "CANCELLED" || status === "DECLINED" || status === "REJECTED"
        ? "cancelled"
        : "upcoming";
  const listing = row?.listing || {};
  const rescheduled = parseApiDateTime(row?.rescheduled_at);
  const buyerName = chosenName(row?.buyer_display_name);
  const ownerName = chosenName(row?.owner_display_name);
  // Who requested the visit (backend requester_role): "agent" (BROKER),
  // "buyer" (BUYER), or undefined when unknown (owner proposals, older
  // visits) — the owner's Buyer/Agent badge, never a guess.
  const requesterRole =
    row?.requester_role === "BROKER" ? "agent" : row?.requester_role === "BUYER" ? "buyer" : undefined;
  return {
    id: row?.id,
    property_listing_id: row?.property_listing_id,
    buyer_user_id: row?.buyer_user_id,
    owner_user_id: row?.owner_user_id,
    serverStatus: status || null,
    initiator: row?.initiator || null,
    requesterRole,
    status: uiStatus,
    propertyTitle: listing.title || "",
    propertyPrice: listing.price_paise ?? null,
    pricePeriod: listing.price_period || null,
    propertyType: listing.property_type || null,
    propertyLocality: listing.locality || "",
    propertyCity: listing.city || "",
    postedAs:
      String(listing.posted_as || "").trim().toUpperCase() === "MEDIATOR"
        ? "MEDIATOR"
        : "OWNER",
    // Names (null when the backend has no chosen/public name). The *Label
    // values are the honest fallbacks screens render.
    buyerName,
    ownerName,
    buyerLabel:
      buyerName ||
      (row?.buyer_user_id != null
        ? `${requesterRole === "agent" ? PARTNER_LABEL : "Buyer"} #${row.buyer_user_id}`
        : requesterRole === "agent" ? PARTNER_LABEL : "Buyer"),
    ownerLabel: ownerName || "Owner",
    note: row?.note || "",
    date: valid ? `${pad(valid.getDate())} ${MONTH_NAMES[valid.getMonth()]} ${valid.getFullYear()}` : "",
    time: valid
      ? (() => {
          let h = valid.getHours();
          const suffix = h >= 12 ? "PM" : "AM";
          h = h % 12 === 0 ? 12 : h % 12;
          return `${pad(h)}:${pad(valid.getMinutes())} ${suffix}`;
        })()
      : "",
    // Explicit-UTC ISO strings, so any later `new Date(scheduledAt)` (e.g.
    // a reschedule picker's initial date) gets the right instant.
    scheduledAt: valid ? valid.toISOString() : row?.scheduled_at || null,
    createdAt: created ? created.toISOString() : row?.created_at || null,
    rescheduledAt: rescheduled ? rescheduled.toISOString() : null,
    // Server-computed, viewer-specific permissions (the only button source).
    actions: normalizeVisitActions(row?.actions),
  };
}

/**
 * A display name is shown only when it is a chosen name. The backend already
 * withholds phone-number defaults; this is the client-side second line of
 * defence so a phone-shaped value is never rendered as a name.
 */
function chosenName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) return null;
  if (/(?:\d[\s\-().+]*){6,}/.test(name)) return null;
  return name;
}

// PATCH bodies carry ONLY a status: rescheduling and note edits no longer
// exist (the backend refuses them). An unknown status is refused here, so an
// invented value never reaches the server.
const PATCH_STATUSES = Object.values(VISIT_ACTION_STATUS);
export function visitStatusBody(status) {
  const value = String(status || "").toUpperCase();
  if (!PATCH_STATUSES.includes(value)) throw new Error("Unknown visit status");
  return { status: value };
}

// --- Buyer ---------------------------------------------------------------
// The buyer endpoints are gated on the account's current role being BUYER
// (backend app/deps.py: require_buyer). `withBuyerMode` puts the server in
// BUYER mode first (server-confirmed POST /users/me/role) so an account that
// is still in OWNER mode is not refused with 403 "BUYER role required".
// The owner endpoints below are untouched: they need the OWNER role.

export async function createBuyerVisit({ listingId, scheduledAtISO, note } = {}) {
  const body = { property_listing_id: listingId, scheduled_at: scheduledAtISO };
  if (note !== undefined && note !== null && String(note).trim() !== "") {
    body.note = String(note).slice(0, 2000);
  }
  return withBuyerMode(() => apiPost("/buyer/visits", body));
}

export async function fetchBuyerVisits({ status, page = 1, pageSize = 20 } = {}) {
  const params = { page, page_size: pageSize };
  if (status) params.status = status;
  return withBuyerMode(() => apiGetAuth("/buyer/visits", params));
}

export async function fetchBuyerVisit(visitId) {
  return withBuyerMode(() => apiGetAuth(`/buyer/visits/${visitId}`));
}

export async function updateBuyerVisit(visitId, { status } = {}) {
  const body = visitStatusBody(status);
  return withBuyerMode(() => apiPatchAuth(`/buyer/visits/${visitId}`, body));
}

// --- Owner ---------------------------------------------------------------

export async function proposeOwnerVisit({ listingId, buyerUserId, scheduledAtISO, note } = {}) {
  const body = {
    property_listing_id: listingId,
    buyer_user_id: buyerUserId,
    scheduled_at: scheduledAtISO,
  };
  if (note !== undefined && note !== null && String(note).trim() !== "") {
    body.note = String(note).slice(0, 2000);
  }
  return apiPost("/owner/visits", body);
}

export async function fetchOwnerVisits({ propertyListingId, status, page = 1, pageSize = 20 } = {}) {
  const params = { page, page_size: pageSize };
  if (propertyListingId) params.property_listing_id = propertyListingId;
  if (status) params.status = status;
  return apiGetAuth("/owner/visits", params);
}

/** Hard stop for the fetch-all helpers (100 rows/page -> 2,000 visits). */
export const OWNER_VISITS_MAX_PAGES = 20;

/**
 * Every row for a paged visit list (page_size 100, the backend's maximum)
 * until `total` is reached, a short page arrives, or the page cap is hit.
 * Rows are de-duplicated by id. Any page failure rejects (no partial truth).
 */
export async function fetchAllVisitPages(fetchPage, filters = {}) {
  const rows = [];
  const seen = new Set();
  let total = null;
  for (let page = 1; page <= OWNER_VISITS_MAX_PAGES; page += 1) {
    const response = await fetchPage({ ...filters, page, pageSize: 100 });
    const items = Array.isArray(response?.items) ? response.items : [];
    if (Number.isFinite(Number(response?.total))) total = Number(response.total);
    for (const row of items) {
      if (row && row.id != null && !seen.has(row.id)) {
        seen.add(row.id);
        rows.push(row);
      }
    }
    if (items.length < 100 || (total !== null && rows.length >= total)) break;
  }
  return { items: rows, total: total ?? rows.length };
}

/**
 * Every owner visit for a filter. Lead screens use it so an open visit is
 * never missed because it sat beyond the first page (D3: no second proposal
 * while one is open).
 */
export function fetchAllOwnerVisits({ propertyListingId, status } = {}, fetchPage = fetchOwnerVisits) {
  return fetchAllVisitPages(fetchPage, { propertyListingId, status });
}

/** Every buyer visit (finding the open visit on a listing, D3). */
export function fetchAllBuyerVisits({ status } = {}, fetchPage = fetchBuyerVisits) {
  return fetchAllVisitPages(fetchPage, { status });
}

export async function fetchOwnerVisit(visitId) {
  return apiGetAuth(`/owner/visits/${visitId}`);
}

export async function updateOwnerVisit(visitId, { status } = {}) {
  const body = visitStatusBody(status);
  return apiPatchAuth(`/owner/visits/${visitId}`, body);
}
