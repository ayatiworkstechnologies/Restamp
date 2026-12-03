/**
 * Pure buyer-mode coordination (no React Native imports) so it can be tested
 * with plain Node, exactly like src/api/roleSwitchCore.js.
 *
 * WHY THIS EXISTS
 * ---------------
 * The backend keeps exactly ONE current role per account (BUYER / OWNER /
 * BROKER — backend app/services/users_roles.py) and every /buyer/* endpoint
 * is gated on the BUYER role (backend app/deps.py: `require_buyer`).
 *
 * The app can legitimately show buyer surfaces while the server still holds
 * another role: an account that posted a property (OWNER mode) and then went
 * back to browsing. The server then answers
 *
 *     403 {"detail": "BUYER role required"}
 *
 * which means "authenticated, but in the wrong mode" — never "bad token"
 * (a missing/expired token is 401). The backend documents this matrix in
 * tests/test_guest_browsing.py::test_enquiry_403_means_wrong_role and keeps
 * a self-serve recovery: POST /users/me/role {role: "BUYER"} restores access.
 *
 * The app already uses that sanctioned switch for the owner flow
 * (src/api/users.js: enterOwnerFlow). This module applies the same,
 * server-confirmed switch to buyer actions so they are not refused, and it
 * never bypasses the check: the server still verifies the role, and an
 * unconfirmed switch is an error, not a success.
 */

export const BUYER_ROLE = "BUYER";

const DEFAULT_TIMEOUT_MS = 10000;

export function normalizeRole(role) {
  return String(role || "").trim().toUpperCase();
}

export function isBuyerRole(role) {
  return normalizeRole(role) === BUYER_ROLE;
}

// Roles the backend accepts on the buyer activity endpoints (backend
// app/deps.py: require_buyer_or_agent). An agent (BROKER) uses the same
// wishlist / enquiries / visits / viewed / calls flow as a buyer, on its own
// account, so it is never switched to BUYER (that would drop agent mode and
// label its enquiries as buyer leads).
export const BUYER_CAPABLE_ROLES = ["BUYER", "BROKER"];

export function isBuyerCapableRole(role) {
  return BUYER_CAPABLE_ROLES.includes(normalizeRole(role));
}

/**
 * True for the buyer-endpoint role gate: the backend answers 403 (mapped to
 * kind "denied" by the API client) when the account is authenticated but its
 * current role is not BUYER.
 */
export function isRoleGateError(error) {
  return !!error && (error.status === 403 || error.kind === "denied");
}

export function buyerModeError(message, kind = "role-unconfirmed") {
  const error = new Error(message);
  error.kind = kind;
  return error;
}

function withTimeout(promise, timeoutMs) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(buyerModeError("Role switch timed out", "timeout")),
      timeoutMs
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Create a guard that keeps the server's current role in BUYER mode.
 *
 * Contract:
 * - No token -> `{ already: true, role: null, skipped: true }` (the caller
 *   decides between "log in" and "just browse"); no request is made.
 * - The last server-confirmed role is cached, so the common case (already a
 *   buyer) costs no extra request. The cache is invalidated by the app
 *   whenever it switches roles itself (src/api/users.js: setMyRole).
 * - Otherwise the server is asked directly (GET /users/me/role) and, when it
 *   is not BUYER, switched (POST /users/me/role). The switch must be
 *   confirmed by the server response; anything else rejects.
 * - Concurrent callers share one in-flight switch.
 *
 * @param {object} deps
 * @param {() => (string|null)} deps.getToken
 * @param {() => Promise<{role?: string}>} deps.fetchRole
 * @param {(role: string) => Promise<{role?: string}>} deps.setRole
 * @param {number} [deps.timeoutMs]
 */
export function createBuyerModeGuard({
  getToken,
  fetchRole,
  setRole,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  onChange,
}) {
  // Last role the SERVER confirmed (not a local guess).
  let confirmedRole = null;
  // Whether `confirmedRole` is a server answer at all: a role-less account
  // is known (null), while "never asked / invalidated" is unknown.
  let known = false;
  // Bumped by every invalidate(): a server answer that STARTED before the
  // invalidation (logout, a failed/uncertain switch, a new login) is stale
  // and must not be recorded as the current role.
  let epoch = 0;
  let inFlight = null;

  function emit() {
    if (typeof onChange !== "function") return;
    try {
      onChange({ role: confirmedRole, known, epoch });
    } catch {
      // A listener failure must never break role handling.
    }
  }

  function noteServerRole(role) {
    confirmedRole = normalizeRole(role) || null;
    known = true;
    emit();
    return confirmedRole;
  }

  /** Record a server answer only if no invalidation happened since `startEpoch`. */
  function noteServerRoleIfCurrent(role, startEpoch) {
    if (startEpoch !== epoch) return false;
    noteServerRole(role);
    return true;
  }

  function invalidate() {
    confirmedRole = null;
    known = false;
    epoch += 1;
    emit();
  }

  function getConfirmedRole() {
    return confirmedRole;
  }

  function getRoleState() {
    return { role: confirmedRole, known, epoch };
  }

  function getEpoch() {
    return epoch;
  }

  async function switchToBuyer() {
    const startEpoch = epoch;
    const current = await withTimeout(
      Promise.resolve().then(() => fetchRole()),
      timeoutMs
    );
    const role = normalizeRole(current && current.role);
    if (startEpoch !== epoch) throw buyerModeError("Role changed during the check");
    noteServerRole(role);
    if (isBuyerCapableRole(role)) {
      return { already: true, role };
    }
    let switched;
    try {
      switched = await withTimeout(
        Promise.resolve().then(() => setRole(BUYER_ROLE)),
        timeoutMs
      );
    } catch (error) {
      // Failed or timed out: the POST may still have reached the server, so
      // the current role is no longer known (never keep the pre-switch role).
      invalidate();
      throw error;
    }
    const newRole = normalizeRole(switched && switched.role);
    if (newRole !== BUYER_ROLE) {
      // The server did not confirm the switch: never report success.
      invalidate();
      throw buyerModeError("Server did not confirm the buyer role");
    }
    noteServerRoleIfCurrent(BUYER_ROLE, epoch);
    return { already: false, role: BUYER_ROLE };
  }

  async function ensure(options = {}) {
    const force = !!options.force;
    if (!getToken()) {
      return { already: true, role: null, skipped: true };
    }
    if (!force && isBuyerCapableRole(confirmedRole)) {
      return { already: true, role: confirmedRole };
    }
    if (inFlight) {
      return inFlight;
    }
    const record = { promise: null };
    record.promise = switchToBuyer().finally(() => {
      // Clear the shared slot only if it still points at THIS switch, so a
      // later switch is never cancelled by an earlier one settling.
      if (inFlight === record.promise) inFlight = null;
    });
    inFlight = record.promise;
    return record.promise;
  }

  return { ensure, noteServerRole, noteServerRoleIfCurrent, invalidate, getConfirmedRole, getRoleState, getEpoch };
}
