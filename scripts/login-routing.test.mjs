import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEALER_CANONICAL_NAVIGATOR,
  navigatorForRole,
  normalizeAvailableRoles,
  normalizeRoleCode,
  resolvePostLoginDecision,
  routeTargetForRole,
} from "../src/features/auth/loginRouting.js";
import { resolveRestoredHomePlan } from "../src/features/auth/session.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readSrc = (rel) => fs.readFileSync(path.join(root, "src", rel), "utf8");

// Role normalization
assert.equal(normalizeRoleCode("BUYER"), "BUYER");
assert.equal(normalizeRoleCode("OWNER"), "OWNER");
assert.equal(normalizeRoleCode("DEALER"), "BROKER");
assert.equal(normalizeRoleCode("BROKER"), "BROKER");

// Incomplete profile -> mandatory Step 3 registration (name + 1 initial role)
assert.deepEqual(
  resolvePostLoginDecision({ isProfileComplete: false, availableRoles: ["BUYER"], currentRole: "BUYER" }),
  { step: "complete_registration", roles: [] }
);

// Single available role -> direct to that role's app (no role selection screen)
assert.deepEqual(
  resolvePostLoginDecision({ isProfileComplete: true, availableRoles: ["BUYER"], currentRole: "BUYER" }),
  { step: "enter_app", roles: ["BUYER"], role: "BUYER", target: "buyer" }
);
assert.deepEqual(
  resolvePostLoginDecision({ isProfileComplete: true, availableRoles: ["OWNER"], currentRole: "OWNER" }),
  { step: "enter_app", roles: ["OWNER"], role: "OWNER", target: "owner" }
);
assert.deepEqual(
  resolvePostLoginDecision({ isProfileComplete: true, availableRoles: ["BROKER"], currentRole: "BROKER" }),
  { step: "enter_app", roles: ["BROKER"], role: "BROKER", target: "dealer" }
);

// Unpaid completed onboarding (0 available roles) -> direct to pending role's plan/payment
assert.deepEqual(
  resolvePostLoginDecision({
    isProfileComplete: true,
    availableRoles: [],
    currentRole: null,
    pendingRole: "OWNER",
  }),
  { step: "purchase_pending_role", roles: [], role: "OWNER", target: "owner" }
);

// Multi-role returning user -> direct to active (or first entitled) dashboard, never initial role selection
const bo = resolvePostLoginDecision({
  isProfileComplete: true,
  availableRoles: ["OWNER", "BUYER"],
  currentRole: "OWNER",
});
assert.equal(bo.step, "enter_app");
assert.deepEqual(bo.roles, ["BUYER", "OWNER"]);
assert.equal(bo.role, "OWNER");
assert.equal(bo.target, "owner");

const bd = resolvePostLoginDecision({
  isProfileComplete: true,
  availableRoles: ["BROKER", "BUYER"],
  currentRole: "BUYER",
});
assert.equal(bd.step, "enter_app");
assert.deepEqual(bd.roles, ["BUYER", "BROKER"]);
assert.equal(bd.role, "BUYER");

const od = resolvePostLoginDecision({
  isProfileComplete: true,
  availableRoles: ["BROKER", "OWNER"],
  currentRole: "BROKER",
});
assert.equal(od.step, "enter_app");
assert.deepEqual(od.roles, ["OWNER", "BROKER"]);
assert.equal(od.role, "BROKER");

const all = resolvePostLoginDecision({
  isProfileComplete: true,
  availableRoles: ["BROKER", "OWNER", "BUYER"],
  currentRole: "BUYER",
});
assert.equal(all.step, "enter_app");
assert.deepEqual(all.roles, ["BUYER", "OWNER", "BROKER"]);
assert.equal(all.role, "BUYER");

assert.equal(routeTargetForRole("BUYER"), "buyer");
assert.equal(routeTargetForRole("OWNER"), "owner");
assert.equal(routeTargetForRole("BROKER"), "dealer");
assert.equal(navigatorForRole("BUYER"), "MainTabs");
assert.equal(navigatorForRole("OWNER"), "OwnerNavigator");
assert.equal(navigatorForRole("BROKER"), "DealerNavigator");
assert.equal(navigatorForRole("DEALER"), "DealerNavigator");
assert.equal(DEALER_CANONICAL_NAVIGATOR, "DealerNavigator");
assert.deepEqual(normalizeAvailableRoles(["DEALER", "OWNER", "DEALER"]), ["OWNER", "BROKER"]);

// 1-5: Canonical Dealer landing screen for first-time registration, returning Dealer,
// Buyer+Dealer, Owner+Dealer, Buyer+Owner+Dealer, and session restore
const dealerRestore = resolveRestoredHomePlan({ role: "BROKER", capabilities: { owner: true, dealer: true } });
assert.equal(dealerRestore.mode, "dealer");
assert.equal(dealerRestore.route, "DealerNavigator");
assert.equal(dealerRestore.initialState.index, 0);
assert.equal(dealerRestore.initialState.routes[0].name, "DealerNavigator");
// While DEALER_ENABLED is false, DealerNavigator mounts DealerUnavailableScreen (no Dashboard params).
assert.equal(dealerRestore.initialState.routes[0].params, undefined);

// Buyer and Owner navigation remain unchanged even when coexisting with Dealer capabilities
const buyerRestore = resolveRestoredHomePlan({ role: "BUYER", capabilities: { dealer: true } });
assert.equal(buyerRestore.mode, "buyer");
assert.equal(buyerRestore.route, "MainTabs");

const ownerRestore = resolveRestoredHomePlan({ role: "OWNER", capabilities: { owner: true, dealer: true } });
assert.equal(ownerRestore.mode, "owner");
assert.equal(ownerRestore.route, "OwnerNavigator");

// 6-9: Verify canonical 5-tab DealerNavigator and complete removal of old combined Dealer UI
const dealerNavSrc = readSrc("features/dealer/navigation/DealerNavigator.js");
for (const tabName of ['"HomeLink"', '"Dashboard"', '"AreaProperties"', '"Leads"', '"Profile"']) {
  assert.ok(dealerNavSrc.includes(tabName), `DealerNavigator must keep tab ${tabName}`);
}
assert.ok(!dealerNavSrc.includes("OwnerPropertiesScreen"), "DealerNavigator must not mount OwnerPropertiesScreen");
assert.ok(!dealerNavSrc.includes("OwnerAddPropertyScreen"), "DealerNavigator must not mount OwnerAddPropertyScreen");
assert.ok(!dealerNavSrc.includes("hasOwnerPlan"), "DealerNavigator must not change tabs for Owner plans");
assert.ok(dealerNavSrc.includes('ensureRole(auth, "BROKER")'), "DealerNavigator must enforce BROKER/DEALER role");

const dealerPropsSrc = readSrc("features/dealer/screens/DealerPropertiesScreen.js");
const dealerLeadsSrc = readSrc("features/dealer/screens/DealerLeadsScreen.js");
const ownerDashSrc = readSrc("features/owner/screens/OwnerDashboardScreen.js");
const ownerProfSrc = readSrc("features/owner/screens/OwnerProfileScreen.js");

assert.ok(!dealerPropsSrc.includes("DealerSpaceTabs") && !dealerPropsSrc.includes("OwnerPropertiesScreen"));
assert.ok(!dealerLeadsSrc.includes("DealerSpaceTabs") && !dealerLeadsSrc.includes("OwnerLeadsScreen"));
assert.ok(!ownerDashSrc.includes("DealerSpaceTabs"), "OwnerDashboardScreen must not render DealerSpaceTabs");
assert.ok(!ownerDashSrc.includes("Your Areas"), "OwnerDashboardScreen must not render Your Areas");
assert.ok(!ownerProfSrc.includes("Add Owner Plan (My Properties)") && !ownerProfSrc.includes("Sales Hub"));

// Canonical Dealer entry points across login, menu, profile, memberships, payment success & header
const usersApiSrc = readSrc("shared/api/users.js");
assert.ok(usersApiSrc.includes('export const DEALER_NAVIGATOR_ROUTE = "DealerNavigator"'));
assert.ok(usersApiSrc.includes('await ensureRole(auth, "BROKER")'));

const paySuccessSrc = readSrc("features/owner/screens/OwnerPaymentSuccessScreen.js");
assert.ok(paySuccessSrc.includes("enterDealerFlow(navigation, auth"));
assert.ok(!paySuccessSrc.includes('returnTo === "dealer"'));

const loginSrc = readSrc("features/auth/screens/LoginScreen.js");
assert.ok(loginSrc.includes("navigatorForRole"));
assert.ok(!loginSrc.includes('"AgentNavigator"'));

const menuSrc = readSrc("features/buyer/screens/MenuScreen.js");
assert.ok(menuSrc.includes("enterDealerFlow(") && !menuSrc.includes('"AgentNavigator"'));

const appNavSrc = readSrc("shared/navigation/AppNavigator.js");
assert.ok(appNavSrc.includes('name="DealerNavigator"'));
assert.ok(appNavSrc.includes("DEALER_ENABLED ? GuardedDealerNavigator : DealerUnavailableScreen"));
assert.ok(appNavSrc.includes('name="DealerPurchasedLocations"'));
assert.ok(appNavSrc.includes("DEALER_ENABLED ? GuardedDealerPurchasedLocations : DealerUnavailableScreen"));
assert.ok(appNavSrc.includes('<Stack.Screen name="AgentNavigator" component={GuardedDealerNavigator} />'));

console.log("login-routing.test.mjs: all assertions passed");
