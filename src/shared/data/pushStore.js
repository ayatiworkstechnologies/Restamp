/**
 * Session-scoped client push notification store (Phase 4, mobile).
 *
 * Source of truth for device registration state and push preferences is the
 * backend (`/users/me/push`, `/users/me/push/devices`, `/users/me/push/preferences`).
 *
 * Security & account isolation invariants:
 * - Bound to one authenticated `userId` (`syncPushSession(userId)`). Switching
 *   accounts or logging out clears cached devices/preferences synchronously and
 *   bumps `generation` so late responses from an older account never overwrite
 *   the current session.
 * - Duplicate registration prevention: once `(userId, token)` is registered and
 *   active, repeated focus/renders do not hit `POST /users/me/push/devices` again
 *   unless the OS rotates the token (`handlePushTokenRefresh`).
 * - Logout cleanup: `preparePushLogout()` captures `{ userId, deviceId }` and
 *   clears local state synchronously; `deactivatePushForLogout(snapshot, token)`
 *   calls `DELETE /users/me/push/devices/{deviceId}` using the signing-out
 *   user's token so no other user's registration is ever touched.
 * - Runtime dependency injection allows full Node testing without React Native.
 */
import * as defaultApi from "../api/push.js";
import {
  DEFAULT_EAS_PROJECT_ID,
  DEFAULT_PUSH_PREFERENCES,
  isPushFeatureEnabled,
  isValidExpoPushToken,
  maskExpoPushToken,
  normalizePushPreferences,
  pushErrorMessage,
  toPushStatus,
} from "./pushCore.js";

let api = defaultApi;
let runtime = null;

let generation = 0;
let sessionUserId = null;
let status = null; // { available, devices, preferences }
let permissionStatus = "unknown"; // "unknown" | "granted" | "denied" | "undetermined" | "unavailable"
let isPhysicalDevice = null;
let platform = null;
let deviceId = null;
let deviceToken = null; // kept in-memory only for dedupe/refresh; never logged
let registeredKey = null; // `${userId}:${token}`
let loading = false;
let registering = false;
let savingPrefs = false;
let error = null;
let lastPromptedUserId = null;
let registerInFlight = null;
let statusInFlight = null;
let listeners = [];

function resetSessionState() {
  generation += 1;
  status = null;
  deviceId = null;
  deviceToken = null;
  registeredKey = null;
  loading = false;
  registering = false;
  savingPrefs = false;
  error = null;
  lastPromptedUserId = null;
  registerInFlight = null;
  statusInFlight = null;
}

export function getPushState() {
  const activeDevices = status ? status.devices.filter((d) => d.status === "ACTIVE") : [];
  return {
    userId: sessionUserId,
    featureEnabled: isPushFeatureEnabled(),
    available: status ? status.available : null,
    preferences: status ? { ...status.preferences } : { ...DEFAULT_PUSH_PREFERENCES },
    devices: status ? [...status.devices] : [],
    activeDeviceCount: activeDevices.length,
    deviceId,
    registered: !!(sessionUserId != null && registeredKey && deviceId != null),
    permissionStatus,
    isPhysicalDevice,
    platform,
    loading,
    registering,
    savingPrefs,
    error,
  };
}

function notify() {
  const snapshot = getPushState();
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // listener failure never breaks store updates
    }
  });
}

export function subscribePush(fn) {
  if (typeof fn !== "function") return () => {};
  listeners.push(fn);
  return () => {
    listeners = listeners.filter((l) => l !== fn);
  };
}

export function setPushRuntime(nextRuntime) {
  runtime = nextRuntime || null;
}

/** Bind store cleanly to a signed-in userId (`null` when signed out). */
export function syncPushSession(nextUserId) {
  const uid = Number.isInteger(Number(nextUserId)) && Number(nextUserId) > 0 ? Number(nextUserId) : null;
  if (uid === sessionUserId) return;
  sessionUserId = uid;
  resetSessionState();
  notify();
}

/** Expired session / 401 cleanup: drop cached state synchronously, no API call. */
export function clearPushSession() {
  sessionUserId = null;
  resetSessionState();
  notify();
}

/**
 * Capture the active device belonging to the signing-out session and reset
 * local state immediately so the next account starts clean.
 */
export function preparePushLogout() {
  const snapshot =
    sessionUserId != null && deviceId != null
      ? { userId: sessionUserId, deviceId }
      : null;
  sessionUserId = null;
  resetSessionState();
  notify();
  return snapshot;
}

/**
 * Best-effort deactivation on the backend using the signing-out account's token.
 * Safe to invoke after `setAuthToken(null)` because `authToken` is passed explicitly.
 */
export async function deactivatePushForLogout(snapshot, authToken) {
  if (!snapshot || !snapshot.deviceId || !authToken) return { ok: true, skipped: true };
  try {
    await api.deactivatePushDevice(snapshot.deviceId, authToken);
    return { ok: true };
  } catch (e) {
    // 404 means already gone or claimed by another account; never error logout.
    if (e && (e.kind === "missing" || e.status === 404)) {
      return { ok: true, alreadyGone: true };
    }
    return { ok: false, error: pushErrorMessage(e, "deactivate") };
  }
}

/** Refresh backend push status & preferences for the signed-in user. */
export async function refreshPushStatus({ silent = false } = {}) {
  if (sessionUserId == null) return { ok: false, kind: "login" };
  if (statusInFlight) return statusInFlight;
  const gen = generation;
  if (!silent && !status) {
    loading = true;
    error = null;
    notify();
  }
  const p = api
    .fetchPushStatus()
    .then((raw) => {
      if (gen !== generation) return { ok: false, kind: "stale" };
      const parsed = toPushStatus(raw);
      status = parsed;
      loading = false;
      error = null;
      // Match the current device if registered on server and active
      if (deviceToken) {
        const prefix = maskExpoPushToken(deviceToken);
        const match = parsed.devices.find((d) => d.status === "ACTIVE" && d.tokenPrefix === prefix);
        if (match) {
          deviceId = match.id;
          registeredKey = `${sessionUserId}:${deviceToken}`;
        }
      }
      notify();
      return { ok: true, status: parsed };
    })
    .catch((e) => {
      if (gen !== generation) return { ok: false, kind: "stale" };
      loading = false;
      error = pushErrorMessage(e, "load");
      notify();
      return { ok: false, error };
    })
    .finally(() => {
      if (statusInFlight === p) statusInFlight = null;
    });
  statusInFlight = p;
  return p;
}

/**
 * Full device registration flow:
 * 1. Check feature flag & physical device & native platform (ios/android).
 * 2. Configure Android default notification channel.
 * 3. Check/request OS notification permissions.
 * 4. Generate Expo push token with the configured EAS projectId.
 * 5. Register/refresh via POST /users/me/push/devices (deduped per user+token).
 * 6. Fetch push preferences & status from GET /users/me/push.
 */
export async function registerCurrentPushDevice({ promptIfNeeded = false } = {}) {
  if (sessionUserId == null) return { ok: false, kind: "login" };
  if (!isPushFeatureEnabled()) {
    return { ok: false, skipped: true, reason: "feature_disabled" };
  }
  if (registerInFlight) return registerInFlight;

  const gen = generation;
  const uid = sessionUserId;

  const run = async () => {
    const rt = runtime;
    if (!rt) {
      permissionStatus = "unavailable";
      notify();
      return { ok: false, skipped: true, reason: "no_runtime" };
    }

    const plat = rt.getPlatform ? rt.getPlatform() : null;
    platform = plat === "ios" || plat === "android" ? plat : null;
    if (!platform) {
      permissionStatus = "unavailable";
      notify();
      return { ok: false, skipped: true, reason: "unsupported_platform" };
    }

    const physical = rt.isPhysicalDevice ? await rt.isPhysicalDevice() : false;
    isPhysicalDevice = !!physical;
    if (gen !== generation) return { ok: false, kind: "stale" };
    if (!physical) {
      permissionStatus = "unavailable";
      notify();
      // Still restore server preferences even on simulator/emulator
      await refreshPushStatus({ silent: true });
      return { ok: false, skipped: true, reason: "simulator" };
    }

    registering = true;
    error = null;
    notify();

    try {
      if (platform === "android" && rt.setupAndroidChannel) {
        await rt.setupAndroidChannel();
      }
      if (gen !== generation) return { ok: false, kind: "stale" };

      let perm = rt.getPermissionStatus ? await rt.getPermissionStatus() : "undetermined";
      if (perm !== "granted") {
        const shouldPrompt =
          promptIfNeeded || (perm === "undetermined" && lastPromptedUserId !== uid);
        if (shouldPrompt && rt.requestPermission) {
          lastPromptedUserId = uid;
          perm = await rt.requestPermission();
        }
      }
      if (gen !== generation) return { ok: false, kind: "stale" };
      permissionStatus = perm || "denied";

      if (permissionStatus !== "granted") {
        registering = false;
        notify();
        await refreshPushStatus({ silent: true });
        return { ok: false, skipped: true, reason: "permission_denied", permissionStatus };
      }

      const projectId = (rt.getProjectId && rt.getProjectId()) || DEFAULT_EAS_PROJECT_ID;
      const token = rt.getExpoPushToken ? await rt.getExpoPushToken(projectId) : null;
      if (gen !== generation) return { ok: false, kind: "stale" };

      if (!isValidExpoPushToken(token)) {
        registering = false;
        error = "Couldn't obtain a valid push token for this device.";
        notify();
        await refreshPushStatus({ silent: true });
        return { ok: false, reason: "invalid_token", error };
      }

      const nextKey = `${uid}:${token}`;
      if (registeredKey === nextKey && deviceId != null) {
        registering = false;
        notify();
        if (!status) await refreshPushStatus({ silent: true });
        return { ok: true, deduped: true, deviceId };
      }

      const meta = rt.getDeviceMetadata ? rt.getDeviceMetadata() : {};
      const registered = await api.registerPushDevice({
        token,
        platform,
        appVersion: meta.appVersion || null,
        deviceName: meta.deviceName || null,
      });
      if (gen !== generation) return { ok: false, kind: "stale" };

      deviceToken = token;
      deviceId = registered && registered.id ? Number(registered.id) : null;
      registeredKey = deviceId != null ? nextKey : null;
      registering = false;
      notify();

      await refreshPushStatus({ silent: true });
      return { ok: true, deviceId };
    } catch (e) {
      if (gen !== generation) return { ok: false, kind: "stale" };
      registering = false;
      error = pushErrorMessage(e, "register");
      notify();
      return { ok: false, error };
    }
  };

  const tracked = run().finally(() => {
    if (registerInFlight === tracked) registerInFlight = null;
  });
  registerInFlight = tracked;
  return tracked;
}

/**
 * Called when Expo / APNs / FCM rotates the push token while app is running.
 * Note: Expo's `addPushTokenListener` emits the raw native DevicePushToken, so
 * when no valid Expo token is passed directly, we re-fetch the refreshed Expo
 * push token from the runtime before registering with the backend.
 */
export async function handlePushTokenRefresh(nextToken = null) {
  if (sessionUserId == null || !isPushFeatureEnabled()) return { ok: false, skipped: true };
  const rt = runtime;
  const plat = rt && rt.getPlatform ? rt.getPlatform() : platform;
  if (plat !== "ios" && plat !== "android") return { ok: false, reason: "unsupported_platform" };

  let resolvedToken = isValidExpoPushToken(nextToken) ? nextToken.trim() : null;
  if (!resolvedToken && rt && rt.getExpoPushToken) {
    try {
      const projectId = (rt.getProjectId && rt.getProjectId()) || DEFAULT_EAS_PROJECT_ID;
      resolvedToken = await rt.getExpoPushToken(projectId);
    } catch {
      resolvedToken = null;
    }
  }
  if (!isValidExpoPushToken(resolvedToken)) return { ok: false, reason: "invalid_token" };

  const targetKey = `${sessionUserId}:${resolvedToken}`;
  if (registeredKey === targetKey && deviceId != null) {
    return { ok: true, deduped: true, deviceId };
  }

  const gen = generation;
  const uid = sessionUserId;
  try {
    const meta = rt && rt.getDeviceMetadata ? rt.getDeviceMetadata() : {};
    const registered = await api.registerPushDevice({
      token: resolvedToken,
      platform: plat,
      appVersion: meta.appVersion || null,
      deviceName: meta.deviceName || null,
    });
    if (gen !== generation) return { ok: false, kind: "stale" };
    deviceToken = resolvedToken;
    deviceId = registered && registered.id ? Number(registered.id) : null;
    registeredKey = deviceId != null ? `${uid}:${resolvedToken}` : null;
    error = null;
    notify();
    await refreshPushStatus({ silent: true });
    return { ok: true, deviceId };
  } catch (e) {
    if (gen !== generation) return { ok: false, kind: "stale" };
    error = pushErrorMessage(e, "register");
    notify();
    return { ok: false, error };
  }
}

/** Update backend push category preferences (`{ enquiries, visits, listings }`). */
export async function updatePushPreferences(partialOrFull) {
  if (sessionUserId == null) return { ok: false, kind: "login", error: "Please sign in first." };
  if (savingPrefs) return { ok: false, busy: true };
  const current = status ? status.preferences : DEFAULT_PUSH_PREFERENCES;
  const next = normalizePushPreferences({ ...current, ...(partialOrFull || {}) });

  const gen = generation;
  savingPrefs = true;
  error = null;
  notify();

  try {
    const raw = await api.savePushPreferences(next);
    if (gen !== generation) return { ok: false, kind: "stale" };
    const parsed = toPushStatus(raw);
    status = parsed;
    savingPrefs = false;
    notify();
    return { ok: true, status: parsed };
  } catch (e) {
    if (gen !== generation) return { ok: false, kind: "stale" };
    savingPrefs = false;
    const msg = pushErrorMessage(e, "prefs");
    error = msg;
    notify();
    return { ok: false, error: msg };
  }
}

// --- Test seams ---------------------------------------------------------------

export function __setPushApiForTests(fake) {
  api = fake || defaultApi;
}

export function __setPushRuntimeForTests(fakeRuntime) {
  runtime = fakeRuntime || null;
}

export function __resetPushStoreForTests() {
  sessionUserId = null;
  permissionStatus = "unknown";
  isPhysicalDevice = null;
  platform = null;
  resetSessionState();
  notify();
}
