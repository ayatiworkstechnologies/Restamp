// Regression tests for shared Switch Account role-switching across Buyer, Owner & Dealer.
// Run with: node scripts/switch-account-role.test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  ROLE_OPTION_META,
  buildRoleResetState,
  planRoleSwitchExecution,
  reconcileSwitchAccountSelection,
  resolveRoleBadgeKey,
  resolveSwitchAccountState,
} from "../src/features/auth/loginRouting.js";
import * as persistCore from "../src/features/auth/authPersistenceCore.js";
import { stageRoleDeps , stageApiClient } from "./lib/stageRoleDeps.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const readSrc = (rel) => readFileSync(join(ROOT, "src", rel), "utf8");

// Stage real client.js + users.js + roleSwitchCore.js + loginRouting.js in tmp dir
const tmp = mkdtempSync(join(tmpdir(), "switch-account-test-"));
writeFileSync(join(tmp, "package.json"), '{"type":"module"}');
stageApiClient(tmp);
stageRoleDeps(tmp);

const client = await import(pathToFileURL(join(tmp, "client.js")).href);
const usersApi = await import(pathToFileURL(join(tmp, "users.js")).href);
const buyerMode = await import(pathToFileURL(join(tmp, "buyerMode.js")).href);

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

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

// 1-5 & 8-9: Available role detection & current role highlighting for all 5 combinations
const buyerOnly = resolveSwitchAccountState({ role: "BUYER", available_roles: ["BUYER"] });
check(
  "1. Buyer-only account exposes ONLY BUYER with BUYER highlighted",
  JSON.stringify(buyerOnly.availableRoles) === JSON.stringify(["BUYER"]) &&
    buyerOnly.currentRole === "BUYER" &&
    buyerOnly.defaultRole === "BUYER" &&
    buyerOnly.hasAlternatives === false
);

const buyerOwner = resolveSwitchAccountState({ role: "BUYER", available_roles: ["OWNER", "BUYER"] });
check(
  "2. Buyer + Owner account exposes ONLY BUYER & OWNER (never BROKER)",
  JSON.stringify(buyerOwner.availableRoles) === JSON.stringify(["BUYER", "OWNER"]) &&
    buyerOwner.currentRole === "BUYER" &&
    buyerOwner.defaultRole === "BUYER" &&
    buyerOwner.hasAlternatives === true
);

const buyerDealer = resolveSwitchAccountState({ role: "BROKER", available_roles: ["BROKER", "BUYER"] });
check(
  "3. Buyer + Dealer account hides BROKER while DEALER_ENABLED is false and exposes ONLY BUYER (never OWNER)",
  JSON.stringify(buyerDealer.availableRoles) === JSON.stringify(["BUYER"]) &&
    buyerDealer.currentRole === "BROKER" &&
    buyerDealer.defaultRole === "BUYER" &&
    buyerDealer.hasAlternatives === false
);

const ownerDealer = resolveSwitchAccountState({ role: "OWNER", available_roles: ["BROKER", "OWNER"] });
check(
  "4. Owner + Dealer account hides BROKER while DEALER_ENABLED is false and exposes ONLY OWNER (no unpurchased BUYER)",
  JSON.stringify(ownerDealer.availableRoles) === JSON.stringify(["OWNER"]) &&
    ownerDealer.currentRole === "OWNER" &&
    ownerDealer.defaultRole === "OWNER" &&
    ownerDealer.hasAlternatives === false
);

const allThree = resolveSwitchAccountState({
  role: "OWNER",
  available_roles: ["BROKER", "BUYER", "OWNER"],
});
check(
  "5. Buyer + Owner + Dealer account exposes ONLY BUYER & OWNER in canonical order with active role highlighted",
  JSON.stringify(allThree.availableRoles) === JSON.stringify(["BUYER", "OWNER"]) &&
    allThree.currentRole === "OWNER" &&
    allThree.defaultRole === "OWNER" &&
    allThree.hasAlternatives === true
);

// 15. Single-role users cannot switch to unavailable roles
const singleBlocked = planRoleSwitchExecution({
  selectedRole: "OWNER",
  currentRole: "BUYER",
  availableRoles: ["BUYER"],
});
const ownerOnlyBlocked = planRoleSwitchExecution({
  selectedRole: "BROKER",
  currentRole: "OWNER",
  availableRoles: ["OWNER"],
});
check(
  "15. Single-role users are blocked from switching to unavailable roles",
  singleBlocked.action === "blocked" && ownerOnlyBlocked.action === "blocked"
);

// 16. Expired subscriptions do not remove role eligibility from user.available_roles
const expiredSubUser = resolveSwitchAccountState({
  role: "BUYER",
  available_roles: ["BUYER", "OWNER", "BROKER"],
  capabilities: { poster_plan_status: "INACTIVE", owner: true, dealer: true },
});
check(
  "16. Expired subscriptions preserve eligible BUYER & OWNER roles in Switch Account while hiding BROKER",
  JSON.stringify(expiredSubUser.availableRoles) === JSON.stringify(["BUYER", "OWNER"])
);

// Same-role Continue is a graceful no-op (no POST, no stack reset)
const sameRolePlan = planRoleSwitchExecution({
  selectedRole: "OWNER",
  currentRole: "OWNER",
  availableRoles: ["BUYER", "OWNER", "BROKER"],
});
check(
  "4b. Selecting current role plans noop_same_role (no POST or stack reset)",
  sameRolePlan.action === "noop_same_role" && sameRolePlan.role === "OWNER"
);

// 6-7: Profile UI changes across Buyer, Owner, and Dealer
const buyerProfSrc = readSrc("features/buyer/screens/ProfileScreen.js");
const ownerProfSrc = readSrc("features/owner/screens/OwnerProfileScreen.js");
const dealerProfSrc = readSrc("features/dealer/screens/DealerProfileScreen.js");
const switchScreenSrc = readSrc("features/auth/screens/SwitchAccountScreen.js");
const loginScreenSrc = readSrc("features/auth/screens/LoginScreen.js");
const appNavSrc = readSrc("shared/navigation/AppNavigator.js");
const roleViewSrc = readSrc("features/auth/components/RoleSelectionView.js");

const buyerSettingsIdx = buyerProfSrc.indexOf("SETTINGS & ACCOUNT");
const buyerSwitchIdx = buyerProfSrc.indexOf("Switch Account");
const buyerNotifIdx = buyerProfSrc.indexOf("Notifications", buyerSettingsIdx);

const ownerSettingsIdx = ownerProfSrc.indexOf("SETTINGS & ACCOUNT");
const ownerSwitchIdx = ownerProfSrc.indexOf("Switch Account");
const ownerNotifIdx = ownerProfSrc.indexOf("Notifications", ownerSettingsIdx);

check(
  "6-7. Buyer, Owner, and Dealer Profiles have 'Switch Account' inside 'SETTINGS & ACCOUNT' above Notifications",
  !buyerProfSrc.includes("Phone Login / Switch Account") &&
    buyerSettingsIdx > 0 &&
    buyerSwitchIdx > buyerSettingsIdx &&
    buyerNotifIdx > buyerSwitchIdx &&
    buyerProfSrc.includes('nav.navigate("SwitchAccount")') &&
    ownerSettingsIdx > 0 &&
    ownerSwitchIdx > ownerSettingsIdx &&
    ownerNotifIdx > ownerSwitchIdx &&
    ownerProfSrc.includes('navigation.navigate("SwitchAccount")') &&
    dealerProfSrc.includes("OwnerProfileScreen")
);

check(
  "2 & 7b. SwitchAccountScreen uses RoleSelectionView while LoginScreen omits obsolete role picker",
  switchScreenSrc.includes('title="Switch Account"') &&
    switchScreenSrc.includes('subtitle="Which RESTAMP experience would you like to continue with?"') &&
    switchScreenSrc.includes("RoleSelectionView") &&
    !loginScreenSrc.includes("What brings you to RESTAMP?") &&
    !loginScreenSrc.includes('title="Choose how to continue"') &&
    ROLE_OPTION_META.BUYER.sub === "Browse listings, reveal contacts & manage favourites." &&
    ROLE_OPTION_META.OWNER.sub === "Post and manage your properties & enquiries." &&
    ROLE_OPTION_META.BROKER.sub === "Dealer dashboard, leads & location management." &&
    roleViewSrc.includes("ROLE_OPTION_META") &&
    appNavSrc.includes('<Stack.Screen name="SwitchAccount" component={GuardedSwitchAccount} />')
);

// 10-14: End-to-end role switching preserves JWT + refresh token, never calls OTP or logout,
// resets to target navigator initial screen, and works repeatedly Buyer -> Owner -> Dealer -> Buyer.
{
  const { adapter } = makeFakeSecureStorage();
  const persistence = persistCore.createAuthPersistence(async () => adapter);
  const accessToken = "jwt.header.payload.sig";
  const refreshToken = "rt-preserved-across-switches";

  await persistence.saveSession({
    accessToken,
    refreshToken,
    expiresIn: 1800,
    user: {
      id: 42,
      role: "BUYER",
      available_roles: ["BUYER", "OWNER", "BROKER"],
    },
    local: { phone: "+919999888877", countryCode: "+91" },
  });
  client.setAuthToken(accessToken);
  buyerMode.noteServerRole("BUYER");

  const apiCalls = [];
  let serverRole = "BUYER";
  global.fetch = async (url, options = {}) => {
    const u = String(url);
    const method = options.method || "GET";
    const body = options.body ? JSON.parse(options.body) : null;
    apiCalls.push({ url: u, method, body, auth: options.headers?.Authorization });
    if (u.endsWith("/users/me/role") && method === "POST") {
      serverRole = body.role;
      return new Response(JSON.stringify({ user_id: 42, role: serverRole }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (u.endsWith("/auth/me")) {
      return new Response(
        JSON.stringify({
          id: 42,
          role: serverRole,
          available_roles: ["BUYER", "OWNER", "BROKER"],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected API call: ${method} ${u}`);
  };

  const resetHistory = [];
  let goBackCount = 0;
  const fakeNav = {
    canGoBack: () => true,
    goBack: () => {
      goBackCount += 1;
    },
    reset: (state) => {
      resetHistory.push(state);
    },
  };

  const auth = {
    user: { id: 42, role: "BUYER", available_roles: ["BUYER", "OWNER", "BROKER"] },
    refreshMe: async () => {
      auth.user = { ...auth.user, role: serverRole };
      await persistence.updateSessionMeta({ role: serverRole });
      return auth.user;
    },
  };

  // Same role first -> noop, no POST, no reset
  const sameRes = await usersApi.switchAccountRole({
    navigation: fakeNav,
    auth,
    selectedRole: "BUYER",
    currentRole: auth.user.role,
    availableRoles: auth.user.available_roles,
  });
  check(
    "Same-role selection navigates back without POST or reset",
    sameRes.sameRole === true && goBackCount === 1 && apiCalls.length === 0 && resetHistory.length === 0
  );

  // Buyer -> Owner -> Dealer -> Buyer
  const r1 = await usersApi.switchAccountRole({
    navigation: fakeNav,
    auth,
    selectedRole: "OWNER",
    currentRole: auth.user.role,
    availableRoles: auth.user.available_roles,
  });
  const r2 = await usersApi.switchAccountRole({
    navigation: fakeNav,
    auth,
    selectedRole: "BROKER",
    currentRole: auth.user.role,
    availableRoles: auth.user.available_roles,
  });
  const r3 = await usersApi.switchAccountRole({
    navigation: fakeNav,
    auth,
    selectedRole: "BUYER",
    currentRole: auth.user.role,
    availableRoles: auth.user.available_roles,
  });

  const savedAfter = await persistence.loadSession();
  const hasOtpOrLogout = apiCalls.some(
    (c) => c.url.includes("/otp") || c.url.includes("/logout") || c.url.includes("/login")
  );
  const rolePosts = apiCalls.filter((c) => c.url.endsWith("/users/me/role")).map((c) => c.body.role);

  check(
    "10-14. Repeated Buyer -> Owner -> Dealer -> Buyer preserves tokens, avoids OTP/logout, and resets navigators cleanly",
    r1.switched &&
      r2.switched &&
      r3.switched &&
      JSON.stringify(rolePosts) === JSON.stringify(["OWNER", "BROKER", "BUYER"]) &&
      !hasOtpOrLogout &&
      client.getAuthTokenSync() === accessToken &&
      savedAfter.accessToken === accessToken &&
      savedAfter.refreshToken === refreshToken &&
      savedAfter.meta.role === "BUYER" &&
      JSON.stringify(resetHistory[0]) === JSON.stringify(buildRoleResetState("OWNER")) &&
      JSON.stringify(resetHistory[1]) === JSON.stringify(buildRoleResetState("BROKER")) &&
      JSON.stringify(resetHistory[2]) === JSON.stringify(buildRoleResetState("BUYER"))
  );

  // Unavailable role rejected without any API call
  const callsBeforeBlocked = apiCalls.length;
  const blockedRes = await usersApi.switchAccountRole({
    navigation: fakeNav,
    auth,
    selectedRole: "OWNER",
    currentRole: "BUYER",
    availableRoles: ["BUYER"],
  });
  check(
    "15b. switchAccountRole blocks unavailable role without issuing API call or resetting nav",
    blockedRes.switched === false &&
      blockedRes.reason === "unavailable_role" &&
      apiCalls.length === callsBeforeBlocked &&
      resetHistory.length === 3
  );

  assert.equal(resetHistory[0].index, 0);
  assert.equal(resetHistory[0].routes.length, 1);
  assert.equal(resetHistory[0].routes[0].name, "OwnerNavigator");
  assert.equal(resetHistory[0].routes[0].params.screen, "Dashboard");
  assert.equal(resetHistory[1].index, 0);
  assert.equal(resetHistory[1].routes.length, 1);
  assert.equal(resetHistory[1].routes[0].name, "DealerNavigator");
  assert.equal(resetHistory[1].routes[0].params.screen, "Dashboard");
  assert.equal(resetHistory[2].routes[0].name, "MainTabs");

  // Exact regression sequence:
  // Buyer -> Switch Account -> Owner -> Switch Account -> Buyer -> Switch Account -> Owner -> Dealer -> Buyer
  // Plus Switch Account stale-selection reconciliation & failure preservation.
  apiCalls.length = 0;
  resetHistory.length = 0;

  // Step A: Suppose Switch Account initially rendered while stale pre-refresh default was OWNER,
  // and refreshMe resolves active role = BUYER before user touches anything.
  const staleBeforeRefresh = reconcileSwitchAccountSelection({
    prevSelected: "OWNER",
    defaultRole: "BUYER",
    availableRoles: ["BUYER", "OWNER", "BROKER"],
    prevSyncedRole: "OWNER",
    userTouched: false,
  });
  check(
    "17. Switch Account never keeps stale OWNER selection when active role refreshes to BUYER",
    staleBeforeRefresh === "BUYER"
  );

  // Explicit user tap during current visit stays selected while active role stays unchanged
  const afterManualTap = reconcileSwitchAccountSelection({
    prevSelected: "OWNER",
    defaultRole: "BUYER",
    availableRoles: ["BUYER", "OWNER", "BROKER"],
    prevSyncedRole: "BUYER",
    userTouched: true,
  });
  check("18. Manual tap during active Switch Account visit selects target role", afterManualTap === "OWNER");

  // Step B: Switch BUYER -> OWNER, reopen Switch Account -> must select OWNER
  const swOwner1 = await usersApi.switchAccountRole({
    navigation: fakeNav,
    auth,
    selectedRole: afterManualTap,
    currentRole: resolveSwitchAccountState(auth.user).currentRole,
    availableRoles: resolveSwitchAccountState(auth.user).availableRoles,
  });
  const ownerScreenState = resolveSwitchAccountState(auth.user);
  const ownerHighlight = reconcileSwitchAccountSelection({
    prevSelected: "BUYER",
    defaultRole: ownerScreenState.defaultRole,
    availableRoles: ownerScreenState.availableRoles,
    prevSyncedRole: "BUYER",
    userTouched: false,
  });

  // Step C: Switch OWNER -> BUYER, reopen Switch Account -> must select BUYER (NOT OWNER)
  const swBuyer1 = await usersApi.switchAccountRole({
    navigation: fakeNav,
    auth,
    selectedRole: "BUYER",
    currentRole: ownerScreenState.currentRole,
    availableRoles: ownerScreenState.availableRoles,
  });
  const buyerScreenState = resolveSwitchAccountState(auth.user);
  const buyerHighlight = reconcileSwitchAccountSelection({
    prevSelected: "OWNER",
    defaultRole: buyerScreenState.defaultRole,
    availableRoles: buyerScreenState.availableRoles,
    prevSyncedRole: "OWNER",
    userTouched: false,
  });

  // Step D: Switch BUYER -> OWNER again, reopen Switch Account -> must select OWNER
  const swOwner2 = await usersApi.switchAccountRole({
    navigation: fakeNav,
    auth,
    selectedRole: "OWNER",
    currentRole: buyerScreenState.currentRole,
    availableRoles: buyerScreenState.availableRoles,
  });
  const owner2ScreenState = resolveSwitchAccountState(auth.user);
  const owner2Highlight = reconcileSwitchAccountSelection({
    prevSelected: "BUYER",
    defaultRole: owner2ScreenState.defaultRole,
    availableRoles: owner2ScreenState.availableRoles,
    prevSyncedRole: "BUYER",
    userTouched: false,
  });

  // Step E: Attempting OWNER -> BROKER while DEALER_ENABLED is false must be blocked without mutating active role
  const roleBeforeDealerAttempt = owner2ScreenState.currentRole;
  const swDealer = await usersApi.switchAccountRole({
    navigation: fakeNav,
    auth,
    selectedRole: "BROKER",
    currentRole: owner2ScreenState.currentRole,
    availableRoles: owner2ScreenState.availableRoles,
  });

  check(
    "19. Repeated sequence Buyer->Owner->Buyer->Owner updates Switch Account immediately and blocks BROKER while disabled",
    swOwner1.switched &&
      ownerHighlight === "OWNER" &&
      swBuyer1.switched &&
      buyerHighlight === "BUYER" &&
      swOwner2.switched &&
      owner2Highlight === "OWNER" &&
      swDealer.switched === false &&
      swDealer.reason === "unavailable_role" &&
      auth.user.role === roleBeforeDealerAttempt
  );

  // Step F: Failed switch preserves current active role & previous selection never fakes success
  const originalFetch = global.fetch;
  global.fetch = async (url, options = {}) => {
    if (String(url).endsWith("/users/me/role") && options.method === "POST") {
      return new Response(JSON.stringify({ detail: "Temporary failure" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
    return originalFetch(url, options);
  };
  const roleBeforeFail = auth.user.role;
  const resetLenBeforeFail = resetHistory.length;
  const failedSwitch = await usersApi.switchAccountRole({
    navigation: fakeNav,
    auth,
    selectedRole: "BUYER",
    currentRole: roleBeforeFail,
    availableRoles: auth.user.available_roles,
  });
  global.fetch = originalFetch;
  check(
    "20. Failed server switch preserves current active role and does not navigate",
    failedSwitch.switched === false &&
      auth.user.role === roleBeforeFail &&
      resetHistory.length === resetLenBeforeFail
  );
}

// 21-23: Header badge consistency & navigation role-sync guards
{
  const headerSrc = readSrc("shared/components/AppBrandHeader.js");
  const homeSrc = readSrc("features/buyer/screens/HomeScreen.js");
  const ownerDashSrc = readSrc("features/owner/screens/OwnerDashboardScreen.js");
  const ownerHeaderSrc = readSrc("features/owner/components/OwnerHeader.js");
  const ownerLeadsSrc = readSrc("features/owner/screens/OwnerLeadsScreen.js");
  const ownerPlansSrc = readSrc("features/owner/screens/OwnerPlansScreen.js");
  const ownerPaySuccessSrc = readSrc("features/owner/screens/OwnerPaymentSuccessScreen.js");
  const ownerNavSrc = readSrc("features/owner/navigation/OwnerNavigator.js");

  check(
    "21. Header RoleBadge supports Buyer, Owner, and Dealer pill styling consistently",
    resolveRoleBadgeKey("buyer") === "buyer" &&
      resolveRoleBadgeKey("BUYER") === "buyer" &&
      resolveRoleBadgeKey("owner") === "owner" &&
      resolveRoleBadgeKey("OWNER") === "owner" &&
      resolveRoleBadgeKey("dealer") === "dealer" &&
      resolveRoleBadgeKey("BROKER") === "dealer" &&
      resolveRoleBadgeKey(undefined) === null &&
      headerSrc.includes('buyer: { label: "Buyer"') &&
      headerSrc.includes('owner: { label: "Owner"') &&
      headerSrc.includes('dealer: { label: "Dealer"') &&
      homeSrc.includes('<RoleBadge role={modeRole || "buyer"} />') &&
      ownerDashSrc.includes('<AppBrandHeader currentRole={isDealer ? "dealer" : "owner"} />')
  );

  check(
    "22. SwitchAccountScreen focuses & reconciles active role without sticky stale defaults",
    switchScreenSrc.includes("reconcileSwitchAccountSelection") &&
      switchScreenSrc.includes('navigation?.addListener?.("focus"') &&
      switchScreenSrc.includes("userTouchedRef")
  );

  check(
    "23. Back/return transitions to MainTabs & OwnerNavigator sync backend active role cleanly without unfocused conflicts",
    appNavSrc.includes("syncBuyerRole") &&
      appNavSrc.includes('ensureRole(currentAuth, "BUYER")') &&
      appNavSrc.includes("navigation?.isFocused") &&
      ownerNavSrc.includes("syncOwnerRole") &&
      ownerNavSrc.includes('ensureRole(currentAuth, "OWNER")') &&
      ownerNavSrc.includes("navigation?.isFocused") &&
      ownerHeaderSrc.includes("enterBuyerFlow(navigation, auth)") &&
      ownerDashSrc.includes("enterBuyerFlow(navigation, auth)") &&
      ownerLeadsSrc.includes("enterBuyerFlow(navigation, auth)") &&
      ownerPlansSrc.includes("enterBuyerFlow(navigation, auth)") &&
      ownerPaySuccessSrc.includes("await enterBuyerFlow(navigation, auth)")
  );
}

console.log(failures ? `\n${failures} failure(s)` : "\nall switch-account-role checks passed");
process.exit(failures ? 1 : 0);
