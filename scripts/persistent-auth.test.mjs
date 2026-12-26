// Persistent authentication regression & lifecycle tests (plain Node, no deps).
// Run with: node scripts/persistent-auth.test.mjs
//
// Exercises the REAL modules:
// - src/features/auth/authPersistenceCore.js (key separation, expiry hint,
//   serialized writes, safe metadata updates across role switches, clear)
// - src/features/auth/session.js (createSessionLifecycle, resolveRestoredHomePlan,
//   planSessionNavigation, isAuthInvalidationError)
// - src/shared/api/client.js (single-flight 401 refresh + replay, /auth/me 401
//   handling, credential-endpoint exclusion, explicit Authorization snapshot safety)
// - src/shared/data/pushNavigation.js (push deep link navigation after restore)
// - Wiring checks across package.json, app.json, AuthContext, LoginScreen,
//   AppNavigator, authStorage, and usePushNotifications.
import { stageApiClient } from "./lib/stageRoleDeps.mjs";
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const src = (rel) => readFileSync(join(SRC, rel), "utf8");
const rootFile = (rel) => readFileSync(join(ROOT, "..", rel), "utf8");

const tmp = mkdtempSync(join(tmpdir(), "persistent-auth-test-"));
const put = (name, text) => writeFileSync(join(tmp, name), text);
const rewriteClient = (text) => text.replace(/from "[^"]*client\.js"/g, 'from "./client.js"');

stageApiClient(tmp);
copyFileSync(join(SRC, "features/auth/authPersistenceCore.js"), join(tmp, "authPersistenceCore.js"));
put("features.js", src("shared/constants/features.js"));
put(
  "session.js",
  src("features/auth/session.js").replace(/from "[^"]*constants\/features(\.js)?"/g, 'from "./features.js"')
);
put("authApi.js", rewriteClient(src("features/auth/api/auth.js")));
put(
  "pushNavigation.js",
  src("shared/data/pushNavigation.js").replace(/from "\.\/pushCore\.js"/g, 'from "./pushCore.js"')
);
put(
  "pushCore.js",
  src("shared/data/pushCore.js").replace(/from "\.\/notificationsCore\.js"/g, 'from "./notificationsCore.js"')
);
copyFileSync(join(SRC, "shared/data/notificationsCore.js"), join(tmp, "notificationsCore.js"));

const imp = (f) => import(pathToFileURL(join(tmp, f)).href);
const client = await imp("client.js");
client.__setGetRetryDelayMs(0);
const persistCore = await imp("authPersistenceCore.js");
const sessionMod = await imp("session.js");
const { DEALER_ENABLED } = await imp("features.js");
const authApi = await imp("authApi.js");
const pushNav = await imp("pushNavigation.js");

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

function makeFakeSecureStorage() {
  const store = new Map();
  return {
    store,
    adapter: {
      async getItem(k) {
        return store.has(k) ? store.get(k) : null;
      },
      async setItem(k, v) {
        store.set(k, String(v));
      },
      async removeItem(k) {
        store.delete(k);
      },
    },
  };
}

function makeJwtWithExp(expSeconds) {
  const b64url = (obj) =>
    Buffer.from(JSON.stringify(obj), "utf8")
      .toString("base64")
      .replace(/=/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
  return `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: "77006", exp: expSeconds })}.sig`;
}

// ---------------------------------------------------------------------------
// 1. Successful Login + Persistence Across Simulated App Restart
// ---------------------------------------------------------------------------
{
  const { store, adapter } = makeFakeSecureStorage();
  const persistence = persistCore.createAuthPersistence(async () => adapter);
  const accessToken = makeJwtWithExp(Math.floor(Date.now() / 1000) + 1800);

  await persistence.saveSession({
    accessToken,
    refreshToken: "rt-initial-123",
    expiresIn: 1800,
    user: {
      id: 77006,
      display_name: "Isaac Vineeth",
      role: "OWNER",
      providers: ["phone"],
      phone: "+919876543210",
      countryCode: "+91",
      name: "Isaac Vineeth",
      isProfileComplete: true,
      capabilities: { poster_type: "OWNER", owner: true, dealer: false, poster_plan_status: "ACTIVE" },
    },
    local: { phone: "+919876543210", countryCode: "+91" },
  });

  check(
    "P1 saveSession stores access token, refresh token, and compact metadata in separate keys",
    store.get(persistCore.AUTH_STORAGE_KEYS.ACCESS_TOKEN) === accessToken &&
      store.get(persistCore.AUTH_STORAGE_KEYS.REFRESH_TOKEN) === "rt-initial-123" &&
      Boolean(store.get(persistCore.AUTH_STORAGE_KEYS.SESSION_META)) &&
      !store.get(persistCore.AUTH_STORAGE_KEYS.SESSION_META).includes(accessToken) &&
      !store.get(persistCore.AUTH_STORAGE_KEYS.SESSION_META).includes("rt-initial-123")
  );

  // Simulate brand-new app process: in-memory token starts null, only SecureStore survives.
  let memoryToken = null;
  let recordedRole = null;
  let meFetchCalls = 0;
  const freshPersistence = persistCore.createAuthPersistence(async () => adapter);
  const lifecycle = sessionMod.createSessionLifecycle({
    loadSession: freshPersistence.loadSession,
    updateTokens: freshPersistence.updateTokens,
    updateSessionMeta: freshPersistence.updateSessionMeta,
    clearSession: freshPersistence.clearSession,
    fetchMe: async () => {
      meFetchCalls += 1;
      return {
        id: 77006,
        display_name: "Isaac Vineeth",
        email: "isaac@restamp.in",
        role: "OWNER",
        providers: ["phone"],
        is_admin: false,
        capabilities: { poster_type: "OWNER", owner: true, dealer: false, poster_plan_status: "ACTIVE" },
      };
    },
    refreshWithToken: async () => {
      throw new Error("should not refresh valid token");
    },
    setAuthToken: (t) => {
      memoryToken = t;
    },
    getAuthTokenSync: () => memoryToken,
    noteServerRole: (r) => {
      recordedRole = r;
    },
    clearNotificationSession: () => {},
    clearPushSession: () => {},
    invalidateBuyerMode: () => {},
    isTokenExpiringSoon: persistCore.isTokenExpiringSoon,
  });

  // Concurrent restore calls (e.g. StrictMode double-effect) must trigger only ONE /auth/me call.
  const [res1, res2] = await Promise.all([lifecycle.restoreSession(), lifecycle.restoreSession()]);
  check(
    "R1 app restart restores session cleanly with single-flight /auth/me (no duplicate request)",
    res1.authenticated === true &&
      res2 === res1 &&
      meFetchCalls === 1 &&
      memoryToken === accessToken &&
      recordedRole === "OWNER" &&
      res1.local?.phone === "+919876543210"
  );
}

// ---------------------------------------------------------------------------
// 2. Role Switching Does Not Corrupt Saved Tokens + Correct Role Restoration
// ---------------------------------------------------------------------------
{
  const { store, adapter } = makeFakeSecureStorage();
  const persistence = persistCore.createAuthPersistence(async () => adapter);
  const token = makeJwtWithExp(Math.floor(Date.now() / 1000) + 1800);
  await persistence.saveSession({
    accessToken: token,
    refreshToken: "rt-role-switch",
    expiresIn: 1800,
    user: { id: 101, role: "BUYER", capabilities: { poster_type: null, dealer: false } },
    local: { phone: "+919000000001", countryCode: "+91" },
  });

  await Promise.all([
    persistence.updateSessionMeta({ role: "OWNER" }),
    persistence.updateSessionMeta({ role: "BROKER", capabilities: { poster_type: "BROKER", dealer: true, poster_plan_status: "ACTIVE" } }),
  ]);
  const afterSwitch = await persistence.loadSession();
  check(
    "R2 rapid Buyer -> Owner -> Dealer role switches update metadata without touching stored tokens",
    afterSwitch.accessToken === token &&
      afterSwitch.refreshToken === "rt-role-switch" &&
      afterSwitch.meta.role === "BROKER"
  );

  // Logged-out metadata update cannot resurrect a cleared session
  await persistence.clearSession();
  const resAfterClear = await persistence.updateSessionMeta({ role: "OWNER" });
  check(
    "R3 updateSessionMeta is a safe no-op after session is cleared (no resurrection)",
    resAfterClear === null && store.size === 0
  );

  // Restored Home route per role (Buyer / Owner / Dealer)
  const buyerPlan = sessionMod.resolveRestoredHomePlan({ role: "BUYER" });
  const ownerPlan = sessionMod.resolveRestoredHomePlan({
    role: "OWNER",
    capabilities: { poster_type: "OWNER", owner: true, dealer: false },
  });
  const dealerPlan = sessionMod.resolveRestoredHomePlan({
    role: "BROKER",
    capabilities: { poster_type: "BROKER", dealer: true, poster_plan_status: "ACTIVE" },
  });
  const dealerWithOwnerPlan = sessionMod.resolveRestoredHomePlan({
    role: "BROKER",
    capabilities: { poster_type: "BROKER", owner: true, dealer: true, poster_plan_status: "ACTIVE" },
  });
  const ownerWithDealerPlan = sessionMod.resolveRestoredHomePlan({
    role: "OWNER",
    capabilities: { poster_type: "BROKER", owner: true, dealer: true, poster_plan_status: "ACTIVE" },
  });
  check(
    "R4 resolveRestoredHomePlan restores Buyer (MainTabs), Owner (OwnerNavigator Dashboard root), and Dealer (DealerNavigator / DealerUnavailable when disabled) without cross-role hijack",
    buyerPlan.route === "MainTabs" &&
      buyerPlan.initialState === undefined &&
      ownerPlan.route === "OwnerNavigator" &&
      ownerPlan.initialState.index === 0 &&
      ownerPlan.initialState.routes.length === 1 &&
      ownerPlan.initialState.routes[0].name === "OwnerNavigator" &&
      ownerPlan.initialState.routes[0].params.screen === "Dashboard" &&
      dealerPlan.route === "DealerNavigator" &&
      dealerPlan.initialState.index === 0 &&
      dealerPlan.initialState.routes[0].name === "DealerNavigator" &&
      (DEALER_ENABLED
        ? dealerPlan.initialState.routes[0].params?.screen === "Dashboard"
        : dealerPlan.initialState.routes[0].params === undefined) &&
      dealerWithOwnerPlan.route === "DealerNavigator" &&
      ownerWithDealerPlan.route === "OwnerNavigator"
  );
}

// ---------------------------------------------------------------------------
// 3. Access-Token Expiration + Single-Flight Refresh + Replay (client.js + lifecycle)
// ---------------------------------------------------------------------------
{
  const { adapter } = makeFakeSecureStorage();
  const persistence = persistCore.createAuthPersistence(async () => adapter);
  const expiredToken = makeJwtWithExp(Math.floor(Date.now() / 1000) - 120);
  const freshToken = makeJwtWithExp(Math.floor(Date.now() / 1000) + 1800);

  await persistence.saveSession({
    accessToken: expiredToken,
    refreshToken: "rt-valid-1",
    expiresIn: 1,
    user: { id: 88, role: "OWNER" },
    local: { phone: "+919888888888", countryCode: "+91" },
  });

  // 3a. Cold-start proactive refresh when stored access token is already expired
  let refreshCount = 0;
  let memoryToken = null;
  const lifecycle = sessionMod.createSessionLifecycle({
    loadSession: persistence.loadSession,
    updateTokens: persistence.updateTokens,
    updateSessionMeta: persistence.updateSessionMeta,
    clearSession: persistence.clearSession,
    fetchMe: async () => ({ id: 88, display_name: "Owner", role: "OWNER", providers: ["phone"] }),
    refreshWithToken: async (rt) => {
      refreshCount += 1;
      return rt === "rt-valid-1"
        ? { access_token: freshToken, refresh_token: "rt-rotated-2", expires_in: 1800, role: "OWNER" }
        : (() => {
            throw Object.assign(new Error("401"), { status: 401, kind: "login" });
          })();
    },
    setAuthToken: (t) => {
      memoryToken = t;
    },
    getAuthTokenSync: () => memoryToken,
    noteServerRole: () => {},
    isTokenExpiringSoon: persistCore.isTokenExpiringSoon,
  });

  const restored = await lifecycle.restoreSession();
  const storedAfterRefresh = await persistence.loadSession();
  check(
    "E1 expired access token with valid refresh token proactively refreshes and rotates on launch",
    restored.authenticated === true &&
      refreshCount === 1 &&
      memoryToken === freshToken &&
      storedAfterRefresh.accessToken === freshToken &&
      storedAfterRefresh.refreshToken === "rt-rotated-2"
  );

  // 3b. Active-session 401 in client.js: concurrent protected requests share ONE refresh and replay
  let apiRefreshCalls = 0;
  let unauthorizedCalls = 0;
  const realFetch = globalThis.fetch;
  client.setAuthToken("expired-jwt");
  client.setRefreshSessionHandler(async () => {
    apiRefreshCalls += 1;
    await new Promise((r) => setTimeout(r, 10));
    client.setAuthToken("refreshed-jwt");
    return { ok: true, accessToken: "refreshed-jwt" };
  });
  client.setUnauthorizedHandler(() => {
    unauthorizedCalls += 1;
  });

  const seenAuthHeaders = [];
  globalThis.fetch = async (url, opts = {}) => {
    const authHdr = opts.headers?.Authorization;
    seenAuthHeaders.push([String(url).replace(client.API_BASE_URL, ""), authHdr]);
    if (authHdr === "Bearer expired-jwt") {
      return { ok: false, status: 401, json: async () => ({ detail: "Token expired" }) };
    }
    if (authHdr === "Bearer refreshed-jwt") {
      return { ok: true, status: 200, json: async () => ({ ok: true, path: String(url) }) };
    }
    return { ok: false, status: 401, json: async () => ({ detail: "Unauthorized" }) };
  };

  const [rA, rB] = await Promise.all([client.apiGetAuth("/auth/me"), client.apiGetAuth("/owner/listings")]);
  check(
    "E2 concurrent 401s (including /auth/me) trigger single-flight refresh and replay cleanly without logging out",
    apiRefreshCalls === 1 &&
      unauthorizedCalls === 0 &&
      rA.ok === true &&
      rB.ok === true &&
      seenAuthHeaders.some(([p, h]) => p === "/auth/me" && h === "Bearer refreshed-jwt")
  );

  // 3c. Explicit Authorization header (captured logout push token) never triggers unauthorized for current user
  client.setAuthToken("current-user-jwt");
  await client.apiDelete("/users/me/push/devices/9", { Authorization: "Bearer old-user-expired-jwt" }).catch(() => {});
  check(
    "E3 401 on explicit Authorization snapshot request never invalidates the active session",
    unauthorizedCalls === 0 && client.getAuthTokenSync() === "current-user-jwt"
  );

  // 3d. Login OTP 401 never triggers refresh or session expiry
  await authApi.verifyOtp("+919876543210", "000000").catch(() => {});
  check(
    "E4 401 on /auth/otp/verify never triggers auto-refresh or unauthorized wipe",
    apiRefreshCalls === 1 && unauthorizedCalls === 0
  );

  globalThis.fetch = realFetch;
  client.setRefreshSessionHandler(null);
  client.setUnauthorizedHandler(null);
  client.setAuthToken(null);
}

// ---------------------------------------------------------------------------
// 4. Invalid / Revoked Session & Offline Resilience
// ---------------------------------------------------------------------------
{
  const { store, adapter } = makeFakeSecureStorage();
  const persistence = persistCore.createAuthPersistence(async () => adapter);
  await persistence.saveSession({
    accessToken: "stale-or-revoked-jwt",
    refreshToken: "revoked-rt",
    expiresIn: 1800,
    user: { id: 44, role: "BUYER" },
  });

  let memoryToken = "stale-or-revoked-jwt";
  let notifCleared = 0;
  let pushCleared = 0;
  let roleInvalidated = 0;
  const revokedLifecycle = sessionMod.createSessionLifecycle({
    loadSession: persistence.loadSession,
    updateTokens: persistence.updateTokens,
    updateSessionMeta: persistence.updateSessionMeta,
    clearSession: persistence.clearSession,
    fetchMe: async () => {
      throw Object.assign(new Error("401"), { status: 401, kind: "login" });
    },
    refreshWithToken: async () => {
      throw Object.assign(new Error("401"), { status: 401, kind: "login", detail: "Refresh token revoked" });
    },
    setAuthToken: (t) => {
      memoryToken = t;
    },
    getAuthTokenSync: () => memoryToken,
    noteServerRole: () => {},
    clearNotificationSession: () => {
      notifCleared += 1;
    },
    clearPushSession: () => {
      pushCleared += 1;
    },
    invalidateBuyerMode: () => {
      roleInvalidated += 1;
    },
    isTokenExpiringSoon: persistCore.isTokenExpiringSoon,
  });

  const revokedRes = await revokedLifecycle.restoreSession();
  check(
    "I1 revoked/invalid access+refresh session safely clears SecureStore, in-memory token, and caches",
    revokedRes.authenticated === false &&
      revokedRes.cleared === true &&
      memoryToken === null &&
      store.size === 0 &&
      notifCleared === 1 &&
      pushCleared === 1 &&
      roleInvalidated === 1
  );

  // Offline / timeout startup must NOT log out a valid persisted session
  const validJwt = makeJwtWithExp(Math.floor(Date.now() / 1000) + 1800);
  await persistence.saveSession({
    accessToken: validJwt,
    refreshToken: null,
    expiresIn: 1800,
    user: { id: 55, role: "OWNER", name: "Offline Owner", capabilities: { poster_type: "OWNER" } },
    local: { phone: "+919555555555", countryCode: "+91" },
  });
  let offlineRole = null;
  let offlineMem = null;
  const offlineLifecycle = sessionMod.createSessionLifecycle({
    loadSession: persistence.loadSession,
    updateTokens: persistence.updateTokens,
    updateSessionMeta: persistence.updateSessionMeta,
    clearSession: persistence.clearSession,
    fetchMe: async () => {
      throw Object.assign(new Error("offline"), { status: 0, kind: "offline" });
    },
    setAuthToken: (t) => {
      offlineMem = t;
    },
    getAuthTokenSync: () => offlineMem,
    noteServerRole: (r) => {
      offlineRole = r;
    },
    isTokenExpiringSoon: persistCore.isTokenExpiringSoon,
  });

  const offlineRes = await offlineLifecycle.restoreSession();
  check(
    "I2 offline/timeout launch preserves SecureStore session and restores cached user + role safely",
    offlineRes.authenticated === true &&
      offlineRes.offlineFallback === true &&
      offlineMem === validJwt &&
      offlineRole === "OWNER" &&
      store.get(persistCore.AUTH_STORAGE_KEYS.ACCESS_TOKEN) === validJwt
  );

  // Explicit logout cleanup removes tokens + metadata + revokes server session
  const logoutCalls = [];
  const realFetchLogout = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    logoutCalls.push([String(url).replace(client.API_BASE_URL, ""), opts.headers?.Authorization]);
    return { ok: true, status: 204, json: async () => null };
  };
  await authApi.logoutServerSession(validJwt);
  await persistence.clearSession();
  const afterLogout = await persistence.loadSession();
  const navPlan = sessionMod.planSessionNavigation({
    isLoading: false,
    isAuthenticated: false,
    wasAuthenticated: true,
    currentRouteName: "OwnerNavigator",
  });
  globalThis.fetch = realFetchLogout;
  check(
    "L1 explicit logout calls POST /auth/logout with token snapshot, clears SecureStore, and resets to Login",
    logoutCalls.some(([p, a]) => p === "/auth/logout" && a === `Bearer ${validJwt}`) &&
      afterLogout === null &&
      store.size === 0 &&
      navPlan.action === "reset" &&
      navPlan.route === "Login"
  );
}

// ---------------------------------------------------------------------------
// 5. Push Notification Navigation After Session Restoration
// ---------------------------------------------------------------------------
{
  const navEvents = [];
  const res = await pushNav.navigateFromPushData(
    { target: "OWNER_LEAD", enquiry_id: 91 },
    "OWNER",
    {
      navigate: (route, params) => navEvents.push([route, params]),
      alert: (t, m) => navEvents.push(["alert", t, m]),
      fetchOwnerLead: async (id) => ({ id, buyer_name: "Restored Buyer" }),
      fetchOwnerVisit: async () => null,
      fetchOwnerListing: async () => null,
    }
  );
  check(
    "N1 push tap navigation works cleanly after Owner session & role restoration",
    res.action === "ownerLead" &&
      navEvents.some(([route, params]) => route === "OwnerLeadDetail" && params?.lead?.id === 91)
  );
}

// ---------------------------------------------------------------------------
// 6. Source & Configuration Wiring Assertions
// ---------------------------------------------------------------------------
{
  const pkg = JSON.parse(rootFile("package.json"));
  const appJson = JSON.parse(rootFile("app.json"));
  const authCtx = src("features/auth/context/AuthContext.js");
  const authStorage = src("features/auth/authStorage.js");
  const loginSrc = src("features/auth/screens/LoginScreen.js");
  const navSrc = src("shared/navigation/AppNavigator.js");
  const pushHookSrc = src("shared/data/usePushNotifications.js");

  check(
    "W1 expo-secure-store installed and registered in app.json; AsyncStorage never used for auth",
    !!pkg.dependencies["expo-secure-store"] &&
      appJson.expo.plugins.includes("expo-secure-store") &&
      authStorage.includes('from "expo-secure-store"') &&
      !/async-storage/i.test(authStorage) &&
      !/async-storage/i.test(authCtx)
  );

  check(
    "W2 AuthContext restores from SecureStore on startup, saves on login, syncs role changes, and clears all auth state on logout & 401",
    authCtx.includes("createSessionLifecycle") &&
      authCtx.includes("saveAuthSession(") &&
      authCtx.includes("await clearAuthSession()") &&
      authCtx.includes("logoutServerSession(") &&
      authCtx.includes("setRefreshSessionHandler(") &&
      authCtx.includes("subscribeServerRole(") &&
      authCtx.includes("updateAuthSessionMeta(")
  );

  check(
    "W3 LoginScreen forwards optional refreshToken and expiresIn from verifyOtp",
    loginSrc.includes("refreshToken: tokenResp.refresh_token") &&
      loginSrc.includes("expiresIn: tokenResp.expires_in")
  );

  check(
    "W4 AppNavigator prevents Login/Home flicker while restoring and restores role initialState",
    navSrc.includes("if (isLoading)") &&
      navSrc.includes("resolveRestoredHomePlan") &&
      navSrc.includes("initialState={restoredInitialState}")
  );

  check(
    "W5 usePushNotifications clears pending cold-start notification if startup session is invalid/logged-out",
    pushHookSrc.includes("if (!isLoading && !isAuthenticated && pendingResponse)") &&
      pushHookSrc.includes("setPendingResponse(null)")
  );
}

console.log(failures === 0 ? "\nall persistent-auth checks passed" : `\n${failures} persistent-auth check(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
