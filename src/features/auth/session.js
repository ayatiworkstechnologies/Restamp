/**
 * Session-state decision helpers (pure, framework-free, unit-tested).
 *
 * Authentication state is the SINGLE source of truth for choosing between the
 * authenticated navigator and the logged-out auth entry experience:
 * - while the session is still resolving -> "wait" (render neither shell, so a
 *   logged-out user never sees a flash of authenticated screens and a logged-in
 *   user never sees the login screen);
 * - authenticated -> stay on the authenticated navigator;
 * - logged out -> the auth entry route ("Login") is the only valid root, but
 *   ONLY after a real logout. A guest that never signed in may still browse
 *   the public tabs (MainTabs), which is the existing "Skip" flow.
 *
 * The helpers never touch navigation directly; the caller (AppNavigator /
 * AuthContext) applies the decision.
 */

/** The logged-out / auth entry route of the root stack. */
export const AUTH_ENTRY_ROUTE = "Login";

/**
 * Routes a logged-out visitor may legitimately see.
 * "Login" is the auth entry experience; "MainTabs" is the public browsing
 * shell (Home / Search / Activity / Profile / Menu) reachable via "Skip".
 */
export const GUEST_ROUTES = ["Login", "MainTabs"];

/**
 * True when the named route is reachable without an authenticated session.
 */
export function isGuestRoute(name) {
  return GUEST_ROUTES.indexOf(name) !== -1;
}

/**
 * Decide what the root navigator should do for the current session state.
 *
 * @param {object} args
 * @param {boolean} args.isLoading - the session is still being resolved
 * @param {boolean} args.isAuthenticated - an authenticated user is present
 * @param {boolean} args.wasAuthenticated - the previous session was authenticated
 * @param {string|null} args.currentRouteName - the route currently rendered
 * @returns {{action: "wait"|"stay"|"reset", route?: string}}
 */
export function planSessionNavigation({
  isLoading,
  isAuthenticated,
  wasAuthenticated,
  currentRouteName,
}) {
  if (isLoading) return { action: "wait" };
  if (isAuthenticated) return { action: "stay" };
  // Logged out. A logout (was authenticated -> now not) must drop the user on
  // the auth entry route; a guest who never signed in keeps browsing.
  if (wasAuthenticated && currentRouteName !== AUTH_ENTRY_ROUTE) {
    return { action: "reset", route: AUTH_ENTRY_ROUTE };
  }
  return { action: "stay" };
}

/**
 * After OTP verification succeeds (`step >= 3` onboarding or completed
 * session), users must NOT be allowed to navigate back to Login / OTP.
 */
export function shouldBlockPostOtpBack({ isAuthenticated, isProfileComplete, step }) {
  if (isAuthenticated && isProfileComplete) return true;
  if (typeof step === "number" && step >= 3) return true;
  return false;
}

export function clearAuthEntryFromBrowserHistory(win) {
  try {
    if (win && win.history && typeof win.history.replaceState === "function" && win.location) {
      const targetUrl = `${win.location.pathname || "/"}${win.location.search || ""}`;
      win.history.replaceState({ restampAuthCleared: true }, "", targetUrl);
    }
  } catch {
    // Non-fatal: history manipulation may be unavailable in restricted contexts.
  }
}

/**
 * Account-scoped in-memory stores must be dropped when the signed-in account
 * changes. True when the account scope differs from the one the store was
 * populated for (including "no account" / "a different account").
 *
 * @param {number|null|undefined} previousOwnerId
 * @param {number|null|undefined} currentOwnerId
 * @returns {boolean}
 */
export function shouldResetAccountScope(previousOwnerId, currentOwnerId) {
  const prev = previousOwnerId == null ? null : Number(previousOwnerId);
  const next = currentOwnerId == null ? null : Number(currentOwnerId);
  if (prev === null && next === null) return false;
  if (prev === null || next === null) return true;
  return prev !== next;
}

/**
 * Keep only the locally cached owner rows that belong to the given account.
 *
 * Locally created rows are stamped with `ownerUserId` (the authenticated
 * principal's user id). Rows without a stamp belong to no account and are
 * never shown. This is a client-side safety net on top of the backend's
 * ownership scoping — the backend is the authority, this only guarantees that
 * a stale in-memory row can never be rendered for the wrong account.
 *
 * @param {Array} localList
 * @param {number|null|undefined} ownerUserId
 * @returns {Array}
 */
export function selectOwnerScopedProperties(localList, ownerUserId) {
  const list = Array.isArray(localList) ? localList : [];
  if (ownerUserId == null) return [];
  const owner = Number(ownerUserId);
  if (!Number.isFinite(owner)) return [];
  return list.filter((p) => p && Number(p.ownerUserId) === owner);
}

/**
 * Determine which shell/navigator an authenticated user should land on when
 * restoring a persisted session, maintaining their Buyer / Owner / Dealer role.
 *
 * @param {object|null|undefined} user
 * @param {object} [opts]
 * @returns {{ mode: "buyer"|"owner"|"dealer"|"agent", route: string, initialState?: object }}
 */
import { DEALER_ENABLED } from "../../shared/constants/features.js";

export function resolveRestoredHomePlan(user, visitedRoles) {
  const role = String(user?.role || "").trim().toUpperCase();
  const hasExplicitRoles = Array.isArray(user?.available_roles);
  const avail = hasExplicitRoles ? user.available_roles.map((r) => String(r || "").trim().toUpperCase()) : null;

  if (hasExplicitRoles && avail.length === 0) {
    const pending = String(user?.pending_role || role || "BUYER").trim().toUpperCase();
    if (pending === "BROKER" || pending === "DEALER") {
      if (!DEALER_ENABLED) {
        return {
          mode: "dealer",
          route: "DealerNavigator",
          initialState: {
            index: 0,
            routes: [{ name: "DealerNavigator" }],
          },
        };
      }
      return {
        mode: "dealer",
        route: "RolePlans",
        initialState: {
          index: 0,
          routes: [{ name: "RolePlans", params: { lockedTab: "dealer", firstTimeRoleEntry: "BROKER" } }],
        },
      };
    }
    if (pending === "OWNER") {
      return {
        mode: "owner",
        route: "RolePlans",
        initialState: {
          index: 0,
          routes: [{ name: "RolePlans", params: { lockedTab: "owner", firstTimeRoleEntry: "OWNER" } }],
        },
      };
    }
    return {
      mode: "buyer",
      route: "RolePlans",
      initialState: {
        index: 0,
        routes: [{ name: "RolePlans", params: { lockedTab: "buyer", firstTimeRoleEntry: "BUYER" } }],
      },
    };
  }

  if (role === "BROKER") {
    if (!DEALER_ENABLED) {
      return {
        mode: "dealer",
        route: "DealerNavigator",
        initialState: {
          index: 0,
          routes: [{ name: "DealerNavigator" }],
        },
      };
    }
    const isReturning = hasExplicitRoles
      ? avail.includes("BROKER")
      : visitedRoles === undefined || visitedRoles?.BROKER === true;
    if (!isReturning) {
      return {
        mode: "dealer",
        route: "RolePlans",
        initialState: {
          index: 0,
          routes: [{ name: "RolePlans", params: { lockedTab: "dealer", firstTimeRoleEntry: "BROKER" } }],
        },
      };
    }
    return {
      mode: "dealer",
      route: "DealerNavigator",
      initialState: {
        index: 0,
        routes: [{ name: "DealerNavigator", params: { screen: "Dashboard" } }],
      },
    };
  }

  if (role === "OWNER") {
    const isReturning = hasExplicitRoles
      ? avail.includes("OWNER")
      : visitedRoles === undefined || visitedRoles?.OWNER === true;
    if (!isReturning) {
      return {
        mode: "owner",
        route: "RolePlans",
        initialState: {
          index: 0,
          routes: [{ name: "RolePlans", params: { lockedTab: "owner", firstTimeRoleEntry: "OWNER" } }],
        },
      };
    }
    return {
      mode: "owner",
      route: "OwnerNavigator",
      initialState: {
        index: 0,
        routes: [{ name: "OwnerNavigator", params: { screen: "Dashboard" } }],
      },
    };
  }

  return {
    mode: "buyer",
    route: "MainTabs",
    initialState: undefined,
  };
}

/**
 * True only when the backend explicitly rejected credentials or disabled the
 * account (401, kind === "login", or 403 Account disabled). Transient network,
 * timeout, and 5xx failures return false so temporary offline launches do not
 * discard a valid stored session.
 */
export function isAuthInvalidationError(error) {
  if (!error) return false;
  if (error.status === 401 || error.kind === "login") return true;
  if (error.status === 403 && error.detail === "Account disabled") return true;
  return false;
}

function isTransientSessionError(error) {
  if (!error) return false;
  if (error.kind === "offline" || error.kind === "timeout" || error.kind === "network") return true;
  if (typeof error.status === "number" && error.status >= 500 && error.status < 600) return true;
  return false;
}

/**
 * Coordinates single-flight session restoration and token refresh without
 * React Native imports so all lifecycle edge cases are unit-testable in Node.
 */
export function createSessionLifecycle({
  loadSession,
  updateTokens,
  updateSessionMeta,
  clearSession,
  fetchMe,
  refreshWithToken,
  setAuthToken,
  getAuthTokenSync,
  noteServerRole,
  clearNotificationSession,
  clearPushSession,
  invalidateBuyerMode,
  isTokenExpiringSoon,
  toUser,
}) {
  let restoreInFlight = null;
  let refreshInFlight = null;

  async function clearClientState({ dropStorage = true } = {}) {
    setAuthToken(null);
    if (typeof clearNotificationSession === "function") clearNotificationSession();
    if (typeof clearPushSession === "function") clearPushSession();
    if (typeof invalidateBuyerMode === "function") invalidateBuyerMode();
    if (dropStorage && typeof clearSession === "function") {
      try {
        await clearSession();
      } catch {
        // never surface storage cleanup errors as auth failures
      }
    }
  }

  function refreshOnce() {
    if (refreshInFlight) return refreshInFlight;
    const p = (async () => {
      const saved = typeof loadSession === "function" ? await loadSession() : null;
      const refreshToken = saved && saved.refreshToken;
      if (!refreshToken || typeof refreshWithToken !== "function") {
        return { ok: false, reason: "no_refresh_token" };
      }
      try {
        const resp = await refreshWithToken(refreshToken);
        if (!resp || typeof resp.access_token !== "string" || !resp.access_token) {
          await clearClientState({ dropStorage: true });
          return { ok: false, reason: "invalid_refresh_token" };
        }
        if (typeof updateTokens === "function") {
          await updateTokens({
            accessToken: resp.access_token,
            refreshToken: resp.refresh_token,
            expiresIn: resp.expires_in,
            role: resp.role,
          });
        }
        setAuthToken(resp.access_token);
        return { ok: true, accessToken: resp.access_token, response: resp };
      } catch (error) {
        if (isTransientSessionError(error)) {
          return { ok: false, reason: "transient", transient: true, error };
        }
        if (isAuthInvalidationError(error) || error?.status === 400 || error?.status === 422) {
          await clearClientState({ dropStorage: true });
          return { ok: false, reason: "invalid_refresh_token", error };
        }
        return { ok: false, reason: "error", error };
      }
    })().finally(() => {
      if (refreshInFlight === p) refreshInFlight = null;
    });
    refreshInFlight = p;
    return p;
  }

  function restoreSession() {
    if (restoreInFlight) return restoreInFlight;
    const p = (async () => {
      let saved = typeof loadSession === "function" ? await loadSession() : null;
      const inMemoryToken = typeof getAuthTokenSync === "function" ? getAuthTokenSync() : null;
      if (!saved && inMemoryToken) {
        saved = { accessToken: inMemoryToken, refreshToken: null, meta: null, expiresAtMs: null };
      }
      if (!saved || (!saved.accessToken && !saved.refreshToken)) {
        return { authenticated: false, cleared: false, reason: "empty" };
      }

      let activeAccessToken = saved.accessToken;
      let refreshedAlready = false;
      const needsProactiveRefresh = Boolean(
        saved.refreshToken &&
          (!activeAccessToken ||
            (typeof isTokenExpiringSoon === "function" && isTokenExpiringSoon(saved.expiresAtMs)))
      );

      if (needsProactiveRefresh) {
        const refRes = await refreshOnce();
        refreshedAlready = true;
        if (refRes && refRes.ok && refRes.accessToken) {
          activeAccessToken = refRes.accessToken;
        } else if (refRes && refRes.transient) {
          if (saved.accessToken && saved.meta?.user) {
            setAuthToken(saved.accessToken);
            if (saved.meta.role !== undefined && typeof noteServerRole === "function") {
              noteServerRole(saved.meta.role);
            }
            return {
              authenticated: true,
              user: saved.meta.user,
              local: saved.meta.local || null,
              offlineFallback: true,
            };
          }
          return { authenticated: false, cleared: false, reason: "offline", error: refRes.error };
        } else {
          await clearClientState({ dropStorage: true });
          return {
            authenticated: false,
            cleared: true,
            reason: (refRes && refRes.reason) || "refresh_invalid",
          };
        }
      }

      if (!activeAccessToken) {
        await clearClientState({ dropStorage: true });
        return { authenticated: false, cleared: true, reason: "missing_access_token" };
      }

      setAuthToken(activeAccessToken);
      const local = saved.meta?.local || null;

      const tryFetchMe = async () => {
        const me = await fetchMe();
        if (typeof noteServerRole === "function") {
          noteServerRole(me && me.role);
        }
        const userObj = typeof toUser === "function" ? toUser(me, local) : me;
        if (typeof updateSessionMeta === "function") {
          await updateSessionMeta({
            user: userObj,
            role: me?.role ?? null,
            capabilities: me?.capabilities ?? null,
            local,
          });
        }
        return {
          authenticated: true,
          me,
          user: userObj,
          local,
          accessToken: getAuthTokenSync() || activeAccessToken,
          offlineFallback: false,
        };
      };

      try {
        return await tryFetchMe();
      } catch (err) {
        let alreadyCleared = false;
        // Fallback refresh when caller did not already replay through client.js.
        if (isAuthInvalidationError(err) && !refreshedAlready && saved.refreshToken) {
          const refRes = await refreshOnce();
          if (refRes && refRes.ok && refRes.accessToken) {
            activeAccessToken = refRes.accessToken;
            try {
              return await tryFetchMe();
            } catch (retryErr) {
              err = retryErr;
            }
          } else if (refRes && refRes.transient) {
            err = refRes.error || err;
          } else if (refRes && refRes.reason === "invalid_refresh_token") {
            alreadyCleared = true;
          }
        }

        if (isAuthInvalidationError(err)) {
          if (!alreadyCleared) {
            await clearClientState({ dropStorage: true });
          }
          return { authenticated: false, cleared: true, reason: "session_invalid", error: err };
        }

        if (saved.meta?.user) {
          setAuthToken(activeAccessToken);
          if (saved.meta.role !== undefined && typeof noteServerRole === "function") {
            noteServerRole(saved.meta.role);
          }
          return {
            authenticated: true,
            user: saved.meta.user,
            local,
            offlineFallback: true,
          };
        }

        setAuthToken(null);
        return { authenticated: false, cleared: false, reason: "transient_error", error: err };
      }
    })().finally(() => {
      if (restoreInFlight === p) restoreInFlight = null;
    });
    restoreInFlight = p;
    return p;
  }

  return {
    restoreSession,
    refreshOnce,
  };
}
