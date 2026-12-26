/**
 * RESTAMP users API — role switching (P0 owner-property-posting fix).
 *
 * Backend contract (read-only, see backend app/routers/users.py):
 * - POST /users/me/role { role: "BUYER" | "OWNER" | "BROKER" } -> { user_id, role }
 * - GET  /users/me/role -> { user_id, role }
 *
 * Uses the existing authenticated client infrastructure (apiPost / apiGetAuth
 * in client.js), so the current Bearer token is preserved. Never touches the
 * token store and never logs the user out.
 */
import { Alert } from "react-native";
import { DEALER_ENABLED, DEALER_UNAVAILABLE_MESSAGE } from "../constants/features.js";
import { apiGetAuth, apiPost, getAuthTokenSync } from "./client.js";
import { createRoleGuard } from "./roleSwitchCore.js";
import { getRoleEpoch, invalidateBuyerMode, noteServerRoleIfCurrent } from "../../features/buyer/api/buyerMode.js";
import { planRoleSwitchExecution } from "../../features/auth/loginRouting.js";

/**
 * Update the authenticated user's role on the backend.
 *
 * The confirmed role is recorded for the buyer-mode guard (src/api/buyerMode.js)
 * so the next buyer action does not need an extra round trip and, more
 * importantly, so a switch away from BUYER is never mistaken for one.
 *
 * @param {"BUYER" | "OWNER" | "BROKER"} role
 * @returns {Promise<{user_id: number, role: string}>}
 */
export async function setMyRole(role) {
  const startEpoch = getRoleEpoch();
  let result;
  try {
    result = await apiPost("/users/me/role", { role });
  } catch (error) {
    // Failed or timed out: the switch may or may not have reached the server,
    // so the current role is no longer known. Role-dependent state (e.g. the
    // notification audience) waits for a fresh server answer instead of
    // continuing with the pre-switch role.
    invalidateBuyerMode();
    throw error;
  }
  // Recorded only if nothing invalidated the role meanwhile (logout, a new
  // login, a timed-out switch): a late answer never overrides newer state.
  noteServerRoleIfCurrent(result && result.role ? result.role : role, startEpoch);
  return result;
}

/**
 * Fetch the authenticated user's current backend role.
 * @returns {Promise<{user_id: number, role: string}>}
 */
export async function fetchMyRole() {
  return apiGetAuth("/users/me/role");
}

const roleGuard = createRoleGuard({
  setMyRole,
  getToken: getAuthTokenSync,
});

/**
 * Ensure the backend holds the given role before entering a role-gated flow.
 *
 * Roles are mutually exclusive server-side (single user_current_role row):
 * switching to OWNER drops BUYER access and vice versa, so every direction
 * must go through this helper — there are no one-way doors.
 *
 * Concurrent taps share one POST for the same target role. A caller asking
 * for a different role waits for the active switch and then performs a fresh
 * server-side switch rather than trusting a stale auth snapshot. Timeouts and
 * failures reject, so callers never navigate on an unconfirmed role.
 *
 * @param {object} auth - the value returned by useAuth() ({ user, refreshMe })
 * @param {"BUYER" | "OWNER"} role
 * @returns {Promise<{ already: boolean }>}
 */
export async function ensureRole(auth, role) {
  try {
    return await roleGuard.ensureRole(auth, role);
  } catch (error) {
    // A timed-out switch leaves the server's role uncertain (the POST may
    // still land): drop the confirmed role until the server is asked again.
    if (error && error.kind === "timeout") invalidateBuyerMode();
    throw error;
  }
}

/**
 * Ensure the backend role is OWNER before entering any Owner flow.
 *
 * @param {object} auth - the value returned by useAuth() ({ user, refreshMe })
 * @returns {Promise<{ alreadyOwner: boolean }>}
 */
export async function ensureOwnerRole(auth) {
  const { already } = await ensureRole(auth, "OWNER");
  return { alreadyOwner: already };
}

function roleSwitchErrorMessage(e, role) {
  const mode = role === "BUYER" ? "Buyer mode" : role === "BROKER" ? "Dealer mode" : "Owner mode";
  if (!e) return `Could not switch to ${mode}. Please try again.`;
  if (e.kind === "offline") {
    return "No connection. Make sure the backend is running and reachable, then try again.";
  }
  if (e.kind === "login" || e.status === 401) {
    return role === "BUYER"
      ? "Your session has expired. Please log in again."
      : "Your session has expired. Please log in again, then try posting your property.";
  }
  if (e.kind === "denied" || e.status === 403) {
    return "This account is not allowed to switch roles. Please contact support.";
  }
  if (e.kind === "timeout") {
    return "The server did not confirm the role change. Please try again.";
  }
  if (e.kind === "role-unconfirmed") {
    return "The server did not confirm the role change. Please try again.";
  }
  if (e.kind === "validation" || e.status === 400 || e.status === 422) {
    return "The server rejected the role change. Please update the app and try again.";
  }
  return `Could not switch to ${mode}. Please try again.`;
}

/**
 * Single reusable Owner entry point for ALL buyer->owner transitions:
 * Home "Post your Property", Profile "Switch to Post Property", Menu Owner
 * entries, and the Owner header pill.
 *
 * Flow: ensure backend role is OWNER first (real POST, token preserved),
 * and ONLY then navigate into OwnerNavigator. On failure, stays put and
 * shows a clean error — never logs out, never touches OTP state.
 *
 * @param {object} navigation - React Navigation object
 * @param {object} auth - the value returned by useAuth()
 * @param {"Add" | "Dashboard" | "Properties" | "Leads" | "Profile"} ownerScreen
 * @param {object} ownerParams - params forwarded to the OwnerNavigator screen
 * @returns {Promise<boolean>} true when navigation happened
 */
export async function enterOwnerFlow(navigation, auth, ownerScreen = "Dashboard", ownerParams) {
  try {
    await ensureOwnerRole(auth);
  } catch (e) {
    Alert.alert("Could not open Owner mode", roleSwitchErrorMessage(e, "OWNER"));
    return false;
  }
  const resolvedParams =
    ownerScreen === "Add" && !ownerParams
      ? {
          mode: "create",
          resetForm: Date.now(),
          initialStep: 1,
          editingProperty: null,
          listingId: undefined,
          listing_id: undefined,
          draftId: null,
          draft: null,
        }
      : ownerParams;
  const ownerRouteParams = {
    screen: ownerScreen,
    ...(resolvedParams ? { params: resolvedParams } : {}),
  };
  try {
    const rootNav = navigation?.getParent?.() || navigation;
    if (rootNav?.reset) {
      rootNav.reset({
        index: 0,
        routes: [{ name: "OwnerNavigator", params: ownerRouteParams }],
      });
      return true;
    }
    navigation.navigate("OwnerNavigator", ownerRouteParams);
    return true;
  } catch (e) {
    try {
      navigation.navigate("OwnerNavigator", ownerRouteParams);
      return true;
    } catch {
      Alert.alert("Could not open Owner mode", "Navigation failed. Please try again.");
      return false;
    }
  }
}

/** Single canonical navigator route for Dealer mode across the entire app. */
export const DEALER_NAVIGATOR_ROUTE = "DealerNavigator";
export const DEALER_DASHBOARD_SCREEN = "Dashboard";

/**
 * Single reusable Dealer entry point for ALL entry transitions
 * (first-time onboarding, returning login, multi-role selection, Menu active plan,
 * and post-purchase activation).
 *
 * Ensures backend active role is BROKER (DEALER) first and ONLY then enters the
 * canonical 5-tab DealerNavigator experience.
 *
 * @param {object} navigation - React Navigation object
 * @param {object} auth - the value returned by useAuth()
 * @param {"HomeLink" | "Dashboard" | "AreaProperties" | "Leads" | "Profile"} dealerScreen
 * @param {object} dealerParams - optional params forwarded to the DealerNavigator screen
 * @param {{ reset?: boolean }} [opts]
 * @returns {Promise<boolean>} true when navigation happened
 */
export async function enterDealerFlow(
  navigation,
  auth,
  dealerScreen = DEALER_DASHBOARD_SCREEN,
  dealerParams = undefined,
  { reset = false } = {}
) {
  if (!DEALER_ENABLED) {
    Alert.alert("Dealer Services Unavailable", DEALER_UNAVAILABLE_MESSAGE);
    return false;
  }
  try {
    await ensureRole(auth, "BROKER");
  } catch (e) {
    Alert.alert("Could not open Dealer mode", roleSwitchErrorMessage(e, "BROKER"));
    return false;
  }
  const targetParams = {
    screen: dealerScreen,
    ...(dealerParams ? { params: dealerParams } : {}),
  };
  try {
    const rootNav = navigation?.getParent?.() || navigation;
    if (reset && rootNav?.reset) {
      rootNav.reset({
        index: 1,
        routes: [
          { name: "MainTabs" },
          { name: DEALER_NAVIGATOR_ROUTE, params: targetParams },
        ],
      });
      return true;
    }
    navigation.navigate(DEALER_NAVIGATOR_ROUTE, targetParams);
    return true;
  } catch (e) {
    try {
      navigation.navigate(DEALER_NAVIGATOR_ROUTE, targetParams);
      return true;
    } catch {
      Alert.alert("Could not open Dealer mode", "Navigation failed. Please try again.");
      return false;
    }
  }
}

/**
 * Single reusable Buyer entry point for ALL owner->buyer transitions
 * (Owner header pill, and any future "back to browsing" affordance).
 *
 * Mirror of enterOwnerFlow: ensures the backend role is BUYER first (real
 * POST, token preserved) — buyer endpoints 403 while the account holds
 * OWNER — and ONLY then resets into MainTabs. On failure, stays put with a
 * clean error — never logs out, never touches OTP state.
 *
 * @param {object} navigation - React Navigation object
 * @param {object} auth - the value returned by useAuth()
 * @returns {Promise<boolean>} true when navigation happened
 */
export async function enterBuyerFlow(navigation, auth) {
  // Race-safe ordering (ported from fork): the BUYER role must be confirmed
  // on the server BEFORE navigating — buyer endpoints 403 while the account
  // still holds OWNER. On failure, stay put with a clean error.
  try {
    await ensureRole(auth, "BUYER");
  } catch (e) {
    Alert.alert("Could not open Buyer mode", roleSwitchErrorMessage(e, "BUYER"));
    return false;
  }
  try {
    const rootNav = navigation?.getParent?.() || navigation;
    try {
      rootNav.reset({
        index: 0,
        routes: [{ name: "MainTabs" }],
      });
      return true;
    } catch {
      navigation.navigate("MainTabs");
      return true;
    }
  } catch (e) {
    try {
      navigation.navigate("MainTabs");
      return true;
    } catch (err) {
      Alert.alert("Could not open Buyer mode", "Navigation failed. Please try again.");
      return false;
    }
  }
}

/**
 * Shared role-switching coordinator used by SwitchAccountScreen across
 * Buyer, Owner, and Dealer profiles. Validates eligibility against
 * `availableRoles`, skips unnecessary POST/reset when selecting the active
 * role, confirms the backend switch via `ensureRole` without touching tokens
 * or OTP state, and resets navigation to the target navigator's initial screen.
 */
export async function switchAccountRole({
  navigation,
  auth,
  selectedRole,
  currentRole,
  availableRoles,
}) {
  const plan = planRoleSwitchExecution({
    selectedRole,
    currentRole,
    availableRoles,
    visitedRoles: auth?.visitedRoles,
    entitledRoles: availableRoles,
  });
  if (plan.action === "blocked") {
    Alert.alert("Role Unavailable", "This role is not available on your account.");
    return { switched: false, reason: plan.reason };
  }
  if (plan.action === "noop_same_role") {
    if (navigation?.canGoBack?.()) {
      navigation.goBack();
    }
    return { switched: false, sameRole: true, role: plan.role };
  }
  try {
    await ensureRole(auth, plan.role);
  } catch (e) {
    Alert.alert("Role Switch Failed", roleSwitchErrorMessage(e, plan.role));
    return { switched: false, error: e };
  }
  try {
    const rootNav = navigation?.getParent?.() || navigation;
    if (rootNav?.reset) {
      rootNav.reset(plan.resetState);
    } else if (navigation?.reset) {
      navigation.reset(plan.resetState);
    } else {
      const topRoute = plan.resetState.routes[plan.resetState.index];
      navigation?.navigate?.(topRoute.name, topRoute.params);
    }
    return { switched: true, role: plan.role };
  } catch {
    Alert.alert("Role Switch Failed", "Navigation failed. Please try again.");
    return { switched: false };
  }
}
