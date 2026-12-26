// Regression tests: Hide Owner Home & Redirect Owner Login/Switch/Restore to Dashboard.
// Run with: node scripts/owner-hide-home.test.mjs
import { stageApiClient } from "./lib/stageRoleDeps.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { mkdtempSync, copyFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ROOT, "..", "src");
const readSrc = (rel) => fs.readFileSync(path.join(SRC, rel), "utf8");

const {
  buildRoleResetState,
  navigatorForRole,
  planRoleSwitchExecution,
  resolvePostLoginDecision,
} = await import("../src/features/auth/loginRouting.js");
const { resolveRestoredHomePlan } = await import("../src/features/auth/session.js");

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

// 1. Buyer login keeps Buyer Home (MainTabs)
{
  const decision = resolvePostLoginDecision({
    isProfileComplete: true,
    availableRoles: ["BUYER"],
    currentRole: "BUYER",
  });
  const resetState = buildRoleResetState("BUYER");
  const appNav = readSrc("shared/navigation/AppNavigator.js");
  check(
    "1. Login as Buyer lands on MainTabs (Buyer Home preserved)",
    decision.role === "BUYER" &&
      navigatorForRole("BUYER") === "MainTabs" &&
      resetState.index === 0 &&
      resetState.routes.length === 1 &&
      resetState.routes[0].name === "MainTabs" &&
      appNav.includes('<Tab.Screen name="Home" component={HomeScreen} />')
  );
}

// 2. Switching to Owner from Buyer or Dealer opens Owner Dashboard directly (no MainTabs in stack)
{
  const fromBuyer = planRoleSwitchExecution({
    selectedRole: "OWNER",
    currentRole: "BUYER",
    availableRoles: ["BUYER", "OWNER", "BROKER"],
  });
  const fromDealer = planRoleSwitchExecution({
    selectedRole: "OWNER",
    currentRole: "BROKER",
    availableRoles: ["BUYER", "OWNER", "BROKER"],
  });
  check(
    "2. Switch from Buyer or Dealer to Owner opens OwnerNavigator Dashboard at root index 0",
    fromBuyer.action === "switch" &&
      fromBuyer.navigator === "OwnerNavigator" &&
      fromBuyer.resetState.index === 0 &&
      fromBuyer.resetState.routes.length === 1 &&
      fromBuyer.resetState.routes[0].name === "OwnerNavigator" &&
      fromBuyer.resetState.routes[0].params.screen === "Dashboard" &&
      JSON.stringify(fromDealer.resetState) === JSON.stringify(fromBuyer.resetState)
  );
}

// 3. Direct Owner login opens Owner Dashboard
{
  const decision = resolvePostLoginDecision({
    isProfileComplete: true,
    availableRoles: ["OWNER"],
    currentRole: "OWNER",
  });
  const loginReset = buildRoleResetState(decision.role);
  const loginSrc = readSrc("features/auth/screens/LoginScreen.js");
  check(
    "3. Direct login as Owner resets straight to OwnerNavigator Dashboard",
    decision.step === "enter_app" &&
      decision.role === "OWNER" &&
      loginReset.index === 0 &&
      loginReset.routes.length === 1 &&
      loginReset.routes[0].name === "OwnerNavigator" &&
      loginReset.routes[0].params.screen === "Dashboard" &&
      loginSrc.includes("buildRoleResetState(role,")
  );
}

// 4. App reopen / restore as Owner restores Owner Dashboard directly
{
  const restored = resolveRestoredHomePlan({ role: "OWNER", capabilities: { owner: true } });
  const appNav = readSrc("shared/navigation/AppNavigator.js");
  check(
    "4. Reopen as Owner restores OwnerNavigator Dashboard cleanly without MainTabs",
    restored.mode === "owner" &&
      restored.route === "OwnerNavigator" &&
      restored.initialState.index === 0 &&
      restored.initialState.routes.length === 1 &&
      restored.initialState.routes[0].name === "OwnerNavigator" &&
      restored.initialState.routes[0].params.screen === "Dashboard" &&
      appNav.includes("resolveRestoredHomePlan(user, visitedRoles).initialState")
  );
}

// 5. Switch from Owner to Dealer lands on Dealer Dashboard & Dealer experience is untouched
{
  const toDealer = planRoleSwitchExecution({
    selectedRole: "BROKER",
    currentRole: "OWNER",
    availableRoles: ["OWNER", "BROKER"],
  });
  const dealerNav = readSrc("features/dealer/navigation/DealerNavigator.js");
  check(
    "5. Switch from Owner to Dealer opens DealerNavigator Dashboard and preserves Dealer Home/tabs",
    toDealer.action === "switch" &&
      toDealer.navigator === "DealerNavigator" &&
      toDealer.resetState.index === 0 &&
      toDealer.resetState.routes[0].name === "DealerNavigator" &&
      toDealer.resetState.routes[0].params.screen === "Dashboard" &&
      dealerNav.includes('name="HomeLink"') &&
      dealerNav.includes('initialRouteName="Dashboard"')
  );
}

// 6. Switch from Owner to Buyer opens Buyer Home (MainTabs)
{
  const toBuyer = planRoleSwitchExecution({
    selectedRole: "BUYER",
    currentRole: "OWNER",
    availableRoles: ["BUYER", "OWNER"],
  });
  const usersSrc = readSrc("shared/api/users.js");
  check(
    "6. Switch from Owner to Buyer resets to MainTabs (Buyer Home)",
    toBuyer.action === "switch" &&
      toBuyer.navigator === "MainTabs" &&
      toBuyer.resetState.index === 0 &&
      toBuyer.resetState.routes[0].name === "MainTabs" &&
      usersSrc.includes("enterBuyerFlow") &&
      usersSrc.includes('routes: [{ name: "MainTabs" }]')
  );
}

// 7. Owner tabs & screens are preserved
{
  const ownerNav = readSrc("features/owner/navigation/OwnerNavigator.js");
  const ownerProfile = readSrc("features/owner/screens/OwnerProfileScreen.js");
  const ownerDashboard = readSrc("features/owner/screens/OwnerDashboardScreen.js");
  const appNav = readSrc("shared/navigation/AppNavigator.js");
  check(
    "7. OwnerNavigator keeps Dashboard, Properties, Add, Leads, Profile while Owner Dashboard keeps Visits and Owner Profile/AppNavigator keep Notifications & Plans",
    ownerNav.includes('initialRouteName="Dashboard"') &&
      ownerNav.includes('<Tab.Screen name="Dashboard" component={OwnerDashboardScreen} />') &&
      ownerNav.includes('<Tab.Screen name="Properties" component={OwnerPropertiesScreen} />') &&
      ownerNav.includes('name="Add"') &&
      ownerNav.includes('<Tab.Screen name="Leads" component={OwnerLeadsScreen} />') &&
      ownerNav.includes('<Tab.Screen name="Profile" component={OwnerProfileScreen} />') &&
      ownerDashboard.includes('navigation.navigate("OwnerVisits")') &&
      ownerProfile.includes("Notifications") &&
      ownerProfile.includes("OwnerPlans") &&
      appNav.includes("OwnerPlans")
  );
}

// 8. Owner has zero Buyer Home paths & preserved HomeScreen.js in codebase
{
  const ownerNav = readSrc("features/owner/navigation/OwnerNavigator.js");
  const profileSrc = readSrc("features/buyer/screens/ProfileScreen.js");
  const paySuccessSrc = readSrc("features/owner/screens/OwnerPaymentSuccessScreen.js");
  const homeScreenExists = fs.existsSync(path.join(SRC, "features/buyer/screens/HomeScreen.js"));

  check(
    "8a. Owner Home tab shows the shared Home inside OwnerNavigator, without redirecting to MainTabs",
    homeScreenExists &&
      !ownerNav.includes("HomeLink") &&
      !ownerNav.includes("MainTabs") &&
      readSrc("features/owner/screens/OwnerHomeScreen.js").includes('modeRole: "owner"') &&
      ownerNav.includes('<Tab.Screen name="Home" component={OwnerHomeScreen} />')
  );

  check(
    "8b. Buyer Profile Switch-to-Owner & Payment Success route directly to Owner Dashboard",
    profileSrc.includes('enterOwnerFlow(nav, authForOwnerEntry, "Dashboard")') &&
      !profileSrc.includes('enterOwnerFlow(nav, authForOwnerEntry, "Profile")') &&
      paySuccessSrc.includes('{ name: "OwnerNavigator", params: { screen: "Dashboard" } }')
  );

  // Runtime test of enterOwnerFlow resetting root stack to OwnerNavigator without MainTabs
  const tmp = mkdtempSync(path.join(tmpdir(), "owner-hide-home-"));
  stageApiClient(tmp);
  writeFileSync(path.join(tmp, "features.js"), readSrc("shared/constants/features.js"));
  copyFileSync(path.join(SRC, "shared/api/roleSwitchCore.js"), join(tmp, "roleSwitchCore.js"));
  copyFileSync(path.join(SRC, "features/buyer/api/buyerModeCore.js"), join(tmp, "buyerModeCore.js"));
  writeFileSync(
    path.join(tmp, "loginRouting.js"),
    readSrc("features/auth/loginRouting.js").replace(
      /from "[^"]*constants\/features(\.js)?"/g,
      'from "./features.js"'
    )
  );
  writeFileSync(
    path.join(tmp, "buyerMode.js"),
    readSrc("features/buyer/api/buyerMode.js")
      .replace("./buyerModeCore.js", "./buyerModeCore.js")
      .replace('from "../../../shared/api/client.js"', 'from "./client.js"')
  );
  writeFileSync(path.join(tmp, "rn.js"), "export const Alert = { alert: () => {} };\n");
  writeFileSync(
    path.join(tmp, "users.js"),
    readSrc("shared/api/users.js")
      .replace('from "react-native"', 'from "./rn.js"')
      .replace('from "../../features/buyer/api/buyerMode.js"', 'from "./buyerMode.js"')
      .replace('from "../../features/auth/loginRouting.js"', 'from "./loginRouting.js"')
      .replace(/from "[^"]*constants\/features(\.js)?"/g, 'from "./features.js"')
  );

  const clientMod = await import(pathToFileURL(path.join(tmp, "client.js")).href);
  const usersMod = await import(pathToFileURL(path.join(tmp, "users.js")).href);
  const realFetch = globalThis.fetch;
  clientMod.setAuthToken("owner-switch-tok");
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ user_id: 7, role: "OWNER" }),
  });

  const resets = [];
  const navigates = [];
  const fakeNav = {
    reset: (s) => resets.push(s),
    navigate: (r, p) => navigates.push([r, p]),
  };
  const ok = await usersMod.enterOwnerFlow(
    fakeNav,
    { user: { id: 7, role: "BUYER" }, refreshMe: async () => ({ role: "OWNER" }) },
    "Dashboard"
  );
  globalThis.fetch = realFetch;
  clientMod.setAuthToken(null);

  check(
    "8c. enterOwnerFlow resets root stack to OwnerNavigator Dashboard with no MainTabs underneath",
    ok === true &&
      navigates.length === 0 &&
      resets.length === 1 &&
      resets[0].index === 0 &&
      resets[0].routes.length === 1 &&
      resets[0].routes[0].name === "OwnerNavigator" &&
      resets[0].routes[0].params.screen === "Dashboard"
  );
}

function join(...parts) {
  return path.join(...parts);
}

if (failures > 0) {
  console.log(`\n${failures} owner-hide-home check(s) FAILED`);
  process.exit(1);
}
console.log("\nall owner-hide-home checks passed");
