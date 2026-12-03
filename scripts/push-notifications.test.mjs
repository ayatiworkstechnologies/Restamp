// Push notifications integration & unit checks (Phase 7, mobile).
// Run with: node scripts/push-notifications.test.mjs  (plain node, no deps)
// Covers:
// - Backend API endpoints (/users/me/push, /preferences, /devices, DELETE)
// - Physical-device & permission checks
// - Duplicate registration prevention & token refresh
// - Preference persistence, restore, and honest error handling
// - Logout deactivation & account switching isolation
// - Foreground handling, tap deep-linking, and Buyer/Owner/Dealer mode isolation
// - Source & app.json config checks (noting mocked vs physical-device scope)
import { stageApiClient } from "./lib/stageRoleDeps.mjs";
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const src = (p) => readFileSync(join(SRC, p), "utf8");
const rootFile = (p) => readFileSync(join(ROOT, "..", p), "utf8");

const tmp = mkdtempSync(join(tmpdir(), "push-test-"));
const put = (name, text) => writeFileSync(join(tmp, name), text);
const rewrite = (text) =>
  text
    .replace(/from "\.\/client\.js"/g, 'from "./client.js"')
    .replace(/from "\.\.\/data\/pushCore\.js"/g, 'from "./pushCore.js"')
    .replace(/from "\.\.\/api\/push\.js"/g, 'from "./pushApi.js"')
    .replace(/from "\.\/notificationsCore\.js"/g, 'from "./notificationsCore.js"')
    .replace(/from "\.\/pushCore\.js"/g, 'from "./pushCore.js"');

stageApiClient(tmp);
put("notificationsCore.js", rewrite(src("shared/data/notificationsCore.js")));
put("pushCore.js", rewrite(src("shared/data/pushCore.js")));
put("pushApi.js", rewrite(src("shared/api/push.js")));
put("pushStore.js", rewrite(src("shared/data/pushStore.js")));
put("pushNavigation.js", rewrite(src("shared/data/pushNavigation.js")));

const imp = (f) => import(pathToFileURL(join(tmp, f)).href);
const client = await imp("client.js");
client.__setGetRetryDelayMs(0);
const core = await imp("pushCore.js");
const pushApi = await imp("pushApi.js");
const store = await imp("pushStore.js");
const navRunner = await imp("pushNavigation.js");

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

const VALID_TOKEN_A = "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaaaaa1]";
const VALID_TOKEN_B = "ExpoPushToken[bbbbbbbbbbbbbbbbbbbbbbbbb2]";

// ---------------------------------------------------------------------------
// 1. Token & Preference Core Validation
// ---------------------------------------------------------------------------
check("P1 valid Expo tokens accepted",
  core.isValidExpoPushToken(VALID_TOKEN_A) && core.isValidExpoPushToken(VALID_TOKEN_B));
check("P2 invalid tokens refused",
  !core.isValidExpoPushToken("fcm-raw-token") &&
  !core.isValidExpoPushToken("ExponentPushToken[short]") &&
  !core.isValidExpoPushToken(""));
check("P3 token masking matches backend prefix convention",
  core.maskExpoPushToken(VALID_TOKEN_A) === "ExponentPushToken[aa…aa1]");
check("P4 preference helpers compute all/any/toggle accurately",
  core.areAllPushPreferencesEnabled({ enquiries: true, visits: true, listings: true }) &&
  core.areAnyPushPreferencesEnabled({ enquiries: false, visits: true, listings: false }) &&
  !core.areAnyPushPreferencesEnabled({ enquiries: false, visits: false, listings: false }) &&
  JSON.stringify(core.toggleAllPushPreferences(false)) === '{"enquiries":false,"visits":false,"listings":false}');

// ---------------------------------------------------------------------------
// 2. HTTP Push API Client Contract
// ---------------------------------------------------------------------------
{
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    const path = String(url).replace(client.API_BASE_URL, "");
    calls.push({
      method: opts.method || "GET",
      path,
      auth: opts.headers && opts.headers.Authorization,
      body: opts.body ? JSON.parse(opts.body) : null,
    });
    if (path === "/users/me/push" && (opts.method || "GET") === "GET") {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          available: true,
          devices: [{ id: 17, platform: "android", status: "ACTIVE", token_prefix: core.maskExpoPushToken(VALID_TOKEN_A), registered_at: "2026-11-26T00:00:00Z", refreshed_at: "2026-11-26T00:00:00Z" }],
          preferences: { enquiries: true, visits: false, listings: true },
        }),
      };
    }
    if (path === "/users/me/push/devices" && opts.method === "POST") {
      return {
        ok: true,
        status: 201,
        json: async () => ({
          id: 17,
          platform: "android",
          status: "ACTIVE",
          token_prefix: core.maskExpoPushToken(VALID_TOKEN_A),
          registered_at: "2026-11-26T00:00:00Z",
          refreshed_at: "2026-11-26T00:00:00Z",
        }),
      };
    }
    if (path === "/users/me/push/preferences" && opts.method === "PUT") {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          available: true,
          devices: [],
          preferences: JSON.parse(opts.body),
        }),
      };
    }
    if (path === "/users/me/push/devices/17" && opts.method === "DELETE") {
      return { ok: true, status: 204, json: async () => null };
    }
    return { ok: false, status: 404, json: async () => ({ detail: "Not found" }) };
  };

  client.setAuthToken("jwt-user-1");
  const st = await pushApi.fetchPushStatus();
  check("A1 GET /users/me/push returns status and preferences",
    st.available === true && st.preferences.visits === false && calls.at(-1).path === "/users/me/push");

  const dev = await pushApi.registerPushDevice({
    token: VALID_TOKEN_A,
    platform: "android",
    appVersion: "1.0.0",
    deviceName: "Pixel 8",
  });
  check("A2 POST /users/me/push/devices sends exact schema",
    dev.id === 17 &&
    calls.at(-1).method === "POST" &&
    calls.at(-1).body.token === VALID_TOKEN_A &&
    calls.at(-1).body.platform === "android" &&
    calls.at(-1).body.app_version === "1.0.0" &&
    calls.at(-1).body.device_name === "Pixel 8");

  let threwBad = false;
  try { await pushApi.registerPushDevice({ token: "bad", platform: "web" }); } catch { threwBad = true; }
  check("A3 invalid token/platform rejected before hitting backend", threwBad);

  await pushApi.savePushPreferences({ enquiries: false, visits: true, listings: false });
  check("A4 PUT /users/me/push/preferences sends boolean triple",
    calls.at(-1).method === "PUT" &&
    calls.at(-1).body.enquiries === false &&
    calls.at(-1).body.visits === true &&
    calls.at(-1).body.listings === false);

  client.setAuthToken(null);
  await pushApi.deactivatePushDevice(17, "captured-logout-jwt");
  check("A5 DELETE /users/me/push/devices/{id} authenticates with captured logout token",
    calls.at(-1).method === "DELETE" &&
    calls.at(-1).path === "/users/me/push/devices/17" &&
    calls.at(-1).auth === "Bearer captured-logout-jwt");
}

// ---------------------------------------------------------------------------
// 3. Push Store: Device Detection, Permissions, Dedupe, Refresh, Logout & Switch
// ---------------------------------------------------------------------------
{
  const makeFakeApi = () => {
    const log = [];
    const serverState = {
      available: true,
      failPrefs: false,
      failRegister: false,
      nextId: 100,
      prefsByUser: {
        1: { enquiries: true, visits: false, listings: true },
        2: { enquiries: false, visits: true, listings: false },
      },
      devicesByToken: {},
      currentUser: 1,
    };
    const fakeApi = {
      log,
      serverState,
      async fetchPushStatus() {
        log.push(["get", serverState.currentUser]);
        const devs = Object.values(serverState.devicesByToken).filter((d) => d.userId === serverState.currentUser);
        return {
          available: serverState.available,
          devices: devs,
          preferences: serverState.prefsByUser[serverState.currentUser] || { enquiries: true, visits: true, listings: true },
        };
      },
      async registerPushDevice(payload) {
        log.push(["post", serverState.currentUser, payload.token, payload.platform]);
        if (serverState.failRegister) throw Object.assign(new Error("fail"), { kind: "offline", status: 0 });
        const existing = serverState.devicesByToken[payload.token];
        const row = {
          id: existing ? existing.id : ++serverState.nextId,
          userId: serverState.currentUser,
          platform: payload.platform,
          status: "ACTIVE",
          token_prefix: core.maskExpoPushToken(payload.token),
          registered_at: "2026-11-26T00:00:00Z",
          refreshed_at: "2026-11-26T00:00:00Z",
        };
        serverState.devicesByToken[payload.token] = row;
        return row;
      },
      async savePushPreferences(prefs) {
        log.push(["put", serverState.currentUser, prefs]);
        if (serverState.failPrefs) throw Object.assign(new Error("offline"), { kind: "offline", status: 0 });
        serverState.prefsByUser[serverState.currentUser] = { ...prefs };
        return fakeApi.fetchPushStatus();
      },
      async deactivatePushDevice(id, token) {
        log.push(["delete", id, token]);
        for (const row of Object.values(serverState.devicesByToken)) {
          if (row.id === id) row.status = "INACTIVE";
        }
        return null;
      },
    };
    return fakeApi;
  };

  const makeFakeRuntime = () => {
    const rt = {
      platform: "android",
      physical: true,
      permission: "undetermined",
      promptResult: "granted",
      token: VALID_TOKEN_A,
      channelCalls: 0,
      promptCalls: 0,
      getPlatform: () => rt.platform,
      isPhysicalDevice: async () => rt.physical,
      getProjectId: () => core.DEFAULT_EAS_PROJECT_ID,
      getDeviceMetadata: () => ({ appVersion: "1.0.0", deviceName: "TestPhone" }),
      setupAndroidChannel: async () => { rt.channelCalls += 1; },
      getPermissionStatus: async () => rt.permission,
      requestPermission: async () => {
        rt.promptCalls += 1;
        rt.permission = rt.promptResult;
        return rt.permission;
      },
      getExpoPushToken: async () => rt.token,
    };
    return rt;
  };

  const fakeApi = makeFakeApi();
  const fakeRt = makeFakeRuntime();
  store.__resetPushStoreForTests();
  store.__setPushApiForTests(fakeApi);
  store.__setPushRuntimeForTests(fakeRt);

  // Simulator skips token registration cleanly while restoring preferences
  fakeRt.physical = false;
  store.syncPushSession(1);
  const simRes = await store.registerCurrentPushDevice();
  check("S1 simulator skips push token generation and restores user prefs",
    simRes.reason === "simulator" &&
    store.getPushState().permissionStatus === "unavailable" &&
    store.getPushState().preferences.visits === false &&
    fakeApi.log.filter((c) => c[0] === "post").length === 0);

  // Permission denial skips registration cleanly without crashing or repeating prompt
  fakeRt.physical = true;
  fakeRt.permission = "undetermined";
  fakeRt.promptResult = "denied";
  store.__resetPushStoreForTests();
  store.__setPushApiForTests(fakeApi);
  store.__setPushRuntimeForTests(fakeRt);
  store.syncPushSession(1);
  const denyRes = await store.registerCurrentPushDevice();
  await store.registerCurrentPushDevice(); // second passive pass must not spam prompt
  check("S2 denied permission stops token registration and avoids repeated passive prompts",
    denyRes.reason === "permission_denied" &&
    store.getPushState().permissionStatus === "denied" &&
    !store.getPushState().registered &&
    fakeRt.promptCalls === 1);

  // Permission granted -> sets Android channel, obtains Expo token, registers once, dedupes repeats
  fakeRt.permission = "granted";
  fakeApi.log.length = 0;
  const okRes1 = await store.registerCurrentPushDevice();
  const okRes2 = await store.registerCurrentPushDevice();
  const postCalls = fakeApi.log.filter((c) => c[0] === "post");
  check("S3 permission granted sets Android channel, registers device, and prevents duplicate POSTs",
    okRes1.ok && okRes2.ok && okRes2.deduped === true &&
    fakeRt.channelCalls >= 1 && postCalls.length === 1 &&
    store.getPushState().registered && store.getPushState().deviceId === 101);

  // Token refresh registers rotated Expo token cleanly
  fakeRt.token = VALID_TOKEN_B;
  const refRes = await store.handlePushTokenRefresh();
  check("S4 token rotation re-registers refreshed Expo push token",
    refRes.ok &&
    fakeApi.log.filter((c) => c[0] === "post" && c[2] === VALID_TOKEN_B).length === 1);

  // Preference updates & failure honesty
  const prefOk = await store.updatePushPreferences({ enquiries: false });
  check("S5 preference update persists via backend and updates state",
    prefOk.ok && store.getPushState().preferences.enquiries === false);

  fakeApi.serverState.failPrefs = true;
  const prefFail = await store.updatePushPreferences({ enquiries: true });
  check("S6 failed preference update keeps server-confirmed value and surfaces honest error",
    !prefFail.ok && !!store.getPushState().error && store.getPushState().preferences.enquiries === false);
  fakeApi.serverState.failPrefs = false;

  // Logout deactivates ONLY signing-out user's device and clears local state synchronously
  const snap = store.preparePushLogout();
  check("S7 preparePushLogout resets store synchronously while returning active deviceId",
    snap && snap.userId === 1 && snap.deviceId === 102 &&
    store.getPushState().userId === null && !store.getPushState().registered);
  await store.deactivatePushForLogout(snap, "jwt-user-1");
  check("S8 logout deactivation calls DELETE on user 1's device with user 1 token",
    fakeApi.log.some((c) => c[0] === "delete" && c[1] === 102 && c[2] === "jwt-user-1") &&
    fakeApi.serverState.devicesByToken[VALID_TOKEN_B].status === "INACTIVE");

  // Account switch to user 2 restores user 2 prefs and re-registers physical device for user 2
  fakeApi.serverState.currentUser = 2;
  store.syncPushSession(2);
  await store.registerCurrentPushDevice();
  check("S9 account switch isolates preferences (user 2) and takes over physical token",
    store.getPushState().userId === 2 &&
    store.getPushState().preferences.enquiries === false &&
    store.getPushState().preferences.visits === true &&
    fakeApi.serverState.devicesByToken[VALID_TOKEN_B].userId === 2 &&
    fakeApi.serverState.devicesByToken[VALID_TOKEN_B].status === "ACTIVE");

  store.__setPushApiForTests(null);
  store.__setPushRuntimeForTests(null);
  store.__resetPushStoreForTests();
}

// ---------------------------------------------------------------------------
// 4. Push Tap Navigation & Role/Ownership Isolation
// ---------------------------------------------------------------------------
{
  const events = [];
  const deps = {
    navigate: (route, params) => events.push(["nav", route, params]),
    alert: (title, msg) => events.push(["alert", title, msg]),
    fetchOwnerLead: async (id) => (id === 44 ? { id: 44, title: "Verified Lead" } : (() => { throw Object.assign(new Error("404"), { kind: "missing" }); })()),
    fetchOwnerVisit: async (id) => (id === 55 ? { id: 55 } : (() => { throw Object.assign(new Error("404"), { kind: "missing" }); })()),
    fetchOwnerListing: async (id) => ({ id }),
  };

  // Buyer tapping BUYER_VISIT with visit_id -> Activity visits tab
  events.length = 0;
  await navRunner.navigateFromPushData({ target: "BUYER_VISIT", visit_id: 12 }, "BUYER", { ...deps, focusAt: 999 });
  check("N1 Buyer tap BUYER_VISIT navigates to Activity visits tab",
    events.some((e) => e[0] === "nav" && e[1] === "Activity" && e[2].initialTab === "visits" && e[2].visitId === 12));

  // Buyer tapping OWNER_LEAD -> wrongMode alert + Notifications inbox (role isolation)
  events.length = 0;
  await navRunner.navigateFromPushData({ target: "OWNER_LEAD", enquiry_id: 44 }, "BUYER", deps);
  check("N2 Buyer tapping OWNER_LEAD is blocked with wrongMode alert",
    events.some((e) => e[0] === "alert" && e[1].includes("Owner")) &&
    !events.some((e) => e[0] === "nav" && e[1] === "OwnerLeadDetail"));

  // Owner tapping OWNER_LEAD -> fetches owner lead (ownership verified) then opens OwnerLeadDetail
  events.length = 0;
  await navRunner.navigateFromPushData({ target: "OWNER_LEAD", enquiry_id: 44 }, "OWNER", deps);
  check("N3 Owner tapping OWNER_LEAD validates ownership and opens OwnerLeadDetail",
    events.some((e) => e[0] === "nav" && e[1] === "OwnerLeadDetail" && e[2].lead.id === 44));

  // Owner tapping deleted/foreign OWNER_LEAD -> alerts unavailable, does NOT open screen
  events.length = 0;
  await navRunner.navigateFromPushData({ target: "OWNER_LEAD", enquiry_id: 999 }, "OWNER", deps);
  check("N4 Owner tapping unauthorized/deleted lead shows alert and refuses screen",
    events.some((e) => e[0] === "alert" && e[1] === "Enquiry unavailable") &&
    !events.some((e) => e[0] === "nav" && e[1] === "OwnerLeadDetail"));

  // Dealer (BUYER+OWNER) can open both BUYER_ENQUIRY and OWNER_LISTING in OwnerNavigator
  events.length = 0;
  await navRunner.navigateFromPushData({ target: "BUYER_ENQUIRY", enquiry_id: 10 }, "BUYER+OWNER", { ...deps, focusAt: 777 });
  await navRunner.navigateFromPushData({ target: "OWNER_LISTING", property_listing_id: 88, type: "LISTING_REJECTED" }, "BUYER+OWNER", deps);
  check("N5 Dealer (BUYER+OWNER) opens both buyer-side and OwnerNavigator listing targets",
    events.some((e) => e[0] === "nav" && e[1] === "Activity" && e[2].enquiryId === 10) &&
    events.some((e) => e[0] === "nav" && e[1] === "OwnerNavigator" && e[2].params.initialTab === "Rejected"));

  // Non-reminder push with target only (no id) -> opens Notifications inbox safely
  events.length = 0;
  await navRunner.navigateFromPushData({ target: "OWNER_LEAD" }, "OWNER", deps);
  check("N6 push without entity id opens Notifications inbox rather than inventing an id",
    events.some((e) => e[0] === "nav" && e[1] === "Notifications"));

  // Notification response deduplication (cold start + listener)
  const sampleResp = {
    actionIdentifier: "default",
    notification: { request: { identifier: "notif-123", content: { data: { target: "OWNER_VISIT", visit_id: 55 } } } },
  };
  check("N7 response dedupe key ignores duplicate cold-start + listener triggers",
    core.notificationResponseKey(sampleResp) === "notif-123:default");
}

// ---------------------------------------------------------------------------
// 5. App Wiring & Native Configuration Source Checks
// ---------------------------------------------------------------------------
{
  const pkg = JSON.parse(rootFile("package.json"));
  const appJson = JSON.parse(rootFile("app.json"));
  const authSrc = src("features/auth/context/AuthContext.js");
  const navSrc = src("shared/navigation/AppNavigator.js");
  const appSrc = rootFile("App.js");
  const accountSrc = src("features/buyer/screens/AccountScreen.js");
  const hookSrc = src("shared/data/usePushNotifications.js");

  check("C1 expo-notifications and expo-device installed in package.json",
    !!pkg.dependencies["expo-notifications"] && !!pkg.dependencies["expo-device"]);

  const notifPlugin = (appJson.expo.plugins || []).find(
    (p) => p === "expo-notifications" || (Array.isArray(p) && p[0] === "expo-notifications")
  );
  check("C2 app.json configures expo-notifications plugin, POST_NOTIFICATIONS, and EAS projectId",
    !!notifPlugin &&
    appJson.expo.android.permissions.includes("android.permission.POST_NOTIFICATIONS") &&
    appJson.expo.extra?.eas?.projectId === core.DEFAULT_EAS_PROJECT_ID);

  check("C3 App.js and AppNavigator wire foreground handler and push lifecycle sync",
    appSrc.includes("installForegroundNotificationHandler()") &&
    navSrc.includes("usePushNotificationSync()"));

  check("C4 AuthContext deactivates push device on logout/switch and clears on 401",
    authSrc.includes("preparePushLogout()") &&
    authSrc.includes("deactivatePushForLogout(") &&
    authSrc.includes("clearPushSession()"));

  check("C5 AccountScreen Push Notifications switch connected to backend preference store",
    accountSrc.includes("updatePushPreferences") &&
    accountSrc.includes("usePushState") &&
    !accountSrc.includes("const [notificationsEnabled, setNotificationsEnabled] = useState(true)"));

  check("C6 usePushNotifications registers received, token, and state-driven response/cold-start listeners",
    hookSrc.includes("addNotificationReceivedListener") &&
    hookSrc.includes("addPushTokenListener") &&
    hookSrc.includes("addNotificationResponseReceivedListener") &&
    hookSrc.includes("getLastNotificationResponseAsync") &&
    hookSrc.includes("setPendingResponse") &&
    hookSrc.includes("[pendingResponse, isLoading, isAuthenticated, userId, roleState, navReady]") &&
    hookSrc.includes("setupAndroidChannel"));
}

console.log(failures === 0 ? "\nall push notification checks passed" : `\n${failures} push notification check(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
