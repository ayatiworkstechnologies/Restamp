/**
 * Buyer-mode wiring for the real backend.
 *
 * Every /buyer/* endpoint is gated on the account's CURRENT role being BUYER
 * (backend app/deps.py: `require_buyer`). The app already switches roles
 * through the sanctioned self-serve endpoint (POST /users/me/role) before
 * entering the owner flow; this module does the mirror image for buyer
 * actions so an account that is currently in OWNER mode (e.g. it just posted a
 * property) is not refused with
 *
 *     403 {"detail": "BUYER role required"}
 *
 * when it browses and sends an enquiry or schedules a visit.
 *
 * Nothing here weakens the server-side check: the switch is a real,
 * authenticated, server-confirmed role change, and the buyer request itself
 * is still validated by the backend.
 */
import { apiGetAuth, apiPost, getAuthTokenSync } from "../../../shared/api/client.js";
import {
  buyerModeError,
  createBuyerModeGuard,
  isRoleGateError,
  isBuyerRole,
  isBuyerCapableRole,
} from "./buyerModeCore.js";

// Subscribers to the server-confirmed role (the notification store binds its
// audience to it, so a mode can never be read from a stale profile).
let roleListeners = [];

const guard = createBuyerModeGuard({
  getToken: getAuthTokenSync,
  fetchRole: () => apiGetAuth("/users/me/role"),
  setRole: (role) => apiPost("/users/me/role", { role }),
  onChange: (state) => {
    roleListeners.forEach((fn) => {
      try {
        fn(state);
      } catch {
        // a listener failure never breaks role handling
      }
    });
  },
});

/**
 * Current server-confirmed role state: { role, known, epoch }. `known` is
 * false after logout, a new login (until /auth/me answers) and any failed or
 * uncertain role switch — consumers must then wait, not guess.
 */
export function getServerRoleState() {
  return guard.getRoleState();
}

export function subscribeServerRole(fn) {
  roleListeners.push(fn);
  return () => {
    roleListeners = roleListeners.filter((l) => l !== fn);
  };
}

/** Epoch to pass to noteServerRoleIfCurrent for an answer requested now. */
export function getRoleEpoch() {
  return guard.getEpoch();
}

/**
 * Record a server role answer only if nothing invalidated the role since the
 * request started (logout, a new login, an uncertain switch). Returns whether
 * it was recorded.
 */
export function noteServerRoleIfCurrent(role, startEpoch) {
  return guard.noteServerRoleIfCurrent(role, startEpoch);
}

let resolveInFlight = null;
let resolveInFlightEpoch = -1;

/**
 * Re-read the current role from the server (GET /users/me/role — read-only,
 * it never changes the role). Used when the role is unknown; concurrent
 * callers share one request. Resolves the role, or rejects (role stays
 * unknown). A late answer from before a logout/login is ignored.
 */
export function resolveServerRole() {
  if (!getAuthTokenSync()) return Promise.reject(buyerModeError("Not signed in", "login"));
  const startEpoch = guard.getEpoch();
  // Share only a request from the SAME role epoch: one started before a
  // logout/login/invalidation can only answer stale and must not be reused.
  if (resolveInFlight && resolveInFlightEpoch === startEpoch) return resolveInFlight;
  const p = apiGetAuth("/users/me/role")
    .then((resp) => {
      const role = resp && resp.role;
      if (!guard.noteServerRoleIfCurrent(role, startEpoch)) {
        throw buyerModeError("Role answer is stale", "stale");
      }
      return guard.getConfirmedRole();
    })
    .finally(() => {
      if (resolveInFlight === p) resolveInFlight = null;
    });
  resolveInFlight = p;
  resolveInFlightEpoch = startEpoch;
  return p;
}

/**
 * Record a role the server has just confirmed (login, profile refresh, or an
 * explicit role switch). Keeps the guard's cache honest so the next buyer
 * action does not need an extra round trip.
 */
export function noteServerRole(role) {
  return guard.noteServerRole(role);
}

/** Drop the cached role (the server state is no longer known). */
export function invalidateBuyerMode() {
  return guard.invalidate();
}

export function getConfirmedBuyerRole() {
  return guard.getConfirmedRole();
}

/**
 * Make sure the server holds the BUYER role for this account.
 * Guests (no token) are left alone: the caller decides between "log in
 * first" and "keep browsing".
 */
export async function ensureBuyerMode(options) {
  return guard.ensure(options);
}

/**
 * Run a buyer-gated request with the server in BUYER mode.
 *
 * @param {() => Promise<any>} request - the actual API call
 * @returns {Promise<any>} the API response
 */
export async function withBuyerMode(request) {
  await ensureBuyerMode();
  try {
    return await request();
  } catch (error) {
    if (!isRoleGateError(error)) throw error;
    // The server refused the buyer action although we believed the account
    // was a buyer (e.g. the role changed on another device). Re-read the
    // server's role, switch if needed, and retry the SAME request once.
    invalidateBuyerMode();
    await ensureBuyerMode();
    return request();
  }
}

export { isBuyerRole, isBuyerCapableRole, isRoleGateError };
