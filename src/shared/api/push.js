/**
 * RESTAMP push notifications API (notification system Phase 4, mobile).
 *
 * Backend contract (verified against Restamp-backend/app/routers/push.py
 * and Restamp-backend/app/schemas.py):
 *
 * - GET    /users/me/push
 *            -> { available: boolean, devices: PushDeviceOut[], preferences: { enquiries, visits, listings } }
 * - PUT    /users/me/push/preferences { enquiries, visits, listings }
 *            -> PushStatusOut
 * - POST   /users/me/push/devices { token, platform, app_version?, device_name? }
 *            -> PushDeviceOut (201; 422 on invalid Expo token or platform)
 * - DELETE /users/me/push/devices/{device_id}
 *            -> 204 (null; idempotent deactivation, 404 on foreign device)
 *
 * Authentication: every endpoint requires the caller's Bearer JWT and is
 * strictly user-scoped server-side. Raw tokens are sent only in POST body and
 * are never returned, logged, or echoed by the server.
 */
import { apiDelete, apiGetAuth, apiPost, apiPutAuth } from "./client.js";
import { checkedDeviceId, checkedPlatform, checkedPushToken } from "../data/pushCore.js";

/** @returns {Promise<{ available: boolean, devices: object[], preferences: { enquiries: boolean, visits: boolean, listings: boolean } }>} */
export async function fetchPushStatus() {
  return apiGetAuth("/users/me/push");
}

/** @returns {Promise<{ available: boolean, devices: object[], preferences: { enquiries: boolean, visits: boolean, listings: boolean } }>} */
export async function savePushPreferences({ enquiries, visits, listings }) {
  return apiPutAuth("/users/me/push/preferences", {
    enquiries: enquiries !== false,
    visits: visits !== false,
    listings: listings !== false,
  });
}

/**
 * Register or refresh the current physical device's Expo push token.
 * Passing the same token when switching accounts transfers ownership to the
 * authenticated user on the backend.
 */
export async function registerPushDevice({ token, platform, appVersion = null, deviceName = null }) {
  const validToken = checkedPushToken(token);
  const validPlatform = checkedPlatform(platform);
  const body = {
    token: validToken,
    platform: validPlatform,
  };
  if (typeof appVersion === "string" && appVersion.trim()) {
    body.app_version = appVersion.trim().slice(0, 50);
  }
  if (typeof deviceName === "string" && deviceName.trim()) {
    body.device_name = deviceName.trim().slice(0, 100);
  }
  return apiPost("/users/me/push/devices", body);
}

/**
 * Deactivate a registered push device on logout.
 * Optional `authToken` allows authenticating the DELETE call safely while
 * synchronous logout has already cleared the in-memory client token.
 */
export async function deactivatePushDevice(deviceId, authToken = null) {
  const id = checkedDeviceId(deviceId);
  const extraHeaders = authToken ? { Authorization: `Bearer ${authToken}` } : undefined;
  return apiDelete(`/users/me/push/devices/${id}`, extraHeaders);
}
