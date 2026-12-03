/**
 * RESTAMP in-app notifications API (notification system Phase 2, mobile).
 *
 * Backend contract (read-only, verified against backend
 * app/routers/notifications.py, app/services/notifications.py and
 * app/schemas.py — Phase 1, migration m3n4o5p6q7r8):
 *
 * - GET    /notifications?audience=&category=&unread_only=&page=&page_size=
 *            -> { items: NotificationOut[], page, page_size, total, unread_count }
 *            Newest first (id desc), deleted rows excluded. `unread_count` is
 *            for the same `audience` filter and ignores category/unread_only.
 * - GET    /notifications/unread-count?audience=   -> { unread_count }
 * - POST   /notifications/{id}/read                 -> NotificationOut (idempotent)
 * - POST   /notifications/read-all?audience=        -> { updated, unread_count }
 * - DELETE /notifications/{id}                      -> 204 (soft delete; idempotent on own row)
 *
 * audience: "BUYER" | "OWNER" | "ACCOUNT"     (a display filter, never authorization)
 *   May be REPEATED for a union (M5): ?audience=BUYER&audience=OWNER. Omitted =
 *   every audience. A comma-joined value is refused by the backend (422), so
 *   this module always sends one `audience=` pair per audience.
 * category: "PROPERTIES" | "VISITS" | "SYSTEM"
 * page >= 1, page_size 1..100 (default 20)
 *
 * NotificationOut: { id, type, category, audience, title, body, entity_type,
 *   entity_id, property_listing_id, cover_image_url, target: { kind, id },
 *   is_read, read_at, created_at }
 * target.kind: OWNER_LEAD | BUYER_ENQUIRY | OWNER_VISIT | BUYER_VISIT |
 *   OWNER_LISTING | NONE
 *
 * Authentication: every endpoint needs the Bearer token (any role); rows are
 * strictly scoped to the caller server-side, and another user's id is a 404.
 * All calls go through the shared authenticated client (client.js), so the
 * in-memory token, timeouts and ApiError kinds are the app's usual ones.
 */
import { apiDelete, apiGetAuth, apiPost } from "./client.js";

export const NOTIFICATION_AUDIENCES = ["BUYER", "OWNER", "ACCOUNT"];
export const NOTIFICATION_CATEGORIES = ["PROPERTIES", "VISITS", "SYSTEM"];
export const NOTIFICATIONS_MAX_PAGE_SIZE = 100;

/**
 * One audience or several (array) -> a de-duplicated list in a stable
 * order; null/undefined/[] -> [] (no filter = every audience). Throws on an
 * unknown value: nothing invented is ever sent.
 */
export function checkedAudiences(audience) {
  if (audience == null) return [];
  const list = Array.isArray(audience) ? audience : [audience];
  for (const a of list) {
    if (!NOTIFICATION_AUDIENCES.includes(a)) throw new Error("Unknown notification audience");
  }
  return NOTIFICATION_AUDIENCES.filter((a) => list.includes(a));
}

/**
 * Query string with one `audience=` pair PER audience (the backend's
 * repeated-parameter contract) — never a comma-joined value, which the
 * backend refuses (422). The shared client.js helpers stringify values, so
 * the notification paths build their own query and pass no params.
 */
export function notificationQuery(audience, extra = {}) {
  const pairs = checkedAudiences(audience).map((a) => ["audience", a]);
  for (const [k, v] of Object.entries(extra)) {
    if (v !== undefined && v !== null && v !== "") pairs.push([k, String(v)]);
  }
  return pairs.length ? `?${pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&")}` : "";
}

function checkedId(id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw new Error("Invalid notification id");
  return n;
}

/**
 * @param {{ audience?: string | string[], category?: string, unreadOnly?: boolean, page?: number, pageSize?: number }} [opts]
 */
export async function fetchNotifications({ audience, category, unreadOnly = false, page = 1, pageSize = 20 } = {}) {
  const size = Math.min(Math.max(1, Number(pageSize) || 20), NOTIFICATIONS_MAX_PAGE_SIZE);
  return apiGetAuth(`/notifications${notificationQuery(audience, {
    category: category && NOTIFICATION_CATEGORIES.includes(category) ? category : undefined,
    unread_only: unreadOnly ? "true" : undefined,
    page: Math.max(1, Number(page) || 1),
    page_size: size,
  })}`);
}

/** @returns {Promise<{ unread_count: number }>} */
export async function fetchNotificationUnreadCount(audience) {
  return apiGetAuth(`/notifications/unread-count${notificationQuery(audience)}`);
}

/** @returns {Promise<object>} the updated NotificationOut */
export async function markNotificationRead(id) {
  return apiPost(`/notifications/${checkedId(id)}/read`);
}

/** @returns {Promise<{ updated: number, unread_count: number }>} */
export async function markAllNotificationsRead(audience) {
  return apiPost(`/notifications/read-all${notificationQuery(audience)}`);
}

/** @returns {Promise<null>} (204) */
export async function deleteNotificationById(id) {
  return apiDelete(`/notifications/${checkedId(id)}`);
}
