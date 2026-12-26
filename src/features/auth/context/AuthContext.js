import React, { createContext, useCallback, useContext, useEffect, useRef, useState, useMemo } from "react";
import {
  completeEmailRegistration,
  completeRegistration,
  fetchMe,
  logoutServerSession,
  refreshAuthToken,
  updateProfileName,
  updateProfileEmail,
} from "../api/auth.js";
import { setMyRole } from "../../../shared/api/users.js";
import {
  apiGetAuth,
  getAuthTokenSync,
  setAuthToken,
  setRefreshSessionHandler,
  setUnauthorizedHandler,
} from "../../../shared/api/client.js";
import {
  getRoleEpoch,
  invalidateBuyerMode,
  noteServerRole,
  noteServerRoleIfCurrent,
  subscribeServerRole,
} from "../../buyer/api/buyerMode.js";
import { createContinuationStore } from "../continuation.js";
import { createSessionLifecycle } from "../session.js";
import {
  clearAuthSession,
  isTokenExpiringSoon,
  loadAuthSession,
  loadRoleVisits,
  markRoleVisited as persistRoleVisited,
  mergeRoleVisits,
  saveAuthSession,
  updateAuthSessionMeta,
  updateAuthTokens,
} from "../authStorage.js";
import { resetToLogin } from "../../../shared/navigation/navRef.js";
import { clearNotificationSession } from "../../../shared/data/notificationsStore.js";
import {
  clearPushSession,
  deactivatePushForLogout,
  preparePushLogout,
} from "../../../shared/data/pushStore.js";
import {
  clearCachedUserLocation,
  clearLocationOnboardingSkipped,
  deleteMyLocation,
  getMyLocation,
  loadCachedUserLocation,
  saveCachedUserLocation,
  saveMyLocation,
} from "../../../shared/api/userLocation.js";

const AuthContext = createContext();

// Single-shot post-login continuation (Change 2): one shared store for the
// whole app. Screens queue a protected action before redirecting a guest to
// Login; LoginScreen consumes it exactly once after a successful login.
const continuationStore = createContinuationStore();

function parseName(displayName) {
  if (!displayName || displayName.startsWith("+")) {
    return { firstName: "", lastName: "" };
  }
  const parts = displayName.trim().split(/\s+/);
  if (parts.length === 1) {
    return { firstName: parts[0], lastName: "" };
  }
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(" "),
  };
}

function toUser(me, local) {
  const phone =
    (me && me.phone) ||
    (local && local.phone) ||
    (me.display_name && me.display_name.startsWith("+") ? me.display_name : "");
  const parsed = parseName(me.display_name);
  const firstName = (local && local.firstName) || parsed.firstName;
  const lastName = (local && local.lastName) || parsed.lastName;
  const isProfileComplete =
    typeof me.profile_completed === "boolean"
      ? me.profile_completed
      : Boolean(
          me.display_name &&
            !me.display_name.startsWith("+") &&
            me.display_name !== phone &&
            me.display_name.trim().length > 0
        );
  const name = isProfileComplete
    ? me.display_name
    : `${firstName} ${lastName}`.trim() || phone || me.email || "User";
  const availableRoles = Array.isArray(me.available_roles)
    ? me.available_roles
    : Array.isArray(me.capabilities?.available_roles)
    ? me.capabilities.available_roles
    : me.role
    ? [me.role]
    : [];

  return {
    id: me.id,
    display_name: me.display_name,
    role: me.role,
    pending_role: me.pending_role || me.capabilities?.pending_role || null,
    available_roles: availableRoles,
    providers: me.providers || [],
    is_admin: !!me.is_admin,
    phone,
    countryCode: (local && local.countryCode) || "",
    firstName,
    lastName,
    name,
    isProfileComplete,
    email: me.email || null,
    email_verified: Boolean(me.email_verified),
    avatar: null,
    verified:
      (me.providers || []).includes("phone") || (me.providers || []).includes("email"),
    capabilities: me.capabilities || null,
    savedLocation: me.saved_location || null,
  };
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const userRef = useRef(null);
  userRef.current = user;
  const [savedLocation, setSavedLocation] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  // Bumped on every login and every logout. Account-scoped stores watch it so
  // a previous account's cached data can never survive into the next session.
  const [sessionVersion, setSessionVersion] = useState(0);
  const [visitedRoles, setVisitedRoles] = useState({});
  const visitedRolesRef = useRef({});
  useEffect(() => {
    visitedRolesRef.current = visitedRoles;
  }, [visitedRoles]);

  const hydrateVisitedRolesForUser = useCallback(async (u, { fetchHistory = false } = {}) => {
    if (!u || u.id == null) {
      visitedRolesRef.current = {};
      setVisitedRoles({});
      return {};
    }
    const localVisits = await loadRoleVisits(u.id).catch(() => ({}));
    const seeded = { ...localVisits };
    const avail = Array.isArray(u.available_roles) ? u.available_roles : [];
    if (u.capabilities?.owner === true || avail.includes("OWNER")) seeded.OWNER = true;
    if (u.capabilities?.dealer === true || avail.includes("BROKER")) seeded.BROKER = true;
    if (fetchHistory && getAuthTokenSync()) {
      try {
        const history = await apiGetAuth("/users/me/history");
        if (Array.isArray(history)) {
          const counts = {};
          for (const row of history) {
            const r = String(row?.role || "").trim().toUpperCase();
            if (r) counts[r] = (counts[r] || 0) + 1;
          }
          for (const [r, c] of Object.entries(counts)) {
            if (c >= 2 && (r === "BUYER" || r === "OWNER" || r === "BROKER")) {
              seeded[r] = true;
            }
          }
        }
      } catch {
        // Non-fatal: keep local + capability-derived visits.
      }
    }
    const merged = await mergeRoleVisits(u.id, seeded).catch(() => seeded);
    visitedRolesRef.current = merged;
    setVisitedRoles(merged);
    return merged;
  }, []);

  const markRoleVisited = useCallback(async (role) => {
    const uid = userRef.current?.id;
    if (uid == null || !role) return;
    const norm = String(role).trim().toUpperCase();
    const key = norm === "DEALER" || norm === "AGENT" ? "BROKER" : norm;
    if (key !== "BUYER" && key !== "OWNER" && key !== "BROKER") return;
    if (visitedRolesRef.current?.[key] === true) return;
    const optimistic = { ...visitedRolesRef.current, [key]: true };
    visitedRolesRef.current = optimistic;
    setVisitedRoles(optimistic);
    const saved = await persistRoleVisited(uid, key).catch(() => optimistic);
    visitedRolesRef.current = saved;
    setVisitedRoles(saved);
  }, []);

  const lifecycleRef = useRef(null);
  if (!lifecycleRef.current) {
    lifecycleRef.current = createSessionLifecycle({
      loadSession: loadAuthSession,
      updateTokens: updateAuthTokens,
      updateSessionMeta: updateAuthSessionMeta,
      clearSession: clearAuthSession,
      fetchMe,
      refreshWithToken: refreshAuthToken,
      setAuthToken,
      getAuthTokenSync,
      noteServerRole,
      clearNotificationSession,
      clearPushSession,
      invalidateBuyerMode,
      isTokenExpiringSoon,
      toUser,
    });
  }

  // Register single-flight token refresh & 401 cleanup handlers BEFORE startup
  // restoration runs so any 401 during `/auth/me` can refresh seamlessly when a
  // refresh token exists and clear stale state when invalid/revoked.
  useEffect(() => {
    setRefreshSessionHandler(() => lifecycleRef.current.refreshOnce());
    setUnauthorizedHandler(() => {
      if (!getAuthTokenSync()) return;
      setAuthToken(null);
      setUser(null);
      setSavedLocation(null);
      clearCachedUserLocation().catch(() => {});
      clearAuthSession().catch(() => {});
      // The expired session's notification rows must not linger.
      clearNotificationSession();
      clearPushSession();
      invalidateBuyerMode();
      setSessionVersion((v) => v + 1);
    });
    return () => {
      setRefreshSessionHandler(null);
      setUnauthorizedHandler(null);
    };
  }, []);

  // Restore saved session from SecureStore before rendering Login/Home so
  // closing, force-stopping, or restarting the phone keeps the user signed in.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await lifecycleRef.current.restoreSession();
        if (cancelled) return;
        if (res && res.authenticated) {
          const restoredUser = res.offlineFallback ? res.user : toUser(res.me, res.local);
          await hydrateVisitedRolesForUser(restoredUser, { fetchHistory: false });
          if (cancelled) return;
          setUser(restoredUser);
          setSessionVersion((v) => v + 1);
        } else {
          visitedRolesRef.current = {};
          setVisitedRoles({});
          setUser(null);
        }
      } catch {
        setAuthToken(null);
        clearAuthSession().catch(() => {});
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep persisted role + in-memory user role synced when switching between
  // Buyer, Owner, and Dealer modes without touching stored tokens.
  useEffect(() => {
    return subscribeServerRole((state) => {
      if (!state || !state.known || !getAuthTokenSync()) return;
      const nextRole = state.role ?? null;
      setUser((prev) => {
        if (!prev) return prev;
        if (prev.role === nextRole) return prev;
        return { ...prev, role: nextRole };
      });
      updateAuthSessionMeta({ role: nextRole }).catch(() => {});
    });
  }, []);

  const loginWithToken = useCallback(async (access_token, local) => {
    // If switching accounts directly without calling logout(), deactivate the
    // previous user's registered push device using its own token snapshot first.
    const prevPushSnapshot = preparePushLogout();
    const prevPushToken = getAuthTokenSync();
    if (prevPushSnapshot && prevPushToken) {
      deactivatePushForLogout(prevPushSnapshot, prevPushToken).catch(() => {});
    }
    // A previous account's notifications (and any request still in flight
    // for it) must never surface in this session: drop them before the new
    // token exists. The session sync re-binds the store to this account.
    clearNotificationSession();
    // The new token's role is unknown until /auth/me answers; this also makes
    // any role answer still in flight for the previous session stale.
    invalidateBuyerMode();
    setAuthToken(access_token);
    try {
      let me = await fetchMe();
      if (me.role == null) {
        // Role-less account: initialize to BUYER (the default for new
        // users). Existing BUYER/OWNER/BROKER roles are never overwritten
        // here. Best-effort: if the POST fails, login still succeeds with
        // the role-less profile and buyer fetches stay gated off.
        try {
          await setMyRole("BUYER");
          me = await fetchMe();
        } catch {
          // keep the fetched profile; role-gated UI degrades gracefully
        }
      }
      const u = toUser(me, local);
      const localMeta = {
        phone: u.phone || "",
        countryCode: u.countryCode || "",
      };
      await saveAuthSession({
        accessToken: access_token,
        refreshToken: (local && local.refreshToken) || null,
        expiresIn: local && local.expiresIn,
        user: u,
        local: localMeta,
      });
      // Seed the confirmed server role (it may be OWNER if this account was
      // last used in owner mode — the buyer-mode guard must not assume BUYER).
      noteServerRole(me && me.role);
      await hydrateVisitedRolesForUser(u, { fetchHistory: true });
      setUser(u);
      const nextLoc = u.savedLocation || (await loadCachedUserLocation(u.id).catch(() => null));
      setSavedLocation(nextLoc || null);
      if (u.savedLocation) {
        saveCachedUserLocation(u.savedLocation).catch(() => {});
      }
      // New session: account-scoped stores drop the previous account's data.
      setSessionVersion((v) => v + 1);
      return u;
    } catch (e) {
      setAuthToken(null);
      clearAuthSession().catch(() => {});
      setUser(null);
      throw e;
    }
  }, []);

  const saveProfileName = useCallback(async (firstName, lastName) => {
    const combined = `${(firstName || "").trim()} ${(lastName || "").trim()}`.trim();
    if (!combined) throw new Error("Name cannot be empty");
    const updatedMe = await updateProfileName(combined);
    const prev = userRef.current;
    const nextUser = toUser(updatedMe, {
      phone: prev?.phone,
      countryCode: prev?.countryCode,
      firstName,
      lastName,
    });
    setUser(nextUser);
    updateAuthSessionMeta({
      user: nextUser,
      role: nextUser.role,
      capabilities: nextUser.capabilities,
    }).catch(() => {});
    return nextUser;
  }, []);

  // Saves the contact email (PATCH /users/me) and keeps the rest of the
  // user (phone, local name parts) as-is.
  const saveProfileEmail = useCallback(async (email) => {
    const updatedMe = await updateProfileEmail((email || "").trim());
    const prev = userRef.current;
    if (prev) {
      const nextUser = { ...prev, email: updatedMe.email || null };
      setUser(nextUser);
      updateAuthSessionMeta({ user: nextUser }).catch(() => {});
    }
    return updatedMe.email || null;
  }, []);

  // Completes onboarding profile. Backend grants BUYER + OWNER roles and
  // activates both Free Plans automatically with BUYER as default active role.
  const completeOnboarding = useCallback(async ({ firstName, lastName, email, phone, role, registrationToken }) => {
    const combined = `${(firstName || "").trim()} ${(lastName || "").trim()}`.trim();
    if (!combined) throw new Error("Name cannot be empty");
    let updatedMe;
    if (registrationToken) {
      const resp = await completeEmailRegistration({
        registrationToken,
        displayName: combined,
        phone: phone && String(phone).trim() ? String(phone).trim() : "",
        ...(role ? { role } : {}),
      });
      const tok = resp?.token;
      updatedMe = resp?.user;
      if (!tok?.access_token || !updatedMe) {
        throw new Error("Could not complete registration. Please try again.");
      }
      await loginWithToken(tok.access_token, {
        phone: updatedMe.phone || phone || "",
        countryCode: userRef.current?.countryCode || "+91",
        refreshToken: tok.refresh_token ?? null,
        expiresIn: tok.expires_in ?? null,
      });
    } else {
      updatedMe = await completeRegistration({
        displayName: combined,
        email: email && String(email).trim() ? String(email).trim() : null,
        phone: phone && String(phone).trim() ? String(phone).trim() : null,
        ...(role ? { role } : {}),
      });
    }
    const prev = userRef.current;
    noteServerRole(updatedMe && updatedMe.role);
    const nextUser = toUser(updatedMe, {
      phone: (updatedMe && updatedMe.phone) || phone || prev?.phone,
      countryCode: prev?.countryCode,
      firstName,
      lastName,
    });
    setUser(nextUser);
    updateAuthSessionMeta({
      user: nextUser,
      role: nextUser.role,
      capabilities: nextUser.capabilities,
      local: {
        phone: nextUser.phone || "",
        countryCode: nextUser.countryCode || "",
      },
    }).catch(() => {});
    return nextUser;
  }, [loginWithToken]);

  const setLocalProfileName = useCallback((firstName, lastName) => {
    setUser((prev) => {
      if (!prev) return prev;
      const name = `${(firstName || "").trim()} ${(lastName || "").trim()}`.trim() || prev.name;
      return { ...prev, firstName: firstName || "", lastName: lastName || "", name };
    });
  }, []);

  const refreshMe = useCallback(async () => {
    // Epoch-checked: a profile answer that started before a logout, new login
    // or uncertain role switch must not be recorded as the current role.
    const startEpoch = getRoleEpoch();
    const me = await fetchMe();
    noteServerRoleIfCurrent(me && me.role, startEpoch);
    const prev = userRef.current;
    const serverUser = toUser(me, null);
    const prevCombined = `${prev?.firstName || ""} ${prev?.lastName || ""}`.trim();
    const keepSplitParts = Boolean(prevCombined && prevCombined === serverUser.name);
    const mergedUser = {
      ...serverUser,
      phone: serverUser.phone || prev?.phone || "",
      countryCode: prev?.countryCode || "",
      firstName: keepSplitParts ? (prev?.firstName || "") : serverUser.firstName,
      lastName: keepSplitParts ? (prev?.lastName || "") : serverUser.lastName,
    };
    mergedUser.name =
      `${mergedUser.firstName} ${mergedUser.lastName}`.trim() || serverUser.name;
    setUser(mergedUser);
    if ("saved_location" in (me || {})) {
      const nextLoc = me.saved_location || null;
      setSavedLocation(nextLoc);
      saveCachedUserLocation(nextLoc).catch(() => {});
    }
    updateAuthSessionMeta({
      user: mergedUser,
      role: me?.role ?? mergedUser.role,
      capabilities: me?.capabilities ?? mergedUser.capabilities,
    }).catch(() => {});
    return me;
  }, []);

  /**
   * Sign out.
   *
   * Explicitly clears both in-memory credentials and persistent SecureStore
   * session entries, revokes refresh tokens on the server best-effort via
   * POST /auth/logout, deactivates the push device registration, clears
   * notification/role/continuation caches, bumps sessionVersion so all
   * account-scoped stores drop cached data, and resets navigation to Login.
   *
   * It never throws and never leaves a falsely authenticated session: local
   * tokens are cleared first so network or navigation errors cannot keep the
   * user signed in.
   */
  const logout = useCallback(async () => {
    // Capture the signing-out user's registered push device + token snapshot
    // before clearing credentials so DELETE /users/me/push/devices/{id} and
    // POST /auth/logout run cleanly for the leaving user only.
    const pushSnapshot = preparePushLogout();
    const logoutAuthToken = getAuthTokenSync();
    // Credentials first: from here on the session is genuinely unauthenticated.
    setAuthToken(null);
    setUser(null);
    setSavedLocation(null);
    clearCachedUserLocation().catch(() => {});
    clearLocationOnboardingSkipped().catch(() => {});
    // Notification rows and unread counts belong to the account that just
    // left; clearing synchronously also invalidates its in-flight requests.
    clearNotificationSession();
    // The cached server role belonged to the account that just left.
    invalidateBuyerMode();
    // The queued continuation belongs to the account that just left.
    try {
      continuationStore.clear();
    } catch {
      // ignore: clearing an empty store must never break sign-out
    }
    // Announce the new (logged-out) session to every account-scoped store.
    setSessionVersion((v) => v + 1);
    // Clear persisted SecureStore tokens and cached user metadata.
    try {
      await clearAuthSession();
    } catch {
      // ignore: never block logout if secure storage cleanup rejects
    }
    if (logoutAuthToken) {
      logoutServerSession(logoutAuthToken).catch(() => {});
    }
    deactivatePushForLogout(pushSnapshot, logoutAuthToken).catch(() => {});
    // Land on the logged-out auth entry route (no protected screen on the
    // stack, so Back cannot return to one).
    try {
      resetToLogin();
    } catch {
      // Navigation may not be mounted yet; the AppNavigator session effect
      // performs the same reset as soon as the auth state settles.
    }
  }, []);

  /**
   * Finalize local cleanup right after confirmed permanent account deletion.
   * Refresh tokens and push registrations have already been wiped on the
   * backend inside the deletion transaction, so no server logout call runs.
   */
  const completeDeletedAccountSession = useCallback(async () => {
    setAuthToken(null);
    setUser(null);
    setSavedLocation(null);
    clearCachedUserLocation().catch(() => {});
    clearLocationOnboardingSkipped().catch(() => {});
    clearNotificationSession();
    clearPushSession();
    invalidateBuyerMode();
    try {
      continuationStore.clear();
    } catch {
      // ignore empty store cleanup errors
    }
    setSessionVersion((v) => v + 1);
    try {
      await clearAuthSession();
    } catch {
      // ignore secure storage cleanup errors
    }
    try {
      resetToLogin();
    } catch {
      // Navigation effect handles reset when auth state updates
    }
  }, []);

  const saveUserLocation = useCallback(async (payload) => {
    const saved = await saveMyLocation(payload);
    setSavedLocation(saved);
    setUser((prev) => (prev ? { ...prev, savedLocation: saved } : prev));
    await saveCachedUserLocation(saved).catch(() => {});
    return saved;
  }, []);

  const removeUserLocation = useCallback(async () => {
    await deleteMyLocation();
    setSavedLocation(null);
    setUser((prev) => (prev ? { ...prev, savedLocation: null } : prev));
    await clearCachedUserLocation().catch(() => {});
  }, []);

  const refreshUserLocation = useCallback(async () => {
    if (!getAuthTokenSync()) return null;
    const loc = await getMyLocation();
    setSavedLocation(loc || null);
    setUser((prev) => (prev ? { ...prev, savedLocation: loc || null } : prev));
    await saveCachedUserLocation(loc || null).catch(() => {});
    return loc || null;
  }, []);

  useEffect(() => {
    if (!user?.id) {
      setSavedLocation(null);
      return undefined;
    }
    if (user.savedLocation) {
      setSavedLocation(user.savedLocation);
      saveCachedUserLocation(user.savedLocation).catch(() => {});
      return undefined;
    }
    let cancelled = false;
    loadCachedUserLocation(user.id)
      .then((cached) => {
        if (!cancelled && cached) setSavedLocation(cached);
      })
      .catch(() => {});
    if (getAuthTokenSync()) {
      getMyLocation()
        .then((loc) => {
          if (cancelled) return;
          setSavedLocation(loc || null);
          saveCachedUserLocation(loc || null).catch(() => {});
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [user?.id, user?.savedLocation]);

  const setPendingAction = useCallback((fn) => {
    continuationStore.set(fn);
  }, []);

  const consumePendingAction = useCallback(() => {
    return continuationStore.consume();
  }, []);

  const clearPendingAction = useCallback(() => {
    continuationStore.clear();
  }, []);

  const value = useMemo(
    () => ({
      user,
      savedLocation,
      isAuthenticated: !!user,
      isLoading,
      sessionVersion,
      visitedRoles,
      markRoleVisited,
      loginWithToken,
      saveProfileName,
      saveProfileEmail,
      completeOnboarding,
      setLocalProfileName,
      refreshMe,
      saveUserLocation,
      removeUserLocation,
      refreshUserLocation,
      logout,
      completeDeletedAccountSession,
      setPendingAction,
      consumePendingAction,
      clearPendingAction,
    }),
    [user, savedLocation, isLoading, sessionVersion, visitedRoles, markRoleVisited, loginWithToken, saveProfileName, saveProfileEmail, completeOnboarding, setLocalProfileName, refreshMe, saveUserLocation, removeUserLocation, refreshUserLocation, logout, completeDeletedAccountSession, setPendingAction, consumePendingAction, clearPendingAction]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
