/**
 * Shared, session-scoped store for in-app notifications (Phase 2).
 *
 * Source of truth is the backend (GET /notifications etc., see
 * src/shared/api/notifications.js). The store starts EMPTY and holds nothing
 * until an authenticated session is set: there are no pre-filled or invented
 * notifications, and an API failure is reported as an error — never replaced
 * by sample rows.
 *
 * Session isolation (logout / account switch / role switch):
 * - The store is bound to ONE session key = user id + audience
 *   (setNotificationSession). A different key clears every row and count
 *   immediately, before anything new is fetched.
 * - The audience comes from the SERVER-CONFIRMED role (buyer-mode guard,
 *   src/features/buyer/api/buyerMode.js), never from a cached profile. While
 *   that role is unknown (after a failed or uncertain role switch, or before
 *   /auth/me answers) the session is "pending": no rows, no counts, and no
 *   notification request at all — only a read-only role re-check
 *   (GET /users/me/role via the injected resolver) until the role is known.
 * - Every request captures the store generation when it starts; the
 *   generation is bumped on every session change/clear, and a response from
 *   an older generation is dropped. A slow request from the previous account
 *   or mode can therefore never write into the next one's state.
 * - With no session (logged out) nothing is fetched and every count is 0.
 *
 * Audiences: the role stream (BUYER in buyer mode, OWNER in owner mode, and
 * BUYER+OWNER in Dealer/BROKER mode: one server-paginated union fetched with
 * repeated `audience` parameters) plus ACCOUNT (role-independent notices),
 * which is read separately and merged. Totals and unread counts are kept per
 * source (role stream / ACCOUNT); a row belongs to the source whose audiences
 * include its own `audience`, so it is counted and shown exactly once.
 *
 * Pagination (backend offers page/page_size only): the next page is derived
 * from how many role rows are loaded, so after a local delete the overlapping
 * page is re-read; one load-more keeps reading until it has added a full
 * page (or reached the end), so a delete never costs an extra scroll and no
 * row is skipped. A refresh invalidates any load-more still in flight.
 *
 * Category filter: SERVER-side (GET /notifications?category=...). Filtering
 * only the loaded rows would claim "no visit notifications" while older ones
 * sit on later pages; the filtered query paginates on its own instead.
 */
import {
  ACCOUNT_AUDIENCE,
  audiencesForStream,
  mergeNotifications,
  nextPageFor,
  sessionKeyFor,
  sourcesForAudience,
  streamIncludesAudience,
  toUiNotification,
  toUiNotifications,
} from "./notificationsCore.js";
import * as defaultApi from "../api/notifications.js";

export const NOTIFICATIONS_PAGE_SIZE = 20;
// ACCOUNT notices are rare (account reactivation); one page covers them.
export const ACCOUNT_PAGE_SIZE = 50;
// Badge refreshes on screen focus reuse a count younger than this.
export const UNREAD_MAX_AGE_MS = 30000;
// After a failed role re-check, passive triggers (focus) wait this long;
// explicit ones (pull-to-refresh, Try again) retry immediately.
export const ROLE_RETRY_MIN_MS = 5000;
// Upper bound of page reads one load-more may chain after a delete.
const MAX_PAGES_PER_LOAD_MORE = 3;

let api = defaultApi;
let roleResolver = null;

let notifications = [];

let session = null; // { key, userId, audience, sources, pending }
let category = null; // server category filter (PROPERTIES | VISITS | SYSTEM) or null = all
let generation = 0;
let listEpoch = 0; // bumped by every list refresh; stale load-mores are dropped
let refreshSeq = 0; // only the newest refresh may write
let totals = {}; // audience -> server total (for "has more")
let unreadBy = {}; // audience -> server unread count
let unreadFetchedAt = 0;
let unreadInFlight = null;
let loadMoreInFlight = null;
let roleInFlight = null;
let roleFailedAt = 0;
let status = freshStatus();

let listeners = [];

function freshStatus() {
  return {
    loaded: false, // a list fetch has succeeded in this session
    loading: false, // first load (no rows yet)
    refreshing: false, // pull-to-refresh / re-focus
    loadingMore: false,
    error: null, // { kind } of the last failed list fetch
    roleError: null, // { kind } of the last failed role re-check (pending session)
  };
}

function resetState() {
  generation += 1;
  listEpoch += 1;
  notifications = [];
  totals = {};
  unreadBy = {};
  unreadFetchedAt = 0;
  unreadInFlight = null;
  loadMoreInFlight = null;
  roleInFlight = null;
  roleFailedAt = 0;
  category = null;
  status = freshStatus();
}

function errorInfo(e) {
  return { kind: (e && e.kind) || "retry", status: (e && e.status) || 0 };
}

function isLive() {
  return !!session && !session.pending;
}

function roleAudience() {
  return isLive() ? session.audience : null;
}

function roleLoadedCount() {
  const a = roleAudience();
  return a ? notifications.filter((n) => streamIncludesAudience(a, n.audience)).length : 0;
}

/** The session source (role stream or ACCOUNT) a row with `rowAudience` belongs to. */
function sourceOf(rowAudience) {
  if (!session || !session.sources) return null;
  return session.sources.find((src) => streamIncludesAudience(src, rowAudience)) || null;
}

function roleHasMore() {
  const a = roleAudience();
  if (!a) return false;
  return roleLoadedCount() < (totals[a] || 0);
}

/**
 * Rows to show. ACCOUNT rows are merged by recency; while older role rows
 * are still unloaded, ACCOUNT rows older than the oldest loaded role row
 * wait for "load more", so the merged list never shows a gap out of order.
 */
function visibleItems() {
  const a = roleAudience();
  if (!a || !roleHasMore()) return notifications;
  const roleRows = notifications.filter((n) => streamIncludesAudience(a, n.audience));
  const oldestRoleId = roleRows.length ? roleRows[roleRows.length - 1].id : Infinity;
  return notifications.filter((n) => streamIncludesAudience(a, n.audience) || n.id >= oldestRoleId);
}

function unreadTotal() {
  if (!isLive()) return 0;
  return session.sources.reduce((sum, s) => sum + Math.max(0, unreadBy[s] || 0), 0);
}

/** Snapshot for screens (a new object every call; never mutate it). */
export function getNotificationsState() {
  const pending = !!(session && session.pending);
  return {
    sessionKey: session ? session.key : null,
    audience: roleAudience(),
    rolePending: pending, // signed in, role not confirmed: nothing is shown or fetched
    category, // active server category filter (null = all)
    items: [...visibleItems()],
    unreadCount: unreadTotal(),
    hasMore: roleHasMore(),
    ...status,
  };
}

function notifyListeners() {
  const snapshot = getNotificationsState();
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch (e) {}
  });
}

export function subscribeNotifications(fn) {
  listeners.push(fn);
  return () => {
    listeners = listeners.filter((l) => l !== fn);
  };
}

/**
 * The read-only role re-check used while the session is pending (returns a
 * promise; rejects when the role could not be confirmed). Set by the React
 * binding (useNotifications.js) to buyerMode.resolveServerRole.
 */
export function setNotificationRoleResolver(fn) {
  roleResolver = typeof fn === "function" ? fn : null;
}

/**
 * Bind the store to the signed-in user and the audience for their
 * server-confirmed role.
 * - `null` (or no user id) = logged out: clears everything.
 * - `{ userId, pending: true }` = signed in but the role is not confirmed:
 *   clears everything and fetches no notifications.
 * - `{ userId, audience }` = live session (audience null = account notices only).
 * The same key is a no-op (no refetch, no flicker).
 */
export function setNotificationSession(next) {
  const uidKey = next ? sessionKeyFor(next.userId, null) : null;
  const key = !uidKey ? null : next.pending ? `${next.userId}:?` : sessionKeyFor(next.userId, next.audience);
  if (key === (session ? session.key : null)) return;
  resetState();
  if (!key) {
    session = null;
  } else if (next.pending) {
    session = { key, userId: next.userId, audience: null, sources: [], pending: true };
  } else {
    session = {
      key,
      userId: next.userId,
      audience: next.audience || null,
      sources: sourcesForAudience(next.audience || null),
      pending: false,
    };
  }
  notifyListeners();
  if (isLive()) refreshUnreadCount({ force: true });
}

/** Logout / login hygiene: drop the session and every cached row now. */
export function clearNotificationSession() {
  setNotificationSession(null);
}

/**
 * Pending session only: ask the resolver for the server role. Passive callers
 * are rate-limited after a failure; `force` (pull-to-refresh, Try again)
 * retries now. A success re-binds the session through the role subscription
 * (useNotifications.js); a failure records `roleError`.
 */
export function retryNotificationRole({ force = false } = {}) {
  if (!session || !session.pending || !roleResolver) return Promise.resolve(false);
  if (roleInFlight) return roleInFlight;
  if (!force && roleFailedAt && Date.now() - roleFailedAt < ROLE_RETRY_MIN_MS) return Promise.resolve(false);
  const gen = generation;
  status = { ...status, roleError: null };
  notifyListeners();
  let p;
  try {
    p = Promise.resolve(roleResolver());
  } catch (e) {
    p = Promise.reject(e);
  }
  const tracked = p
    .then(() => true, (e) => {
      if (gen === generation) {
        roleFailedAt = Date.now();
        status = { ...status, roleError: errorInfo(e) };
        notifyListeners();
      }
      return false;
    })
    .finally(() => {
      if (roleInFlight === tracked) roleInFlight = null;
    });
  roleInFlight = tracked;
  return tracked;
}

const CATEGORY_VALUES = ["PROPERTIES", "VISITS", "SYSTEM"];

/**
 * Switch the server-side category filter (null = all). Drops the loaded rows
 * of the previous filter and loads the first page of the new one; the unread
 * badge is audience-wide (the backend's unread_count ignores category) and is
 * kept. Any refresh or load-more of the previous filter is invalidated.
 */
export function setNotificationCategory(next) {
  const value = CATEGORY_VALUES.includes(next) ? next : null;
  if (value === category) return Promise.resolve(false);
  category = value;
  listEpoch += 1;
  refreshSeq += 1;
  loadMoreInFlight = null;
  notifications = [];
  totals = {};
  status = { ...status, loaded: false, loading: false, refreshing: false, loadingMore: false, error: null };
  notifyListeners();
  return refreshNotifications({ mode: "initial" });
}

function applyListResponse(audience, resp) {
  totals[audience] = Math.max(0, Number(resp && resp.total) || 0);
  if (resp && Number.isFinite(Number(resp.unread_count))) unreadBy[audience] = Number(resp.unread_count);
}

/**
 * Load the first page of every source, replacing what is cached (rows deleted
 * or read elsewhere disappear/settle). `mode`: "initial" shows the loading
 * state, "refresh" the pull-to-refresh spinner. Resolves true on success.
 * Any load-more still in flight is invalidated, and only the newest refresh
 * writes. While the role is pending this only retries the role check.
 */
export async function refreshNotifications({ mode = "refresh" } = {}) {
  if (!session) return false;
  if (session.pending) {
    retryNotificationRole({ force: mode !== "initial" });
    return false;
  }
  const gen = generation;
  const mySeq = ++refreshSeq;
  listEpoch += 1;
  loadMoreInFlight = null;
  const sources = session.sources;
  status = {
    ...status,
    error: null,
    loadingMore: false,
    loading: mode === "initial" && !status.loaded,
    refreshing: mode !== "initial",
  };
  notifyListeners();
  try {
    const responses = await Promise.all(
      sources.map((aud) =>
        api.fetchNotifications({
          audience: audiencesForStream(aud),
          category: category || undefined,
          page: 1,
          pageSize: aud === ACCOUNT_AUDIENCE ? ACCOUNT_PAGE_SIZE : NOTIFICATIONS_PAGE_SIZE,
        })
      )
    );
    if (gen !== generation || mySeq !== refreshSeq) return false;
    const now = Date.now();
    let rows = [];
    sources.forEach((aud, i) => {
      applyListResponse(aud, responses[i]);
      // Defence in depth: keep only rows of the audience(s) that were asked for.
      rows = rows.concat(
        toUiNotifications(responses[i] && responses[i].items, now).filter((n) => streamIncludesAudience(aud, n.audience))
      );
    });
    notifications = mergeNotifications([], rows);
    unreadFetchedAt = Date.now();
    status = { ...status, loaded: true, loading: false, refreshing: false, error: null };
    notifyListeners();
    return true;
  } catch (e) {
    if (gen !== generation || mySeq !== refreshSeq) return false;
    status = { ...status, loading: false, refreshing: false, error: errorInfo(e) };
    notifyListeners();
    return false;
  }
}

/**
 * Next rows of the role audience. One call at a time (concurrent callers
 * share it); never while a refresh is running; dropped if a refresh starts
 * meanwhile. Keeps reading pages until a full page of NEW rows was added or
 * the end is reached (bounded), so re-reading an overlap after a delete does
 * not stop short.
 */
export function loadMoreNotifications() {
  if (loadMoreInFlight) return loadMoreInFlight;
  const aud = roleAudience();
  if (!aud || status.loading || status.refreshing || !roleHasMore()) return Promise.resolve(false);
  const gen = generation;
  const epoch = listEpoch;
  const stale = () => gen !== generation || epoch !== listEpoch;
  status = { ...status, loadingMore: true };
  notifyListeners();
  const run = async () => {
    let added = 0;
    try {
      for (let i = 0; i < MAX_PAGES_PER_LOAD_MORE && added < NOTIFICATIONS_PAGE_SIZE && roleHasMore(); i += 1) {
        const before = roleLoadedCount();
        const resp = await api.fetchNotifications({
          audience: audiencesForStream(aud),
          category: category || undefined,
          page: nextPageFor(before, NOTIFICATIONS_PAGE_SIZE),
          pageSize: NOTIFICATIONS_PAGE_SIZE,
        });
        if (stale()) return false;
        applyListResponse(aud, resp);
        const rows = toUiNotifications(resp && resp.items).filter((n) => streamIncludesAudience(aud, n.audience));
        notifications = mergeNotifications(notifications, rows);
        const gained = roleLoadedCount() - before;
        added += gained;
        notifyListeners();
        if (gained === 0 && rows.length === 0) break; // server returned nothing: stop
      }
      return true;
    } catch (e) {
      return false;
    }
  };
  const p = run().finally(() => {
    if (loadMoreInFlight === p) {
      loadMoreInFlight = null;
      if (!stale()) {
        status = { ...status, loadingMore: false };
        notifyListeners();
      }
    }
  });
  loadMoreInFlight = p;
  return p;
}

/**
 * Badge count from GET /notifications/unread-count (one call per source).
 * Reuses a count younger than `maxAgeMs` unless `force`; concurrent callers
 * share one in-flight refresh. A failure keeps the last known count. While
 * the role is pending it only (rate-limited) retries the role check.
 */
export function refreshUnreadCount({ force = false, maxAgeMs = UNREAD_MAX_AGE_MS } = {}) {
  if (!session) return Promise.resolve(0);
  if (session.pending) {
    retryNotificationRole();
    return Promise.resolve(0);
  }
  if (unreadInFlight) return unreadInFlight;
  if (!force && unreadFetchedAt && Date.now() - unreadFetchedAt < maxAgeMs) {
    return Promise.resolve(unreadTotal());
  }
  const gen = generation;
  const sources = session.sources;
  const p = Promise.all(sources.map((aud) => api.fetchNotificationUnreadCount(audiencesForStream(aud))))
    .then((responses) => {
      if (gen !== generation) return 0;
      sources.forEach((aud, i) => {
        const n = Number(responses[i] && responses[i].unread_count);
        if (Number.isFinite(n)) unreadBy[aud] = Math.max(0, n);
      });
      unreadFetchedAt = Date.now();
      notifyListeners();
      return unreadTotal();
    })
    .catch(() => (gen === generation ? unreadTotal() : 0))
    .finally(() => {
      if (unreadInFlight === p) unreadInFlight = null;
    });
  unreadInFlight = p;
  return p;
}

function findItem(id) {
  return notifications.find((n) => n.id === id) || null;
}

function dropLocally(item) {
  notifications = notifications.filter((n) => n.id !== item.id);
  const src = sourceOf(item.audience);
  if (!src) return;
  if (totals[src]) totals[src] = Math.max(0, totals[src] - 1);
  if (!item.isRead && unreadBy[src]) unreadBy[src] = Math.max(0, unreadBy[src] - 1);
}

/** After a removal: if every loaded role row is gone but more exist, load them. */
function refillIfEmptied() {
  const a = roleAudience();
  if (a && roleLoadedCount() === 0 && roleHasMore()) loadMoreNotifications();
}

/**
 * Mark one notification read. Updates the row only after the server
 * confirmed it. A 404 means the row no longer exists for this user (deleted
 * elsewhere): it is removed. Resolves { ok, kind? }.
 */
export async function markNotificationAsRead(id) {
  const item = findItem(id);
  if (!isLive() || !item) return { ok: false, kind: "missing" };
  if (item.isRead) return { ok: true };
  const gen = generation;
  try {
    const row = await api.markNotificationRead(id);
    if (gen !== generation) return { ok: false, kind: "stale" };
    const updated = toUiNotification(row);
    const current = findItem(id);
    const src = current ? sourceOf(current.audience) : null;
    if (current && !current.isRead && src) {
      unreadBy[src] = Math.max(0, (unreadBy[src] || 0) - 1);
    }
    notifications = notifications.map((n) =>
      n.id === id ? (updated && updated.id === id ? { ...updated, audience: n.audience } : { ...n, isRead: true }) : n
    );
    notifyListeners();
    return { ok: true };
  } catch (e) {
    if (gen !== generation) return { ok: false, kind: "stale" };
    if (e && e.kind === "missing") {
      const current = findItem(id);
      if (current) dropLocally(current);
      notifyListeners();
      refillIfEmptied();
    }
    return { ok: false, kind: errorInfo(e).kind };
  }
}

/**
 * Mark every unread notification of this session's sources read (one call
 * per source that has unread rows). Rows flip only for sources the server
 * confirmed. Resolves { ok, kind? } — ok only if every call succeeded.
 */
export async function markAllNotificationsAsRead() {
  if (!isLive()) return { ok: false, kind: "login" };
  const gen = generation;
  const targets = session.sources.filter(
    (aud) => (unreadBy[aud] || 0) > 0 || notifications.some((n) => streamIncludesAudience(aud, n.audience) && !n.isRead)
  );
  let failure = null;
  for (const aud of targets) {
    try {
      const resp = await api.markAllNotificationsRead(audiencesForStream(aud));
      if (gen !== generation) return { ok: false, kind: "stale" };
      unreadBy[aud] = Math.max(0, Number(resp && resp.unread_count) || 0);
      notifications = notifications.map((n) =>
        streamIncludesAudience(aud, n.audience) && !n.isRead ? { ...n, isRead: true } : n
      );
      notifyListeners();
    } catch (e) {
      if (gen !== generation) return { ok: false, kind: "stale" };
      failure = errorInfo(e).kind;
    }
  }
  return failure ? { ok: false, kind: failure } : { ok: true };
}

/**
 * Delete (server soft delete) one notification; the row disappears only
 * after the server confirmed. A 404 means it is already gone for this user:
 * removed locally too. Deleting the last loaded row refills from the server
 * when more exist. Resolves { ok, kind? }.
 */
export async function deleteNotificationItem(id) {
  const item = findItem(id);
  if (!isLive() || !item) return { ok: false, kind: "missing" };
  const gen = generation;
  try {
    await api.deleteNotificationById(id);
    if (gen !== generation) return { ok: false, kind: "stale" };
    const current = findItem(id);
    if (current) dropLocally(current);
    notifyListeners();
    refillIfEmptied();
    return { ok: true };
  } catch (e) {
    if (gen !== generation) return { ok: false, kind: "stale" };
    if (e && e.kind === "missing") {
      const current = findItem(id);
      if (current) dropLocally(current);
      notifyListeners();
      refillIfEmptied();
      return { ok: true };
    }
    return { ok: false, kind: errorInfo(e).kind };
  }
}

// --- Compatibility accessors (headers and older callers) --------------------

export function getNotifications() {
  return [...visibleItems()];
}

export function getUnreadCount() {
  return unreadTotal();
}

export function markAsRead(id) {
  return markNotificationAsRead(id);
}

export function markAllAsRead() {
  return markAllNotificationsAsRead();
}

export function deleteNotification(id) {
  return deleteNotificationItem(id);
}

export function clearAllNotifications() {
  clearNotificationSession();
  return [];
}

// --- Test seam ----------------------------------------------------------------

/** Plain-node tests only: swap the network module. Production never calls this. */
export function __setNotificationsApiForTests(fake) {
  api = fake || defaultApi;
}
