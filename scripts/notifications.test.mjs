// Notification system Phase 2 (mobile): API contract, audience per role,
// category grouping, target navigation, store actions, unread counts,
// empty/error states, logout cleanup, account/role switching and stale
// responses from a previous session.
// Run with: node scripts/notifications.test.mjs  (plain node, no deps)
//
// Pure modules are copied to a tmp dir and imported for real (the API module
// runs on the real client.js against a mocked fetch). React screens import
// React Native and cannot run here; their wiring is guarded by source-text
// assertions.
import { stageApiClient } from "./lib/stageRoleDeps.mjs";
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const src = (p) => readFileSync(join(SRC, p), "utf8");
const tmp = mkdtempSync(join(tmpdir(), "notifications-test-"));
stageApiClient(tmp);
copyFileSync(join(SRC, "shared/api/notifications.js"), join(tmp, "notifications.js"));
copyFileSync(join(SRC, "shared/data/notificationsCore.js"), join(tmp, "notificationsCore.js"));
writeFileSync(
  join(tmp, "notificationsStore.js"),
  src("shared/data/notificationsStore.js").replace(/from "\.\.\/api\/notifications\.js"/, 'from "./notifications.js"')
);
const imp = (f) => import(pathToFileURL(join(tmp, f)).href);
const client = await imp("client.js");
const napi = await imp("notifications.js");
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
const tick = () => new Promise((r) => setTimeout(r, 0));

// ---------------------------------------------------------------------------
// A. API module: exact endpoints, methods, params, auth header
// ---------------------------------------------------------------------------
const calls = [];
let nextResponse = () => ({ status: 200, body: {} });
globalThis.fetch = async (url, opts = {}) => {
  calls.push({ url: String(url), method: opts.method || "GET", headers: opts.headers || {} });
  const r = nextResponse();
  return {
    ok: r.status >= 200 && r.status < 300,
    status: r.status,
    json: async () => r.body,
  };
};
client.setAuthToken("tok-A");
const base = client.API_BASE_URL;

nextResponse = () => ({ status: 200, body: { items: [], page: 1, page_size: 20, total: 0, unread_count: 0 } });
await napi.fetchNotifications({ audience: "OWNER", page: 2, pageSize: 20 });
check("A1 list -> GET /notifications with audience/page/page_size",
  calls.at(-1).method === "GET" && calls.at(-1).url === `${base}/notifications?audience=OWNER&page=2&page_size=20`, calls.at(-1));
check("A2 list sends the Bearer token from the shared client", calls.at(-1).headers.Authorization === "Bearer tok-A");
await napi.fetchNotifications({ audience: "BUYER", category: "VISITS", unreadOnly: true, pageSize: 500 });
check("A3 category + unread_only pass through; page_size is capped at 100",
  calls.at(-1).url === `${base}/notifications?audience=BUYER&category=VISITS&unread_only=true&page=1&page_size=100`, calls.at(-1).url);
await napi.fetchNotifications({ audience: "BUYER", category: "ENQUIRIES" });
check("A4 an invented category is never sent", !calls.at(-1).url.includes("category="), calls.at(-1).url);
let threw = false;
try { await napi.fetchNotifications({ audience: "BROKER" }); } catch { threw = true; }
check("A5 an audience the backend does not define is refused client-side", threw);

nextResponse = () => ({ status: 200, body: { unread_count: 3 } });
const uc = await napi.fetchNotificationUnreadCount("ACCOUNT");
check("A6 unread -> GET /notifications/unread-count?audience=", calls.at(-1).url === `${base}/notifications/unread-count?audience=ACCOUNT` && uc.unread_count === 3);

nextResponse = () => ({ status: 200, body: { id: 7, is_read: true } });
await napi.markNotificationRead(7);
check("A7 read -> POST /notifications/{id}/read", calls.at(-1).method === "POST" && calls.at(-1).url === `${base}/notifications/7/read`);
nextResponse = () => ({ status: 200, body: { updated: 2, unread_count: 0 } });
await napi.markAllNotificationsRead("OWNER");
check("A8 read-all -> POST /notifications/read-all?audience=OWNER", calls.at(-1).method === "POST" && calls.at(-1).url === `${base}/notifications/read-all?audience=OWNER`);
nextResponse = () => ({ status: 204, body: null });
const del = await napi.deleteNotificationById(9);
check("A9 delete -> DELETE /notifications/{id} (204 -> null)", calls.at(-1).method === "DELETE" && calls.at(-1).url === `${base}/notifications/9` && del === null);
threw = false;
try { await napi.markNotificationRead("../users/1"); } catch { threw = true; }
check("A10 a non-numeric id never reaches a URL", threw);
nextResponse = () => ({ status: 404, body: { detail: "Not found" } });
let err = null;
try { await napi.deleteNotificationById(5); } catch (e) { err = e; }
check("A11 404 surfaces as ApiError kind=missing", err && err.kind === "missing" && err.status === 404);
// M5: several audiences -> one `audience=` pair each (never comma-joined).
nextResponse = () => ({ status: 200, body: { items: [], page: 1, page_size: 20, total: 0, unread_count: 0 } });
await napi.fetchNotifications({ audience: ["BUYER", "OWNER"], page: 1, pageSize: 20 });
check("A12 Dealer list -> repeated audience params, in order",
  calls.at(-1).url === `${base}/notifications?audience=BUYER&audience=OWNER&page=1&page_size=20`, calls.at(-1).url);
check("A13 never a comma-joined audience", !calls.some((c) => /audience=[A-Z]+(%2C|,)/.test(c.url)), calls.map((c) => c.url));
await napi.fetchNotifications({ audience: ["OWNER", "BUYER", "OWNER"] });
check("A14 duplicate audiences are sent once, in a stable order",
  calls.at(-1).url === `${base}/notifications?audience=BUYER&audience=OWNER&page=1&page_size=20`, calls.at(-1).url);
await napi.fetchNotifications({});
check("A15 no audience -> no audience param (every audience)", calls.at(-1).url === `${base}/notifications?page=1&page_size=20`, calls.at(-1).url);
nextResponse = () => ({ status: 200, body: { unread_count: 5 } });
await napi.fetchNotificationUnreadCount(["BUYER", "OWNER"]);
check("A16 unread count -> repeated audience params", calls.at(-1).url === `${base}/notifications/unread-count?audience=BUYER&audience=OWNER`, calls.at(-1).url);
nextResponse = () => ({ status: 200, body: { updated: 3, unread_count: 0 } });
await napi.markAllNotificationsRead(["BUYER", "OWNER"]);
check("A17 read-all -> repeated audience params", calls.at(-1).method === "POST" && calls.at(-1).url === `${base}/notifications/read-all?audience=BUYER&audience=OWNER`, calls.at(-1).url);
threw = false;
try { await napi.fetchNotifications({ audience: ["BUYER", "BROKER"] }); } catch { threw = true; }
check("A18 an unknown audience inside a list is refused client-side", threw);

// ---------------------------------------------------------------------------
// B. Audience per role (server-confirmed role -> backend audience)
// ---------------------------------------------------------------------------
check("B1 BUYER role -> BUYER audience", core.audienceForRole("BUYER") === "BUYER");
check("B2 OWNER role -> OWNER audience", core.audienceForRole("OWNER") === "OWNER");
check("B3 BROKER (Dealer) role -> BUYER+OWNER stream (D1: Sales Hub + own listings)", core.audienceForRole("BROKER") === "BUYER+OWNER" && core.DEALER_STREAM === "BUYER+OWNER");
check("B4 no/unknown role -> null (account notices only)", core.audienceForRole(null) === null && core.audienceForRole("ADMIN") === null);
check("B5 sources: role audience + ACCOUNT", JSON.stringify(core.sourcesForAudience("OWNER")) === '["OWNER","ACCOUNT"]' && JSON.stringify(core.sourcesForAudience(null)) === '["ACCOUNT"]');
check("B6 Dealer sources: one BUYER+OWNER stream + ACCOUNT", JSON.stringify(core.sourcesForAudience(core.audienceForRole("BROKER"))) === '["BUYER+OWNER","ACCOUNT"]');
check("B7 stream expands to backend audiences; membership by row audience",
  JSON.stringify(core.audiencesForStream("BUYER+OWNER")) === '["BUYER","OWNER"]' && JSON.stringify(core.audiencesForStream("OWNER")) === '["OWNER"]' &&
  core.audiencesForStream(null).length === 0 && core.streamIncludesAudience("BUYER+OWNER", "OWNER") &&
  core.streamIncludesAudience("BUYER+OWNER", "BUYER") && !core.streamIncludesAudience("BUYER+OWNER", "ACCOUNT") &&
  !core.streamIncludesAudience("OWNER", "BUYER") && !core.streamIncludesAudience("BUYER", undefined));
check("B8 BROKER is not treated as OWNER: Owner and Buyer streams unchanged",
  core.audienceForRole("OWNER") === "OWNER" && core.audienceForRole("BUYER") === "BUYER" && core.audienceForRole("broker") === "BUYER+OWNER");

// ---------------------------------------------------------------------------
// C. Mapping + category grouping
// ---------------------------------------------------------------------------
const NOW = Date.parse("2026-11-14T12:00:00Z");
function row(id, over = {}) {
  return {
    id, type: "ENQUIRY_NEW", category: "PROPERTIES", audience: "OWNER",
    title: `T${id}`, body: `B${id}`, entity_type: "enquiry", entity_id: 100 + id,
    property_listing_id: 50, cover_image_url: null,
    target: { kind: "OWNER_LEAD", id: 100 + id }, is_read: false, read_at: null,
    created_at: new Date(NOW - id * 60000).toISOString(), ...over,
  };
}
const ui = core.toUiNotification(row(1, { cover_image_url: "https://x/c.jpg" }), NOW);
check("C1 server title/body/read state are shown as-is", ui.title === "T1" && ui.message === "B1" && ui.isRead === false);
check("C2 cover image is the server's cover (none -> null, no stock photo)", ui.image === "https://x/c.jpg" && core.toUiNotification(row(2), NOW).image === null);
check("C3 enquiry and lead events group under Properties",
  ["ENQUIRY_NEW", "ENQUIRY_MESSAGE", "ENQUIRY_REPLY", "LEAD_CONTACTED", "LEAD_CLOSED", "LISTING_VERIFIED"].every(
    (t) => core.toUiNotification(row(3, { type: t, category: "PROPERTIES" }), NOW).category === "Properties"));
check("C4 visit events group under Visits", core.toUiNotification(row(4, { type: "VISIT_RESCHEDULED", category: "VISITS" }), NOW).category === "Visits");
check("C5 SYSTEM (account) groups under Account", core.toUiNotification(row(5, { type: "ACCOUNT_REACTIVATED", category: "SYSTEM", audience: "ACCOUNT" }), NOW).category === "Account");
const odd = core.toUiNotification(row(6, { category: "PROMO" }), NOW);
check("C6 an unknown category gets no invented group (shown under All only)",
  odd.category === null && core.filterNotifications([odd], "All").length === 1 &&
  ["Properties", "Visits", "Account"].every((f) => core.filterNotifications([odd], f).length === 0));
check("C7 filter pills match backend categories", JSON.stringify(core.NOTIFICATION_FILTERS) === '["All","Properties","Visits","Account"]');
check("C8 a row without a usable id is dropped", core.toUiNotifications([{ id: null }, { id: "x" }, row(7)], NOW).length === 1);
check("C9 an unknown target kind becomes NONE", core.toUiNotification(row(8, { target: { kind: "ADMIN_PANEL", id: 1 } }), NOW).target.kind === "NONE");
const merged = core.mergeNotifications([core.toUiNotification(row(1), NOW), core.toUiNotification(row(2), NOW)],
  [core.toUiNotification(row(2, { is_read: true }), NOW), core.toUiNotification(row(3), NOW)]);
check("C10 merge: no duplicate ids, newest id first, newer copy wins",
  merged.map((n) => n.id).join(",") === "3,2,1" && merged.find((n) => n.id === 2).isRead === true);
check("C11 timestamps: explicit Z parsed as UTC; bare value treated as UTC",
  core.parseNotificationTime("2026-11-14T10:00:00Z") === Date.parse("2026-11-14T10:00:00Z") &&
  core.parseNotificationTime("2026-11-14T10:00:00") === Date.parse("2026-11-14T10:00:00Z") &&
  core.parseNotificationTime("garbage") === null);
check("C12 relative time labels", core.formatNotificationTime(NOW - 10000, NOW) === "Just now" &&
  core.formatNotificationTime(NOW - 5 * 60000, NOW) === "5 min ago" && core.formatNotificationTime(null, NOW) === "");
check("C13 next page after a delete re-reads the overlapping page", core.nextPageFor(20, 20) === 2 && core.nextPageFor(19, 20) === 1 && core.nextPageFor(0, 20) === 1);

// ---------------------------------------------------------------------------
// D. Navigation targets (backend target kinds only; never an unrelated screen)
// ---------------------------------------------------------------------------
const item = (kind, id, type = "X") => ({ type, target: { kind, id } });
const t1 = core.resolveNotificationTarget(item("OWNER_LEAD", 11), "OWNER", 1);
check("D1 owner lead -> load lead then OwnerLeadDetail", t1.action === "ownerLead" && t1.id === 11);
const t2 = core.resolveNotificationTarget(item("BUYER_ENQUIRY", 12), "BUYER", 1);
check("D2 buyer enquiry -> Activity messages tab focused on that enquiry",
  t2.action === "navigate" && t2.route === "Activity" && t2.params.initialTab === "messages" && t2.params.enquiryId === 12);
const t3 = core.resolveNotificationTarget(item("BUYER_VISIT", 13), "BUYER", 1);
check("D3 buyer visit -> Activity visits tab focused on that visit",
  t3.action === "navigate" && t3.route === "Activity" && t3.params.initialTab === "visits" && t3.params.visitId === 13);
const t4 = core.resolveNotificationTarget(item("OWNER_VISIT", 14), "OWNER", 1);
check("D4 owner visit -> verify that visit, then the owner visits list (no single-visit screen exists)", t4.action === "ownerVisit" && t4.id === 14);
const t5 = core.resolveNotificationTarget(item("OWNER_LISTING", 15, "LISTING_REJECTED"), "OWNER", 1);
const t5b = core.resolveNotificationTarget(item("OWNER_LISTING", 15, "LISTING_VERIFIED"), "OWNER", 1);
check("D5 listing decision -> owner Properties (rejected opens the Rejected tab)",
  t5.action === "ownerListing" && t5.id === 15 && t5.initialTab === "Rejected" && t5b.initialTab === "All");
check("D6 account / NONE target opens nothing", core.resolveNotificationTarget(item("NONE", null), "BUYER").action === "none");
check("D7 missing id opens nothing", core.resolveNotificationTarget(item("OWNER_LEAD", null), "OWNER").action === "none");
check("D8 owner target outside owner mode -> wrongMode (no navigation)",
  core.resolveNotificationTarget(item("OWNER_LEAD", 1), "BUYER").action === "wrongMode");
check("D9 buyer target outside buyer/agent mode -> wrongMode",
  core.resolveNotificationTarget(item("BUYER_VISIT", 1), "OWNER").action === "wrongMode");
check("D10 unknown kind opens nothing", core.resolveNotificationTarget(item("SOMETHING", 1), "OWNER").action === "none");
check("D11 row action labels only for navigable targets",
  core.targetPromptFor(item("OWNER_LEAD", 1)) === "View enquiry" && core.targetPromptFor(item("BUYER_VISIT", 1)) === "View visit" &&
  core.targetPromptFor(item("OWNER_LISTING", 1)) === "View listing" && core.targetPromptFor(item("NONE", null)) === null);
const DEALER = core.audienceForRole("BROKER");
check("D12 Dealer mode opens owner-side leads and visits (no wrong-mode prompt)",
  core.resolveNotificationTarget(item("OWNER_LEAD", 21), DEALER).action === "ownerLead" &&
  core.resolveNotificationTarget(item("OWNER_LEAD", 21), DEALER).id === 21 &&
  core.resolveNotificationTarget(item("OWNER_VISIT", 22), DEALER).action === "ownerVisit");
const dl = core.resolveNotificationTarget(item("OWNER_LISTING", 23, "LISTING_REJECTED"), DEALER, 1);
check("D13 Owner listing notification -> OwnerNavigator Properties (Rejected tab)",
  dl.action === "ownerListing" && dl.navigator === "OwnerNavigator" && dl.initialTab === "Rejected" && dl.id === 23, dl);
const ol = core.resolveNotificationTarget(item("OWNER_LISTING", 24, "LISTING_VERIFIED"), "OWNER", 1);
check("D14 Owner listing notification still -> OwnerNavigator Properties (All tab)",
  ol.action === "ownerListing" && ol.navigator === "OwnerNavigator" && ol.initialTab === "All", ol);
check("D15 Dealer mode also opens its buyer-side (Sales Hub) enquiries and visits",
  core.resolveNotificationTarget(item("BUYER_ENQUIRY", 25), DEALER, 1).route === "Activity" &&
  core.resolveNotificationTarget(item("BUYER_VISIT", 26), DEALER, 1).params.visitId === 26);
check("D16 Buyer mode still refuses owner kinds; Owner mode still refuses buyer kinds",
  core.resolveNotificationTarget(item("OWNER_LISTING", 1), "BUYER").action === "wrongMode" &&
  core.resolveNotificationTarget(item("BUYER_ENQUIRY", 1), "OWNER").action === "wrongMode");

// ---------------------------------------------------------------------------
// E. Store with a scripted fake API
// ---------------------------------------------------------------------------
function makeApi() {
  const log = [];
  const pending = [];
  const audKey = (a) => (Array.isArray(a) ? a.join("+") : a);
  const unionRows = (a) => {
    const auds = Array.isArray(a) ? a : a ? [a] : Object.keys(api.data);
    const seen = new Set();
    return auds.flatMap((x) => api.data[x] || [])
      .filter((r) => (seen.has(r.id) ? false : seen.add(r.id)))
      .sort((x, y) => y.id - x.id);
  };
  const api = {
    log,
    pending,
    data: {}, // audience -> rows
    unread: {},
    failList: false,
    failRead: null, // kind
    failDelete: null,
    failReadAll: null,
    hold: false, // when true, list calls wait until released
    // Like the backend (M5): `audience` is one value or an array (repeated
    // query params); the answer is the de-duplicated newest-first union.
    // Calls are logged with the joined key ("OWNER", "BUYER+OWNER").
    fetchNotifications(opts) {
      log.push(["list", audKey(opts.audience), opts.page, opts.pageSize]);
      const run = () => {
        if (api.failList) throw Object.assign(new Error("x"), { kind: "offline", status: 0 });
        const rows = unionRows(opts.audience);
        const start = (opts.page - 1) * opts.pageSize;
        return {
          items: rows.slice(start, start + opts.pageSize),
          page: opts.page, page_size: opts.pageSize, total: rows.length,
          unread_count: rows.filter((r) => !r.is_read).length,
        };
      };
      if (api.hold) return new Promise((resolve, reject) => pending.push(() => { try { resolve(run()); } catch (e) { reject(e); } }));
      return Promise.resolve().then(run);
    },
    fetchNotificationUnreadCount(aud) {
      log.push(["unread", audKey(aud)]);
      const rows = unionRows(aud);
      return Promise.resolve({ unread_count: rows.filter((r) => !r.is_read).length });
    },
    markNotificationRead(id) {
      log.push(["read", id]);
      if (api.failRead) return Promise.reject(Object.assign(new Error("x"), { kind: api.failRead }));
      for (const rows of Object.values(api.data)) {
        const r = rows.find((x) => x.id === id);
        if (r) { r.is_read = true; return Promise.resolve({ ...r }); }
      }
      return Promise.reject(Object.assign(new Error("x"), { kind: "missing", status: 404 }));
    },
    markAllNotificationsRead(aud) {
      log.push(["readAll", audKey(aud)]);
      if (api.failReadAll) return Promise.reject(Object.assign(new Error("x"), { kind: api.failReadAll }));
      const rows = unionRows(aud);
      const updated = rows.filter((r) => !r.is_read).length;
      rows.forEach((r) => { r.is_read = true; });
      return Promise.resolve({ updated, unread_count: 0 });
    },
    deleteNotificationById(id) {
      log.push(["delete", id]);
      if (api.failDelete) return Promise.reject(Object.assign(new Error("x"), { kind: api.failDelete }));
      for (const k of Object.keys(api.data)) api.data[k] = api.data[k].filter((r) => r.id !== id);
      return Promise.resolve(null);
    },
    release() { while (pending.length) pending.shift()(); },
  };
  return api;
}
const rowsFor = (aud, ids, over = {}) => ids.map((id) => row(id, { audience: aud, ...over }));
const S = () => store.getNotificationsState();

// E0: honest start
check("E0 store starts empty with 0 unread and no session", S().items.length === 0 && S().unreadCount === 0 && S().sessionKey === null);
let api = makeApi();
store.__setNotificationsApiForTests(api);
await store.refreshNotifications();
await store.refreshUnreadCount({ force: true });
check("E1 logged out: nothing is fetched", api.log.length === 0);

// Owner session
api.data = { OWNER: rowsFor("OWNER", [5, 4, 3]), ACCOUNT: rowsFor("ACCOUNT", [6], { type: "ACCOUNT_REACTIVATED", category: "SYSTEM", target: { kind: "NONE", id: null } }) };
store.setNotificationSession({ userId: 1, audience: "OWNER" });
await tick(); await tick();
check("E2 owner session: unread fetched for OWNER + ACCOUNT", api.log.some((c) => c[0] === "unread" && c[1] === "OWNER") && api.log.some((c) => c[0] === "unread" && c[1] === "ACCOUNT"));
check("E3 badge = real server unread total (3 owner + 1 account)", S().unreadCount === 4, S().unreadCount);
const before = api.log.length;
store.setNotificationSession({ userId: 1, audience: "OWNER" });
await store.refreshUnreadCount();
check("E4 same session + fresh count: no repeated requests", api.log.length === before, api.log.slice(before));
await store.refreshNotifications({ mode: "initial" });
check("E5 list: owner rows + account rows, newest first, no duplicates", S().items.map((n) => n.id).join(",") === "6,5,4,3", S().items.map((n) => n.id));
check("E6 owner audience requested for owner mode (never BUYER)", api.log.filter((c) => c[0] === "list").every((c) => c[1] === "OWNER" || c[1] === "ACCOUNT"));

// mark read
let res = await store.markNotificationAsRead(5);
check("E7 mark-as-read updates the row and decrements unread", res.ok && S().items.find((n) => n.id === 5).isRead === true && S().unreadCount === 3);
res = await store.markNotificationAsRead(5);
check("E8 marking an already-read row makes no request", res.ok && api.log.filter((c) => c[0] === "read").length === 1);
api.failRead = "offline";
res = await store.markNotificationAsRead(4);
check("E9 failed mark-as-read leaves it unread and reports failure", !res.ok && S().items.find((n) => n.id === 4).isRead === false && S().unreadCount === 3);
api.failRead = null;
api.data.OWNER = api.data.OWNER.filter((r) => r.id !== 3); // deleted elsewhere
res = await store.markNotificationAsRead(3);
check("E10 mark-as-read 404 (gone server-side) removes the row", !res.ok && res.kind === "missing" && !S().items.some((n) => n.id === 3));

// delete
api.failDelete = "retry";
res = await store.deleteNotificationItem(4);
check("E11 failed delete keeps the row", !res.ok && S().items.some((n) => n.id === 4));
api.failDelete = null;
const unreadBeforeDelete = S().unreadCount;
res = await store.deleteNotificationItem(4);
check("E12 delete removes the row and its unread count", res.ok && !S().items.some((n) => n.id === 4) && S().unreadCount === unreadBeforeDelete - 1);

// mark all
api.failReadAll = "offline";
res = await store.markAllNotificationsAsRead();
check("E13 failed mark-all keeps rows unread", !res.ok && S().items.some((n) => !n.isRead));
api.failReadAll = null;
const readAllBefore = api.log.filter((c) => c[0] === "readAll").length;
res = await store.markAllNotificationsAsRead();
const readAllNow = api.log.filter((c) => c[0] === "readAll").slice(readAllBefore).map((c) => c[1]).sort().join(",");
// OWNER has no unread rows left here (5 read, 4 deleted, 3 gone), so only
// ACCOUNT needs a call: one call per source that still has unread rows.
check("E14 mark-all: every row read, unread 0, one call per source with unread (none for a fully-read source)",
  res.ok && S().items.every((n) => n.isRead) && S().unreadCount === 0 && readAllNow === "ACCOUNT", readAllNow);
const readAllCalls = api.log.filter((c) => c[0] === "readAll");
check("E15 read-all called per audience, never without one", readAllCalls.every((c) => c[1] === "OWNER" || c[1] === "ACCOUNT"));

// error + empty states
api.failList = true;
await store.refreshNotifications({ mode: "refresh" });
check("E16 refresh failure keeps the last rows and reports the error (no fake rows)", S().error && S().error.kind === "offline" && S().items.length > 0);
api.failList = false;

// logout
store.clearNotificationSession();
check("E17 logout clears rows, counts and session", S().items.length === 0 && S().unreadCount === 0 && S().sessionKey === null && !S().loaded);

// buyer session (empty)
api = makeApi();
store.__setNotificationsApiForTests(api);
api.data = { BUYER: [], ACCOUNT: [] };
store.setNotificationSession({ userId: 2, audience: "BUYER" });
await store.refreshNotifications({ mode: "initial" });
check("E18 empty list is an honest empty state (loaded, 0 items, no error)", S().loaded && S().items.length === 0 && !S().error && S().unreadCount === 0);
check("E19 buyer mode requests the BUYER audience", api.log.some((c) => c[0] === "list" && c[1] === "BUYER") && !api.log.some((c) => c[1] === "OWNER"));

// initial load failure
store.clearNotificationSession();
api.failList = true;
store.setNotificationSession({ userId: 2, audience: "BUYER" });
await store.refreshNotifications({ mode: "initial" });
check("E20 first-load failure: error state, no rows, not 'loaded'", S().error && S().items.length === 0 && !S().loaded && !S().loading);
api.failList = false;

// Dealer (BROKER -> BUYER+OWNER stream) + defence-in-depth filter: a row whose
// audience is outside the requested stream (here an ACCOUNT row slipped into
// the BUYER bucket) is never shown through the role stream.
store.clearNotificationSession();
api.data = { BUYER: [...rowsFor("BUYER", [9]), row(7, { audience: "ACCOUNT" })], OWNER: [row(8, { audience: "OWNER" })], ACCOUNT: [] };
const e21From = api.log.length; // only this session's calls
store.setNotificationSession({ userId: 3, audience: core.audienceForRole("BROKER") });
await store.refreshNotifications({ mode: "initial" });
check("E21 Dealer session shows its BUYER and OWNER rows; a row outside the stream is never shown", S().items.map((n) => n.id).join(",") === "9,8", S().items.map((n) => n.id));
const e21Lists = api.log.slice(e21From).filter((c) => c[0] === "list");
check("E21b Dealer role stream requested as one BUYER+OWNER union (+ ACCOUNT), never one audience alone",
  e21Lists.some((c) => c[1] === "BUYER+OWNER") && e21Lists.some((c) => c[1] === "ACCOUNT") &&
  e21Lists.every((c) => c[1] === "BUYER+OWNER" || c[1] === "ACCOUNT"), e21Lists);

// pagination + dedupe
store.clearNotificationSession();
const many = rowsFor("BUYER", Array.from({ length: 45 }, (_, i) => 200 - i));
api.data = { BUYER: many, ACCOUNT: rowsFor("ACCOUNT", [150], { category: "SYSTEM", type: "ACCOUNT_REACTIVATED", target: { kind: "NONE", id: null } }) };
store.setNotificationSession({ userId: 4, audience: "BUYER" });
await store.refreshNotifications({ mode: "initial" });
check("E22 first page: 20 role rows; an older ACCOUNT row waits for its place", S().items.length === 20 && S().hasMore && !S().items.some((n) => n.id === 150));
await store.loadMoreNotifications();
check("E23 load more appends page 2 (40 rows) with no duplicates", S().items.filter((n) => n.audience === "BUYER").length === 40 && new Set(S().items.map((n) => n.id)).size === S().items.length);
await store.deleteNotificationItem(190);
for (let i = 0; i < 5 && S().hasMore; i += 1) await store.loadMoreNotifications();
const buyerIds = S().items.filter((n) => n.audience === "BUYER").map((n) => n.id);
check("E24 after a delete, load more re-reads the overlap: all remaining 44 rows, none skipped, no duplicates",
  buyerIds.length === 44 && new Set(buyerIds).size === 44 && !S().hasMore, buyerIds.length);
check("E25 once everything is loaded the ACCOUNT row appears in date order", S().items.some((n) => n.id === 150));

// stale responses: account switch while a request is in flight
store.clearNotificationSession();
api = makeApi();
store.__setNotificationsApiForTests(api);
api.data = { OWNER: rowsFor("OWNER", [70, 71]), ACCOUNT: [] };
store.setNotificationSession({ userId: 10, audience: "OWNER" });
api.hold = true;
const oldReq = store.refreshNotifications({ mode: "initial" });
// account B signs in before account A's response arrives
store.clearNotificationSession();
api.data = { BUYER: rowsFor("BUYER", [80]), ACCOUNT: [] };
api.hold = false;
store.setNotificationSession({ userId: 11, audience: "BUYER" });
await store.refreshNotifications({ mode: "initial" });
api.data = { OWNER: rowsFor("OWNER", [70, 71]), ACCOUNT: [] }; // A's data, answered late
api.release();
await oldReq;
check("E26 a late response from the previous account never overwrites the new one",
  S().items.map((n) => n.id).join(",") === "80" && S().sessionKey === "11:BUYER", S().items.map((n) => n.id));

// stale response: role switch (same user) while in flight
api.data = { BUYER: rowsFor("BUYER", [90]), ACCOUNT: [] };
api.hold = true;
const buyerReq = store.refreshNotifications({ mode: "refresh" });
store.setNotificationSession({ userId: 11, audience: "OWNER" });
check("E27 role switch clears the previous audience's rows immediately", S().items.length === 0 && S().sessionKey === "11:OWNER");
api.release();
await buyerReq;
check("E28 the late BUYER response is dropped in OWNER mode", S().items.length === 0);
api.hold = false;
api.data.OWNER = rowsFor("OWNER", [91]);
await store.refreshNotifications({ mode: "initial" });
check("E29 the new mode fetches its own audience", S().items.map((n) => n.id).join(",") === "91");

// stale action result after logout
api.data = { OWNER: rowsFor("OWNER", [92]), ACCOUNT: [] };
await store.refreshNotifications({ mode: "refresh" });
const slowApi = makeApi();
slowApi.markNotificationRead = () => new Promise((r) => setTimeout(() => r({ ...row(92, { audience: "OWNER", is_read: true }) }), 5));
store.__setNotificationsApiForTests(slowApi);
const readReq = store.markNotificationAsRead(92);
store.clearNotificationSession();
const readRes = await readReq;
check("E30 a mark-read finishing after logout changes nothing", readRes.kind === "stale" && S().items.length === 0 && S().unreadCount === 0);

// late unread count after logout
const slowCount = makeApi();
slowCount.data = { BUYER: rowsFor("BUYER", [1, 2, 3]), ACCOUNT: [] };
let releaseCount;
slowCount.fetchNotificationUnreadCount = () => new Promise((r) => { releaseCount = () => r({ unread_count: 3 }); });
store.__setNotificationsApiForTests(slowCount);
store.setNotificationSession({ userId: 12, audience: "BUYER" });
store.clearNotificationSession();
releaseCount && releaseCount();
await tick(); await tick();
check("E31 a late unread count from a logged-out account never shows on the badge", S().unreadCount === 0);

// unread-count throttle
const countApi = makeApi();
countApi.data = { BUYER: rowsFor("BUYER", [1]), ACCOUNT: [] };
store.__setNotificationsApiForTests(countApi);
store.setNotificationSession({ userId: 13, audience: "BUYER" });
await tick(); await tick();
const n1 = countApi.log.filter((c) => c[0] === "unread").length;
await Promise.all([store.refreshUnreadCount(), store.refreshUnreadCount(), store.refreshUnreadCount()]);
check("E32 badge refreshes on focus reuse a fresh count (no request storm)", countApi.log.filter((c) => c[0] === "unread").length === n1);
await store.refreshUnreadCount({ force: true });
check("E33 a forced refresh does ask the server", countApi.log.filter((c) => c[0] === "unread").length > n1);
check("E34 compatibility accessors read the live store", store.getUnreadCount() === S().unreadCount && Array.isArray(store.getNotifications()));
store.clearNotificationSession();

// ---------------------------------------------------------------------------
// F. Wiring (source assertions for React files)
// ---------------------------------------------------------------------------
const authSrc = src("features/auth/context/AuthContext.js");
const logoutBody = authSrc.slice(authSrc.indexOf("const logout = useCallback"), authSrc.indexOf("const setPendingAction"));
const loginBody = authSrc.slice(authSrc.indexOf("const loginWithToken = useCallback"), authSrc.indexOf("const saveProfileName"));
check("F1 logout clears notifications synchronously, after dropping the token",
  logoutBody.includes("clearNotificationSession()") && logoutBody.indexOf("setAuthToken(null)") < logoutBody.indexOf("clearNotificationSession()"));
check("F2 login clears the previous account's notifications before the new token is set",
  loginBody.indexOf("clearNotificationSession()") > -1 && loginBody.indexOf("clearNotificationSession()") < loginBody.indexOf("setAuthToken(access_token)"));
check("F3 AppNavigator binds the store to the signed-in user + server role", src("shared/navigation/AppNavigator.js").includes("useNotificationSessionSync()"));
const hookSrc = src("shared/data/useNotifications.js");
check("F4 the audience comes from the server-confirmed role state (never the screen or a cached profile)",
  hookSrc.includes("notificationSessionFor(userId, roleState)") && hookSrc.includes("sessionVersion") && !/audienceForRole\(user\.role\)/.test(hookSrc));
const ownerHeaderSrc = src("features/owner/components/OwnerHeader.js");
check("F5 OwnerHeader no longer shows a placeholder count of 2", !/unreadCount\s*=\s*2/.test(ownerHeaderSrc) && ownerHeaderSrc.includes("useNotificationBadge()"));
check("F6 Buyer Home + brand header (owner/agent dashboards) use the live badge",
  src("features/buyer/screens/HomeScreen.js").includes("useNotificationBadge()") && src("shared/components/AppBrandHeader.js").includes("useNotificationBadge()"));
const screenSrc = src("features/buyer/screens/NotificationScreen.js");
check("F7 screen: no mock property lookup", !screenSrc.includes("ALL_PROPERTIES") && !screenSrc.includes("data/properties"));
check("F8 screen: live push preferences and permission enable action integrated",
  screenSrc.includes("usePushState") &&
  screenSrc.includes("updatePushPreferences") &&
  screenSrc.includes("registerCurrentPushDevice") &&
  !screenSrc.includes("Push alerts are not available yet"));
check("F9 screen: pull-to-refresh, load more, retry, error and empty states",
  screenSrc.includes("<RefreshControl") && screenSrc.includes("loadMoreNotifications") &&
  screenSrc.includes("Couldn't load notifications") && screenSrc.includes("No notifications yet"));
check("F10 screen: navigation only via resolveNotificationTarget (no backend-supplied routes)",
  screenSrc.includes("resolveNotificationTarget(item, state.audience)") && !/navigate\(item\./.test(screenSrc));
check("F11 screen: failed read/delete/mark-all are reported", screenSrc.includes("Couldn't mark the notification as read") &&
  screenSrc.includes("Couldn't delete the notification") && screenSrc.includes("Couldn't mark all notifications as read"));
const savedSrc = src("features/buyer/screens/SavedScreen.js");
check("F12 Activity opens a notified enquiry/visit only from the buyer's own rows",
  savedSrc.includes("enquiries.some((row) => Number(row?.id) === focusEnquiryId)") && savedSrc.includes("siteVisits.find((v) => Number(v?.id) === focusVisitId)"));

// ---------------------------------------------------------------------------
// G. Dealer mode (M5): combined BUYER+OWNER stream paging, badge, read state
// ---------------------------------------------------------------------------
{
  const dapi = makeApi();
  store.__setNotificationsApiForTests(dapi);
  store.clearNotificationSession();
  // 25 BUYER + 20 OWNER rows interleaved by id, plus 2 ACCOUNT notices.
  const buyerIds = Array.from({ length: 25 }, (_, i) => 500 - 2 * i);       // 500, 498, ... 452
  const ownerIds = Array.from({ length: 20 }, (_, i) => 499 - 2 * i);       // 499, 497, ... 461
  dapi.data = {
    BUYER: rowsFor("BUYER", buyerIds),
    OWNER: ownerIds.map((id) => row(id, { audience: "OWNER", is_read: id % 4 === 1 })),
    ACCOUNT: rowsFor("ACCOUNT", [600, 300], { category: "SYSTEM", type: "ACCOUNT_REACTIVATED", target: { kind: "NONE", id: null } }),
  };
  const unreadUnion = [...dapi.data.BUYER, ...dapi.data.OWNER].filter((r) => !r.is_read).length;
  store.setNotificationSession({ userId: 42, audience: core.audienceForRole("BROKER") });
  await tick(); await tick();
  check("G1 Dealer badge = BUYER+OWNER unread + ACCOUNT unread (one count per source)",
    S().unreadCount === unreadUnion + 2, { got: S().unreadCount, want: unreadUnion + 2 });
  check("G2 unread requested for the BUYER+OWNER stream and ACCOUNT only",
    dapi.log.filter((c) => c[0] === "unread").every((c) => c[1] === "BUYER+OWNER" || c[1] === "ACCOUNT"));
  await store.refreshNotifications({ mode: "initial" });
  const firstPage = S().items.filter((n) => n.audience !== "ACCOUNT").map((n) => n.id);
  check("G3 first page = newest 20 rows of the union, both audiences, newest first",
    firstPage.length === 20 && firstPage[0] === 500 && firstPage[1] === 499 &&
    new Set(S().items.filter((n) => n.audience !== "ACCOUNT").map((n) => n.audience)).size === 2, firstPage);
  check("G4 hasMore while the union total exceeds the loaded rows", S().hasMore === true);
  await store.loadMoreNotifications();
  await store.loadMoreNotifications();
  const all = S().items.map((n) => n.id);
  const union = [...buyerIds, ...ownerIds].sort((a, b) => b - a);
  check("G5 load-more pages the union to the end: every row exactly once, no gap",
    JSON.stringify(all.filter((id) => union.includes(id))) === JSON.stringify(union) && !S().hasMore, { got: all.length });
  check("G6 no duplicates anywhere (role stream + ACCOUNT)", new Set(all).size === all.length);
  check("G7 ACCOUNT notices still shown alongside the stream", all.includes(600) && all.includes(300));
  check("G8 load-more pages requested the union (page 2, 3), never one audience",
    dapi.log.filter((c) => c[0] === "list" && c[1] === "BUYER+OWNER").map((c) => c[2]).join(",") === "1,2,3");

  // Read one OWNER row: the stream's unread count drops by one.
  const ownerUnread = S().items.find((n) => n.audience === "OWNER" && !n.isRead);
  const beforeBadge = S().unreadCount;
  const r1 = await store.markNotificationAsRead(ownerUnread.id);
  check("G9 marking an OWNER row read in Dealer mode lowers the badge by one",
    r1.ok && S().unreadCount === beforeBadge - 1 && S().items.find((n) => n.id === ownerUnread.id).isRead);
  // Delete one unread BUYER row: totals and badge adjust on the right source.
  const buyerUnread = S().items.find((n) => n.audience === "BUYER" && !n.isRead);
  const badge2 = S().unreadCount;
  const d1 = await store.deleteNotificationItem(buyerUnread.id);
  check("G10 deleting an unread BUYER row in Dealer mode drops it and lowers the badge",
    d1.ok && !S().items.some((n) => n.id === buyerUnread.id) && S().unreadCount === badge2 - 1);
  // Mark all: one call for the stream, one for ACCOUNT; ACCOUNT untouched by the stream call.
  dapi.log.length = 0;
  const ra = await store.markAllNotificationsAsRead();
  const raCalls = dapi.log.filter((c) => c[0] === "readAll").map((c) => c[1]);
  check("G11 read-all in Dealer mode = one BUYER+OWNER call + one ACCOUNT call",
    ra.ok && JSON.stringify(raCalls.sort()) === '["ACCOUNT","BUYER+OWNER"]' && S().unreadCount === 0 &&
    S().items.every((n) => n.isRead), raCalls);

  // Role switch Dealer -> Owner: session rebuilt, rows cleared, OWNER-only stream.
  dapi.data.OWNER.forEach((r) => { r.is_read = false; });
  dapi.log.length = 0;
  store.setNotificationSession({ userId: 42, audience: core.audienceForRole("OWNER") });
  check("G12 switching Dealer -> Owner clears rows before any fetch", S().items.length === 0 && S().sessionKey === "42:OWNER");
  await store.refreshNotifications({ mode: "initial" });
  check("G13 Owner mode then shows only OWNER (+ ACCOUNT) rows",
    S().items.length > 0 && S().items.every((n) => n.audience === "OWNER" || n.audience === "ACCOUNT") &&
    dapi.log.filter((c) => c[0] === "list").every((c) => c[1] === "OWNER" || c[1] === "ACCOUNT"));

  // A slow Dealer response from the previous session never lands in the next one.
  const held = makeApi();
  held.data = { BUYER: rowsFor("BUYER", [900]), OWNER: [row(899, { audience: "OWNER" })], ACCOUNT: [] };
  held.hold = true;
  store.__setNotificationsApiForTests(held);
  store.setNotificationSession({ userId: 42, audience: core.audienceForRole("BROKER") });
  const pendingRefresh = store.refreshNotifications({ mode: "initial" });
  store.setNotificationSession({ userId: 77, audience: core.audienceForRole("BUYER") }); // account switch
  held.pending.splice(0).forEach((release) => release());
  await pendingRefresh;
  check("G14 stale Dealer response after an account switch is dropped",
    !S().items.some((n) => n.id === 900 || n.id === 899) && S().sessionKey === "77:BUYER", S().items.map((n) => n.id));
  store.clearNotificationSession();
  check("G15 logout clears every row and the badge", S().items.length === 0 && S().unreadCount === 0 && S().sessionKey === null);
  store.__setNotificationsApiForTests(null);
}
const screenSrc2 = src("features/buyer/screens/NotificationScreen.js");
check("G16 screen opens listings in the navigator the resolver chose (Dealer/Owner)",
  screenSrc2.includes("openOwnerListing(plan.id, plan.initialTab, plan.navigator)") &&
  screenSrc2.includes('navigation.navigate(navigator, { screen: "Properties", params: { initialTab } })'));

console.log(failures === 0 ? "\nall notification checks passed" : `\n${failures} notification check(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
