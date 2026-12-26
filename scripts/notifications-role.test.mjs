// Notification Phase 2 final fixes: (1) the notification audience follows the
// SERVER-CONFIRMED role, never a stale profile — successful switch, failed
// profile refresh, failed/uncertain switch, retry, late previous-mode
// responses, logout during a role check, Buyer/Owner/Agent switching;
// (2) pagination after deletes / refreshes / concurrent load-more.
// Run with: node scripts/notifications-role.test.mjs  (plain node, no deps)
//
// The real buyerMode.js, buyerModeCore.js, users.js (setMyRole/ensureRole),
// roleSwitchCore.js and client.js run against a mocked HTTP layer; the
// notification store runs with a scripted notification API. The React hook
// is replaced by the same pure binding it uses (notificationSessionFor).
import { stageApiClient } from "./lib/stageRoleDeps.mjs";
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const src = (p) => readFileSync(join(SRC, p), "utf8");
const tmp = mkdtempSync(join(tmpdir(), "notifications-role-test-"));
const put = (name, text) => writeFileSync(join(tmp, name), text);
const rewrite = (text) =>
  text
    .replace(/from "[^"]*\/client\.js"/g, 'from "./client.js"')
    .replace(/from "[^"]*\/buyerModeCore\.js"/g, 'from "./buyerModeCore.js"')
    .replace(/from "[^"]*\/buyerMode\.js"/g, 'from "./buyerMode.js"')
    .replace(/from "[^"]*\/roleSwitchCore\.js"/g, 'from "./roleSwitchCore.js"')
    .replace(/from "[^"]*\/loginRouting\.js"/g, 'from "./loginRouting.js"')
    .replace(/from "[^"]*\/constants\/features(\.js)?"/g, 'from "./features.js"')
    .replace(/from "\.\.\/api\/notifications\.js"/g, 'from "./notifications.js"')
    .replace(/from "react-native"/g, 'from "./rn-stub.js"');
stageApiClient(tmp);
put("rn-stub.js", "export const Alert = { alert() {} };\n");
put("features.js", src("shared/constants/features.js"));
put("buyerModeCore.js", rewrite(src("features/buyer/api/buyerModeCore.js")));
put("buyerMode.js", rewrite(src("features/buyer/api/buyerMode.js")));
put("roleSwitchCore.js", rewrite(src("shared/api/roleSwitchCore.js")));
put("loginRouting.js", rewrite(src("features/auth/loginRouting.js")));
put("users.js", rewrite(src("shared/api/users.js")));
put("notifications.js", rewrite(src("shared/api/notifications.js")));
put("notificationsCore.js", rewrite(src("shared/data/notificationsCore.js")));
put("notificationsStore.js", rewrite(src("shared/data/notificationsStore.js")));
const imp = (f) => import(pathToFileURL(join(tmp, f)).href);
const client = await imp("client.js");
client.__setGetRetryDelayMs(0);
const buyerMode = await imp("buyerMode.js");
const users = await imp("users.js");
const core = await imp("notificationsCore.js");
const store = await imp("notificationsStore.js");

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}
const tick = async (n = 3) => { for (let i = 0; i < n; i += 1) await new Promise((r) => setTimeout(r, 0)); };

// ---------------------------------------------------------------------------
// HTTP mock for /users/me/role (GET + POST). Each handler may hold.
// ---------------------------------------------------------------------------
const http = {
  serverRole: "BUYER",
  getMode: "ok", // ok | offline | hold
  postMode: "ok", // ok | fail | hold
  held: [],
  log: [],
};
function respond(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}
globalThis.fetch = (url, opts = {}) => {
  const method = opts.method || "GET";
  const path = String(url).replace(client.API_BASE_URL, "");
  http.log.push(`${method} ${path}`);
  if (path === "/users/me/role" && method === "GET") {
    if (http.getMode === "offline") return Promise.reject(new TypeError("network"));
    const answer = () => respond(200, { user_id: 1, role: http.serverRole });
    if (http.getMode === "hold") return new Promise((r) => http.held.push(() => r(answer())));
    return Promise.resolve(answer());
  }
  if (path === "/users/me/role" && method === "POST") {
    const wanted = JSON.parse(opts.body).role;
    if (http.postMode === "fail") return Promise.resolve(respond(500, { detail: "Internal error" }));
    const answer = () => { http.serverRole = wanted; return respond(200, { user_id: 1, role: wanted }); };
    if (http.postMode === "hold") return new Promise((r) => http.held.push(() => r(answer())));
    return Promise.resolve(answer());
  }
  return Promise.resolve(respond(404, { detail: "Not found" }));
};
const releaseHttp = () => { while (http.held.length) http.held.shift()(); };

// ---------------------------------------------------------------------------
// Scripted notification API (records which audiences were requested).
// ---------------------------------------------------------------------------
function row(id, audience, over = {}) {
  return {
    id, type: audience === "OWNER" ? "ENQUIRY_NEW" : "ENQUIRY_REPLY", category: "PROPERTIES", audience,
    title: `T${id}`, body: `B${id}`, entity_type: "enquiry", entity_id: id, property_listing_id: null,
    cover_image_url: null, target: { kind: audience === "OWNER" ? "OWNER_LEAD" : "BUYER_ENQUIRY", id },
    is_read: false, read_at: null, created_at: "2026-11-14T10:00:00Z", ...over,
  };
}
function makeApi(data) {
  // Like the backend (M5): `audience` is one value or an array (repeated query
  // params); the answer is the de-duplicated newest-first union. Calls are
  // logged with the joined key ("OWNER", "BUYER+OWNER").
  const audKey = (a) => (Array.isArray(a) ? a.join("+") : a);
  const unionRows = (a) => {
    const auds = Array.isArray(a) ? a : a ? [a] : Object.keys(api.data);
    const seen = new Set();
    return auds.flatMap((x) => api.data[x] || [])
      .filter((r) => (seen.has(r.id) ? false : seen.add(r.id)))
      .sort((x, y) => y.id - x.id);
  };
  const api = {
    data,
    log: [],
    holdList: false,
    held: [],
    fetchNotifications(opts) {
      api.log.push(["list", audKey(opts.audience), opts.page]);
      const run = () => {
        const rows = unionRows(opts.audience).filter((r) => !opts.category || r.category === opts.category);
        const start = (opts.page - 1) * opts.pageSize;
        return { items: rows.slice(start, start + opts.pageSize), page: opts.page, page_size: opts.pageSize,
          // Backend contract: unread_count is audience-wide and ignores category.
          total: rows.length, unread_count: unionRows(opts.audience).filter((r) => !r.is_read).length };
      };
      if (api.holdList) return new Promise((r) => api.held.push(() => r(run())));
      return Promise.resolve().then(run);
    },
    fetchNotificationUnreadCount(aud) {
      api.log.push(["unread", audKey(aud)]);
      return Promise.resolve({ unread_count: unionRows(aud).filter((r) => !r.is_read).length });
    },
    markNotificationRead: (id) => Promise.resolve(row(id, "BUYER", { is_read: true })),
    markAllNotificationsRead: () => Promise.resolve({ updated: 0, unread_count: 0 }),
    deleteNotificationById(id) {
      api.log.push(["delete", id]);
      for (const k of Object.keys(api.data)) api.data[k] = api.data[k].filter((r) => r.id !== id);
      return Promise.resolve(null);
    },
    release() { while (api.held.length) api.held.shift()(); },
  };
  return api;
}
const S = () => store.getNotificationsState();
const listAudiences = (api, from = 0) => api.log.slice(from).filter((c) => c[0] === "list").map((c) => c[1]);

// The hook's binding, verbatim logic: user id + server role state -> session.
let signedInUserId = null;
function bind() {
  const next = core.notificationSessionFor(signedInUserId, buyerMode.getServerRoleState());
  store.setNotificationSession(next);
  if (next && next.pending) store.retryNotificationRole();
}
buyerMode.subscribeServerRole(() => bind());
store.setNotificationRoleResolver(buyerMode.resolveServerRole);

function login(userId, role) {
  // AuthContext.loginWithToken order: clear notifications, invalidate the role,
  // set the token, /auth/me answers -> noteServerRole, user set.
  store.clearNotificationSession();
  buyerMode.invalidateBuyerMode();
  client.setAuthToken(`tok-${userId}`);
  http.serverRole = role;
  buyerMode.noteServerRole(role);
  signedInUserId = userId;
  bind();
}
function logout() {
  // AuthContext.logout order: token, user, notifications, role.
  client.setAuthToken(null);
  signedInUserId = null;
  store.clearNotificationSession();
  buyerMode.invalidateBuyerMode();
  bind();
}

// ---------------------------------------------------------------------------
// R. Role -> audience
// ---------------------------------------------------------------------------
let api = makeApi({ BUYER: [row(11, "BUYER")], OWNER: [row(21, "OWNER"), row(22, "OWNER")], ACCOUNT: [] });
store.__setNotificationsApiForTests(api);

check("R0 binding: logged out -> null; role unknown -> pending; known -> audience",
  core.notificationSessionFor(null, { known: true, role: "BUYER" }) === null &&
  core.notificationSessionFor(5, { known: false, role: null }).pending === true &&
  core.notificationSessionFor(5, { known: true, role: "OWNER" }).audience === "OWNER" &&
  core.notificationSessionFor(5, { known: true, role: "BROKER" }).audience === "BUYER+OWNER");

login(1, "BUYER");
await store.refreshNotifications({ mode: "initial" });
check("R1 buyer login: BUYER rows only", S().audience === "BUYER" && S().items.map((n) => n.id).join(",") === "11");

// 1. Successful role switch (confirmed POST)
let from = api.log.length;
await users.setMyRole("OWNER");
check("R2 confirmed switch to OWNER rebinds immediately and clears BUYER rows",
  S().sessionKey === "1:OWNER" && S().items.length === 0, S().sessionKey);
await store.refreshNotifications({ mode: "initial" });
check("R3 the new mode fetches OWNER (never BUYER)", S().items.map((n) => n.id).join(",") === "22,21" &&
  listAudiences(api, from).every((a) => a === "OWNER" || a === "ACCOUNT"), listAudiences(api, from));

// 2. Failed profile refresh after a confirmed switch: audience follows the
//    server's POST answer, not the stale profile copy.
const staleAuth = { user: { role: "OWNER" }, refreshMe: async () => { throw Object.assign(new Error("offline"), { kind: "offline" }); } };
await users.ensureRole(staleAuth, "BUYER");
check("R4 switch confirmed but profile refresh failed: audience is BUYER (server), not the stale OWNER profile",
  S().sessionKey === "1:BUYER" && staleAuth.user.role === "OWNER", S().sessionKey);

// 2b. Failed role switch (POST 500): role uncertain -> pending, cleared, no fetch.
await store.refreshNotifications({ mode: "initial" });
check("R5 (setup) buyer rows loaded", S().items.length === 1);
http.postMode = "fail";
http.getMode = "hold"; // keep the automatic role re-check in flight to observe the pending window
let threw = false;
try { await users.setMyRole("OWNER"); } catch { threw = true; }
http.postMode = "ok";
check("R6 failed switch marks the role unknown", threw && buyerMode.getServerRoleState().known === false);
await tick();
check("R7 rows and unread counts cleared while the role is uncertain", S().rolePending && S().items.length === 0 && S().unreadCount === 0);
from = api.log.length;
await store.refreshNotifications({ mode: "initial" });
await store.refreshUnreadCount({ force: true });
check("R8 no notification request while the role is unresolved", api.log.length === from, api.log.slice(from));
check("R9 the role is re-checked with ONE read-only GET (no POST)", http.held.length === 1 && http.log.at(-1) === "GET /users/me/role", http.log.slice(-3));
http.getMode = "ok";
releaseHttp(); // the server still holds BUYER (the POST failed)
await tick();
check("R9b the re-check restores the server's actual role (BUYER)", S().sessionKey === "1:BUYER" && !S().rolePending, S().sessionKey);

// 3. Retry: the role re-check first fails, then succeeds.
logout();
login(2, "OWNER");
buyerMode.invalidateBuyerMode(); // e.g. a timed-out switch
http.getMode = "offline";
bind();
await tick();
check("R10 failed role re-check: pending with an error, nothing fetched", S().rolePending && !!S().roleError);
from = api.log.length;
await store.refreshUnreadCount();
await tick();
check("R11 passive retries are rate-limited after a failure (no request storm)", api.log.length === from);
http.getMode = "ok";
http.serverRole = "OWNER";
await store.refreshNotifications({ mode: "refresh" }); // pull-to-refresh forces the retry
await tick();
check("R12 retry succeeds: role confirmed, session live for OWNER", !S().rolePending && S().sessionKey === "2:OWNER", S().sessionKey);
await store.refreshNotifications({ mode: "initial" });
check("R13 the retried session fetches its own audience", S().items.every((n) => n.audience === "OWNER") && S().items.length === 2);

// 4. A previous-mode response arriving late.
await users.setMyRole("BUYER");
api.holdList = true;
const lateBuyer = store.refreshNotifications({ mode: "initial" });
await users.setMyRole("OWNER");
api.release();
await lateBuyer;
check("R14 a late BUYER list response is dropped after switching to OWNER", S().sessionKey === "2:OWNER" && S().items.length === 0);
api.holdList = false;
// A role answer that started before an invalidation is never recorded.
http.postMode = "hold";
const lateSwitch = users.setMyRole("BUYER");
await tick();
buyerMode.invalidateBuyerMode(); // e.g. the switch timed out meanwhile
releaseHttp();
await lateSwitch;
http.postMode = "ok";
check("R15 a late POST answer after an invalidation does not set the role", buyerMode.getServerRoleState().known === false);
// The same rule for a late /auth/me (refreshMe uses noteServerRoleIfCurrent):
const ep = buyerMode.getRoleEpoch();
buyerMode.invalidateBuyerMode();
check("R16 a late profile answer from before an invalidation is ignored", buyerMode.noteServerRoleIfCurrent("OWNER", ep) === false && buyerMode.getServerRoleState().known === false);

// 5. Logout during a role re-check.
logout();
login(3, "BUYER");
http.getMode = "hold";
buyerMode.invalidateBuyerMode();
bind();
await tick();
check("R17 (setup) role re-check in flight", S().rolePending && http.held.length === 1, { pending: S().rolePending, held: http.held.length, key: S().sessionKey });
from = api.log.length;
logout();
http.serverRole = "OWNER";
releaseHttp();
await tick();
http.getMode = "ok";
check("R18 logout during the re-check: the late answer is ignored; nothing fetched",
  buyerMode.getServerRoleState().known === false && S().sessionKey === null && api.log.length === from);
login(4, "BUYER");
check("R19 the next account gets its own role and session", S().sessionKey === "4:BUYER");

// 6. Buyer -> Owner -> Dealer (BROKER) switching (M5: Dealer = BUYER+OWNER).
api.data.BUYER = [row(31, "BUYER")];
api.data.OWNER = [row(41, "OWNER")];
const seen = [];
for (const role of ["BUYER", "OWNER", "BROKER", "BUYER"]) {
  await users.setMyRole(role);
  check(`R20 switch to ${role}: rows cleared before the fetch`, S().items.length === 0 || S().sessionKey.endsWith(core.audienceForRole(role)));
  await store.refreshNotifications({ mode: "initial" });
  seen.push(`${role}->${S().audience}:${S().items.map((n) => n.id).join("|")}`);
}
check("R21 BUYER, OWNER, BROKER map to BUYER, OWNER, BUYER+OWNER streams with their own rows",
  seen.join(",") === "BUYER->BUYER:31,OWNER->OWNER:41,BROKER->BUYER+OWNER:41|31,BUYER->BUYER:31", seen);

// Automatic buyer switch (withBuyerMode) that fails mid-way invalidates too.
await users.setMyRole("OWNER");
await store.refreshNotifications({ mode: "initial" });
http.postMode = "fail";
let getCount = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (url, opts = {}) => {
  // ensureBuyerMode's own role check answers; the later automatic re-check is held.
  if ((opts.method || "GET") === "GET" && String(url).endsWith("/users/me/role") && ++getCount > 1) http.getMode = "hold";
  return realFetch(url, opts);
};
threw = false;
try { await buyerMode.ensureBuyerMode({ force: true }); } catch { threw = true; }
http.postMode = "ok";
globalThis.fetch = realFetch;
check("R22 a failed automatic buyer switch leaves the role unknown (not the pre-switch OWNER)", threw && buyerMode.getServerRoleState().known === false);
await tick();
check("R23 ...so notifications are pending: the previous OWNER rows are gone", S().rolePending && S().items.length === 0);
http.getMode = "ok";
releaseHttp();
await tick();
check("R23b the re-check restores the server's actual role", S().sessionKey === "4:OWNER", S().sessionKey);
logout();

// ---------------------------------------------------------------------------
// P. Pagination
// ---------------------------------------------------------------------------
const many = (n, start = 1000) => Array.from({ length: n }, (_, i) => row(start - i, "BUYER"));
function freshPaging(n) {
  api = makeApi({ BUYER: many(n), ACCOUNT: [] });
  store.__setNotificationsApiForTests(api);
  login(9, "BUYER");
}
const ids = () => S().items.map((n) => n.id);
const noDup = () => new Set(ids()).size === ids().length;

freshPaging(45);
await store.refreshNotifications({ mode: "initial" });
await store.loadMoreNotifications();
check("P1 (setup) 40 of 45 loaded", ids().length === 40);
await store.deleteNotificationItem(990);
await store.loadMoreNotifications();
check("P2 after a delete ONE load-more loads the rest: 44 rows, no skip, no duplicate",
  ids().length === 44 && noDup() && !S().hasMore && api.data.BUYER.every((r) => ids().includes(r.id)), ids().length);

freshPaging(21);
await store.refreshNotifications({ mode: "initial" });
const lastOnPage = ids()[19];
await store.deleteNotificationItem(lastOnPage);
await store.loadMoreNotifications();
check("P3 deleting the last row of a page: next load-more completes the list (20 rows, none skipped)",
  ids().length === 20 && noDup() && !ids().includes(lastOnPage) && !S().hasMore, ids().length);

freshPaging(25);
await store.refreshNotifications({ mode: "initial" });
for (const id of [...ids()]) await store.deleteNotificationItem(id);
await tick(5);
check("P4 deleting every loaded row refills from the server (never a false empty state)", ids().length === 5 && !S().hasMore, ids());

freshPaging(60);
await store.refreshNotifications({ mode: "initial" });
let before = api.log.length;
await Promise.all([store.loadMoreNotifications(), store.loadMoreNotifications(), store.loadMoreNotifications()]);
check("P5 concurrent load-more calls share one request", api.log.slice(before).filter((c) => c[0] === "list").length === 1 && ids().length === 40);

api.holdList = true;
const slowMore = store.loadMoreNotifications();
await tick();
const refreshDuring = store.refreshNotifications({ mode: "refresh" });
api.holdList = false;
api.release(); // the held load-more page answers after the refresh started
await slowMore;
await refreshDuring;
await tick();
check("P6 a load-more overtaken by a refresh is dropped (list = fresh first page, no gap)",
  ids().length === 20 && noDup() && ids()[0] === 1000 && ids()[19] === 981, ids().length);

api.holdList = true;
const slowRefresh = store.refreshNotifications({ mode: "refresh" });
before = api.log.length;
await store.loadMoreNotifications();
check("P7 no load-more while a refresh is running", api.log.slice(before).filter((c) => c[0] === "list").length === 0);
api.holdList = false;
api.release();
await slowRefresh;

api.holdList = true;
const r1 = store.refreshNotifications({ mode: "refresh" });
api.holdList = false;
api.data.BUYER = many(3, 2000); // server changed; the second refresh sees it
const r2 = store.refreshNotifications({ mode: "refresh" });
await r2;
api.release();
await r1;
check("P8 only the newest refresh writes (an older refresh answering late is dropped)", ids().join(",") === "2000,1999,1998", ids());
logout();

// ---------------------------------------------------------------------------
// K. Server-side category filter
// ---------------------------------------------------------------------------
{
  // 25 newer PROPERTIES rows bury one older VISITS row beyond page 1.
  const rows = [...many(25, 3000).map((r) => ({ ...r, category: "PROPERTIES" })),
    row(2900, "BUYER", { type: "VISIT_CONFIRMED", category: "VISITS", target: { kind: "BUYER_VISIT", id: 77 } })];
  api = makeApi({ BUYER: rows, ACCOUNT: [] });
  const baseFetch = api.fetchNotifications;
  api.fetchNotifications = (opts) => {
    api.log.push(["cat", opts.audience, opts.category || null, opts.page]);
    return baseFetch(opts);
  };
  store.__setNotificationsApiForTests(api);
  login(20, "BUYER");
  await store.refreshNotifications({ mode: "initial" });
  check("K1 (setup) the visit row is not on the first unfiltered page", !ids().includes(2900) && ids().length === 20);
  const k0 = api.log.length;
  await store.setNotificationCategory("VISITS");
  check("K2 'Visits' asks the SERVER (category=VISITS) and finds the older visit row",
    api.log.slice(k0).some((c) => c[0] === "cat" && c[2] === "VISITS") && ids().join(",") === "2900" && S().category === "VISITS", { ids: ids(), log: api.log.slice(k0) });
  check("K3 the badge stays audience-wide (unread ignores category)", S().unreadCount === 26, S().unreadCount);
  await store.setNotificationCategory("PROPERTIES");
  await store.loadMoreNotifications();
  check("K4 filtered pagination: all 25 PROPERTIES rows, no VISITS row", ids().length === 25 && !ids().includes(2900) && !S().hasMore);
  await store.setNotificationCategory(null);
  check("K5 'All' returns to the unfiltered first page", ids().length === 20 && S().category === null);
  await store.setNotificationCategory("VISITS");
  login(21, "OWNER");
  check("K6 a new session resets the filter to All", S().category === null);
  // A filter switch invalidates an in-flight load of the previous filter.
  api.data.OWNER = rows.map((r) => ({ ...r, audience: "OWNER" }));
  login(22, "OWNER");
  await store.refreshNotifications({ mode: "initial" });
  api.holdList = true;
  const oldMore = store.loadMoreNotifications();
  await tick();
  api.holdList = false;
  const toVisits = store.setNotificationCategory("VISITS");
  await toVisits;
  api.release();
  await oldMore;
  check("K7 a late page of the previous filter never mixes into the new one", ids().join(",") === "2900", ids());
  logout();
}

// ---------------------------------------------------------------------------
// W. Wiring (source assertions)
// ---------------------------------------------------------------------------
const hookSrc = src("shared/data/useNotifications.js");
check("W1 hook binds to the server-confirmed role state, not AuthContext user.role",
  hookSrc.includes("notificationSessionFor(userId, roleState)") && hookSrc.includes("subscribeServerRole") && !/audienceForRole\(user\.role\)/.test(hookSrc));
check("W2 hook registers the read-only role resolver", hookSrc.includes("setNotificationRoleResolver(resolveServerRole)"));
const authSrc = src("features/auth/context/AuthContext.js");
const loginBody = authSrc.slice(authSrc.indexOf("const loginWithToken = useCallback"), authSrc.indexOf("const saveProfileName"));
check("W3 login invalidates the role before the new token is set", loginBody.indexOf("invalidateBuyerMode()") > -1 &&
  loginBody.indexOf("invalidateBuyerMode()") < loginBody.indexOf("setAuthToken(access_token)"));
const refreshBody = authSrc.slice(authSrc.indexOf("const refreshMe = useCallback"), authSrc.indexOf("Sign out."));
check("W4 refreshMe records the role only if still current (epoch-checked)", refreshBody.includes("noteServerRoleIfCurrent(me && me.role, startEpoch)"));
const usersSrc = src("shared/api/users.js");
check("W5 setMyRole invalidates on failure and records late answers only if current",
  usersSrc.includes("invalidateBuyerMode();") && usersSrc.includes("noteServerRoleIfCurrent("));
const screenSrc = src("features/buyer/screens/NotificationScreen.js");
check("W6 screen shows a pending/role-error state instead of old rows", screenSrc.includes("Confirming your account mode") &&
  screenSrc.includes("Couldn't confirm your account mode") && screenSrc.includes("state.rolePending"));
check("W7 screen reloads when the session key changes while focused", screenSrc.includes("[isFocused, state.sessionKey]"));
check("W8 filter pills drive the server-side category (no loaded-rows-only filtering)",
  screenSrc.includes("setNotificationCategory(categoryForFilter(label))") && screenSrc.includes("filterForCategory(state.category)"));

console.log(failures === 0 ? "\nall notification role/pagination checks passed" : `\n${failures} notification role/pagination check(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
