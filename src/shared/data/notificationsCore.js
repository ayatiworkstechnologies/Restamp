/**
 * Pure notification logic (no React / React Native imports) so it can be
 * tested with plain Node (scripts/notifications.test.mjs).
 *
 * Everything here follows the Phase 1 backend contract exactly (see
 * src/shared/api/notifications.js): audiences BUYER | OWNER | ACCOUNT,
 * categories PROPERTIES | VISITS | SYSTEM, and the fixed target kinds. Nothing
 * is invented: titles and bodies are the server's own text, and an unknown
 * kind or category never maps to a guessed screen or group.
 */

/**
 * The audience the app shows for the SERVER-CONFIRMED current role
 * (AuthContext user.role, from GET /auth/me). Backend audience rules:
 * - OWNER-side events (new enquiry, follow-up, visit requested, listing
 *   decisions) are stored with audience OWNER;
 * - enquiry-sender events (owner reply, lead contacted/closed, visit
 *   proposals and decisions) are stored with audience BUYER — and that
 *   includes an agent (BROKER) who sent the enquiry from the buyer side;
 * - ACCOUNT (e.g. reactivation) is role-independent and shown in every mode.
 *
 * Dealer mode (BROKER) shows BOTH role audiences (approved M5 decision D1):
 * its Sales Hub is the dealer's own buyer-side activity (BUYER rows) and its
 * own listings' leads, visits and listing decisions are OWNER rows. The
 * value returned is the role STREAM key: one audience ("BUYER" / "OWNER"),
 * or both joined as "BUYER+OWNER" for BROKER. The key is never sent to the
 * server as-is: audiencesForStream() expands it into repeated `audience`
 * query parameters (one paginated server union). A missing/unknown role
 * maps to null: only ACCOUNT notices are shown.
 */
export const ROLE_STREAM_SEPARATOR = "+";

export function audienceForRole(role) {
  const r = String(role || "").toUpperCase();
  if (r === "OWNER") return "OWNER";
  if (r === "BUYER") return "BUYER";
  if (r === "BROKER") return `BUYER${ROLE_STREAM_SEPARATOR}OWNER`;
  return null;
}

/** The role stream key of Dealer mode (BROKER). */
export const DEALER_STREAM = `BUYER${ROLE_STREAM_SEPARATOR}OWNER`;

/** The backend audiences a stream key stands for ("BUYER+OWNER" -> ["BUYER", "OWNER"]). */
export function audiencesForStream(streamKey) {
  if (!streamKey) return [];
  return String(streamKey).split(ROLE_STREAM_SEPARATOR).filter(Boolean);
}

/** Whether a row with `rowAudience` belongs to the stream/source `streamKey`. */
export function streamIncludesAudience(streamKey, rowAudience) {
  return !!rowAudience && audiencesForStream(streamKey).includes(rowAudience);
}

/**
 * The notification session for a signed-in user id and the server-confirmed
 * role state ({ role, known } from the buyer-mode guard):
 * - no user -> null (logged out: nothing fetched);
 * - role not known -> { userId, pending: true } (nothing shown or fetched
 *   until the server confirms the role — never the previous mode's rows);
 * - otherwise -> { userId, audience } for that role.
 */
export function notificationSessionFor(userId, roleState) {
  if (userId == null) return null;
  if (!roleState || !roleState.known) return { userId, pending: true };
  return { userId, audience: audienceForRole(roleState.role) };
}

/** The account-wide audience shown alongside the role audience. */
export const ACCOUNT_AUDIENCE = "ACCOUNT";

/** The audiences fetched for a role audience, in a stable order. */
export function sourcesForAudience(audience) {
  return audience ? [audience, ACCOUNT_AUDIENCE] : [ACCOUNT_AUDIENCE];
}

// Backend category -> the screen's filter-pill label. SYSTEM carries only
// account notices today (ACCOUNT_REACTIVATED), so it is shown as "Account".
export const CATEGORY_LABELS = {
  PROPERTIES: "Properties",
  VISITS: "Visits",
  SYSTEM: "Account",
};
export const NOTIFICATION_FILTERS = ["All", "Properties", "Visits", "Account"];

/** Filter pill -> backend category for the server-side filter (All -> null). */
export function categoryForFilter(label) {
  const entry = Object.entries(CATEGORY_LABELS).find(([, l]) => l === label);
  return entry ? entry[0] : null;
}

/** Backend category (or null) -> the pill label. */
export function filterForCategory(category) {
  return CATEGORY_LABELS[category] || "All";
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Parse the API's UTC timestamp; null when absent or unparseable. */
export function parseNotificationTime(value) {
  if (!value) return null;
  const text = String(value);
  // The backend sends an explicit offset ("...Z" / "+00:00"); a bare
  // datetime is treated as UTC (the DB stores naive UTC), never local time.
  const hasZone = /([zZ]|[+-]\d\d:?\d\d)$/.test(text);
  const ms = Date.parse(hasZone ? text : `${text}Z`);
  return Number.isFinite(ms) ? ms : null;
}

function sameLocalDay(a, b) {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

/** "Today" for the device's current calendar day, otherwise "Earlier". */
export function notificationDateGroup(createdMs, now = Date.now()) {
  if (createdMs == null) return "Earlier";
  return sameLocalDay(createdMs, now) ? "Today" : "Earlier";
}

/** Short relative label: "Just now", "5 min ago", "3 hr ago", "Yesterday", "12 Nov" (+ year if different). */
export function formatNotificationTime(createdMs, now = Date.now()) {
  if (createdMs == null) return "";
  const diff = now - createdMs;
  if (diff < 60 * 1000) return "Just now";
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} min ago`;
  if (sameLocalDay(createdMs, now)) return `${Math.floor(diff / 3600000)} hr ago`;
  if (sameLocalDay(createdMs, now - 86400000)) return "Yesterday";
  const d = new Date(createdMs);
  const label = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === new Date(now).getFullYear() ? label : `${label} ${d.getFullYear()}`;
}

// Icon + colour tone per type (the screen maps tones to COLORS tokens).
function iconFor(type) {
  const t = String(type || "");
  if (t === "LISTING_VERIFIED") return { icon: "shield", tone: "success" };
  if (t === "LISTING_REJECTED") return { icon: "shield", tone: "danger" };
  if (t === "VISIT_DECLINED" || t === "VISIT_CANCELLED") return { icon: "calendar", tone: "danger" };
  if (t === "VISIT_CONFIRMED") return { icon: "calendar", tone: "success" };
  if (t.startsWith("VISIT_")) return { icon: "calendar", tone: "primary" };
  if (t === "LEAD_CLOSED") return { icon: "home", tone: "neutral" };
  if (t.startsWith("ENQUIRY_") || t.startsWith("LEAD_")) return { icon: "home", tone: "primary" };
  if (t.startsWith("ACCOUNT_")) return { icon: "sparkles", tone: "success" };
  return { icon: "bell", tone: "neutral" };
}

const TARGET_KINDS = ["OWNER_LEAD", "BUYER_ENQUIRY", "OWNER_VISIT", "BUYER_VISIT", "OWNER_LISTING", "NONE"];

function positiveIdOrNull(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Backend NotificationOut -> the screen's row shape. Returns null for a row
 * without a usable id (never rendered, never keyed by a made-up id).
 */
export function toUiNotification(row, now = Date.now()) {
  const id = positiveIdOrNull(row && row.id);
  if (id == null) return null;
  const createdMs = parseNotificationTime(row.created_at);
  const rawTarget = row.target || {};
  const kind = TARGET_KINDS.includes(rawTarget.kind) ? rawTarget.kind : "NONE";
  const { icon, tone } = iconFor(row.type);
  return {
    id,
    type: String(row.type || ""),
    audience: String(row.audience || ""),
    serverCategory: String(row.category || ""),
    category: CATEGORY_LABELS[row.category] || null,
    title: String(row.title || ""),
    message: String(row.body || ""),
    isRead: row.is_read === true,
    createdMs,
    time: formatNotificationTime(createdMs, now),
    dateGroup: notificationDateGroup(createdMs, now),
    image: typeof row.cover_image_url === "string" && row.cover_image_url ? row.cover_image_url : null,
    propertyListingId: positiveIdOrNull(row.property_listing_id),
    target: { kind, id: kind === "NONE" ? null : positiveIdOrNull(rawTarget.id) },
    icon,
    tone,
  };
}

/** Rows -> UI items, dropping unusable rows. */
export function toUiNotifications(rows, now = Date.now()) {
  return (Array.isArray(rows) ? rows : []).map((r) => toUiNotification(r, now)).filter(Boolean);
}

/**
 * Merge incoming items into a list: one entry per id (the incoming copy wins,
 * it is the server's newer state), newest (highest id) first.
 */
export function mergeNotifications(existing, incoming) {
  const byId = new Map();
  for (const n of existing || []) if (n && n.id != null) byId.set(n.id, n);
  for (const n of incoming || []) if (n && n.id != null) byId.set(n.id, n);
  return [...byId.values()].sort((a, b) => b.id - a.id);
}

/** Filter-pill selection -> items. Unknown categories show under "All" only. */
export function filterNotifications(items, filter) {
  if (!filter || filter === "All") return items;
  return items.filter((n) => n.category === filter);
}

/**
 * The next page to request for the role audience. Derived from how many role
 * rows are loaded (not a counter), so after a local delete the overlapping
 * page is re-read (duplicates are merged away) instead of skipping a row.
 */
export function nextPageFor(loadedCount, pageSize) {
  return Math.floor(Math.max(0, loadedCount) / pageSize) + 1;
}

/**
 * Navigation plan for a tapped notification, from the backend target ONLY.
 * Owner kinds open owner screens only while the session's role stream
 * includes OWNER (Owner or Dealer mode); buyer kinds only while it includes
 * BUYER (Buyer or Dealer mode). Anything else — NONE, unknown kinds, missing
 * ids, the other mode — opens nothing (never an unrelated screen). Route
 * names are the app's own.
 *
 * @returns {{ action: "navigate", route: string, params?: object }
 *   | { action: "ownerLead", id: number }
 *   | { action: "ownerVisit", id: number }
 *   | { action: "ownerListing", id: number, initialTab: string,
 *       navigator: "OwnerNavigator" | "DealerNavigator" }
 *   | { action: "wrongMode", mode: "Owner" | "Buyer" }
 *   | { action: "none" }}
 */
export function resolveNotificationTarget(item, currentAudience, focusAt = Date.now()) {
  const kind = item && item.target ? item.target.kind : "NONE";
  const id = item && item.target ? item.target.id : null;
  if (kind === "NONE" || id == null) return { action: "none" };
  const ownerKind = kind === "OWNER_LEAD" || kind === "OWNER_VISIT" || kind === "OWNER_LISTING";
  const buyerKind = kind === "BUYER_ENQUIRY" || kind === "BUYER_VISIT";
  if (!ownerKind && !buyerKind) return { action: "none" };
  // currentAudience is the session's role stream key: Dealer mode
  // ("BUYER+OWNER") may open both owner-side and buyer-side targets.
  if (ownerKind && !streamIncludesAudience(currentAudience, "OWNER")) return { action: "wrongMode", mode: "Owner" };
  if (buyerKind && !streamIncludesAudience(currentAudience, "BUYER")) return { action: "wrongMode", mode: "Buyer" };
  switch (kind) {
    case "OWNER_LEAD":
      return { action: "ownerLead", id };
    case "OWNER_VISIT":
      // The app has no owner single-visit screen: the visit is verified as
      // the owner's (GET /owner/visits/{id}), then the visits list opens.
      return { action: "ownerVisit", id };
    case "OWNER_LISTING":
      // Owner listing statuses live in OwnerNavigator -> Properties;
      // DealerNavigator stays strictly pure 5-tab Dealer mode without Owner tabs.
      return {
        action: "ownerListing",
        id,
        initialTab: item.type === "LISTING_REJECTED" ? "Rejected" : "All",
        navigator: "OwnerNavigator",
      };
    case "BUYER_ENQUIRY":
      return { action: "navigate", route: "Activity", params: { initialTab: "messages", enquiryId: id, focusAt } };
    case "BUYER_VISIT":
      return { action: "navigate", route: "Activity", params: { initialTab: "visits", visitId: id, focusAt } };
    default:
      return { action: "none" };
  }
}

/** Action label shown on a row with a navigable target (none otherwise). */
export function targetPromptFor(item) {
  switch (item && item.target ? item.target.kind : "NONE") {
    case "OWNER_LEAD":
    case "BUYER_ENQUIRY":
      return item.target.id != null ? "View enquiry" : null;
    case "OWNER_VISIT":
    case "BUYER_VISIT":
      return item.target.id != null ? "View visit" : null;
    case "OWNER_LISTING":
      return item.target.id != null ? "View listing" : null;
    default:
      return null;
  }
}

/** Stable key for "whose notifications are these": user id + audience. */
export function sessionKeyFor(userId, audience) {
  const uid = positiveIdOrNull(userId);
  return uid == null ? null : `${uid}:${audience || "-"}`;
}
