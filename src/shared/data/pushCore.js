/**
 * Pure push-notification domain logic (no React / React Native / Expo imports)
 * so every token check, preference state, error helper and tap-navigation plan
 * can be verified cleanly with plain Node tests.
 */
import { resolveNotificationTarget, streamIncludesAudience } from "./notificationsCore.js";

// Mirrors backend app/services/push.py `_TOKEN_RE`
export const EXPO_PUSH_TOKEN_RE = /^Expo(nent)?PushToken\[[0-9a-zA-Z_\-]{20,80}\]$/;
export const PUSH_PLATFORMS = ["ios", "android"];
export const ANDROID_DEFAULT_CHANNEL_ID = "restamp-default";
export const DEFAULT_EAS_PROJECT_ID = "4923b31d-379d-4763-95cb-a95b7245cf3d";

export const PUSH_PREFERENCE_ITEMS = [
  { key: "enquiries", label: "Enquiries & replies", hint: "New buyer enquiries, replies and lead updates" },
  { key: "visits", label: "Site visits", hint: "Visit requests, proposals, confirmations and reminders" },
  { key: "listings", label: "Listing updates", hint: "Verification results for your listings" },
];

export const DEFAULT_PUSH_PREFERENCES = Object.freeze({
  enquiries: true,
  visits: true,
  listings: true,
});

/** True unless EXPO_PUBLIC_PUSH_ENABLED is explicitly "0" or "false". */
export function isPushFeatureEnabled(envValue = readPushEnv()) {
  if (envValue == null || String(envValue).trim() === "") return true;
  const norm = String(envValue).trim().toLowerCase();
  return norm !== "0" && norm !== "false" && norm !== "off" && norm !== "no";
}

function readPushEnv() {
  if (typeof process !== "undefined" && process.env) {
    return process.env.EXPO_PUBLIC_PUSH_ENABLED;
  }
  return undefined;
}

export function isValidExpoPushToken(token) {
  return typeof token === "string" && EXPO_PUSH_TOKEN_RE.test(token.trim());
}

export function checkedPushToken(token) {
  const normalized = String(token || "").trim();
  if (!isValidExpoPushToken(normalized)) {
    throw new Error("Invalid Expo push token");
  }
  return normalized;
}

export function checkedPlatform(platform) {
  const normalized = String(platform || "").trim().toLowerCase();
  if (!PUSH_PLATFORMS.includes(normalized)) {
    throw new Error("Unsupported push platform");
  }
  return normalized;
}

export function checkedDeviceId(deviceId) {
  const n = Number(deviceId);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error("Invalid push device id");
  }
  return n;
}

/** Matches backend mask_token() so we can match active server devices safely. */
export function maskExpoPushToken(token) {
  const normalized = String(token || "").trim();
  if (!normalized) return "";
  if (normalized.length > 24) {
    return `${normalized.slice(0, 20)}…${normalized.slice(-4)}`;
  }
  return `${normalized.slice(0, 4)}…`;
}

export function normalizePushPreferences(raw) {
  const p = raw && typeof raw === "object" ? raw : {};
  return {
    enquiries: p.enquiries !== false,
    visits: p.visits !== false,
    listings: p.listings !== false,
  };
}

export function areAnyPushPreferencesEnabled(preferences) {
  const p = normalizePushPreferences(preferences);
  return p.enquiries || p.visits || p.listings;
}

export function areAllPushPreferencesEnabled(preferences) {
  const p = normalizePushPreferences(preferences);
  return p.enquiries && p.visits && p.listings;
}

export function toggleAllPushPreferences(enabled) {
  const v = !!enabled;
  return { enquiries: v, visits: v, listings: v };
}

export function toPushDevice(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = Number(raw.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  return {
    id,
    platform: raw.platform === "ios" || raw.platform === "android" ? raw.platform : null,
    status: String(raw.status || "INACTIVE"),
    invalidReason: typeof raw.invalid_reason === "string" ? raw.invalid_reason : null,
    tokenPrefix: typeof raw.token_prefix === "string" ? raw.token_prefix : null,
    appVersion: typeof raw.app_version === "string" ? raw.app_version : null,
    deviceName: typeof raw.device_name === "string" ? raw.device_name : null,
    registeredAt: typeof raw.registered_at === "string" ? raw.registered_at : null,
    refreshedAt: typeof raw.refreshed_at === "string" ? raw.refreshed_at : null,
  };
}

export function toPushStatus(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const devices = Array.isArray(r.devices) ? r.devices.map(toPushDevice).filter(Boolean) : [];
  return {
    available: r.available === true,
    devices,
    preferences: normalizePushPreferences(r.preferences),
  };
}

export function pushErrorMessage(error, action) {
  const kind = error && error.kind;
  const status = error && error.status;
  if (kind === "offline" || kind === "timeout") {
    return "Couldn't reach the server. Check your connection and try again.";
  }
  if (kind === "login" || status === 401) {
    return "Your session has expired. Please log in again.";
  }
  if (kind === "denied" || status === 403) {
    return "Your account cannot update push notification settings right now.";
  }
  if (action === "register" && (status === 422 || kind === "validation")) {
    return "This device's push token could not be verified.";
  }
  if (action === "load") return "Couldn't load push notification settings.";
  if (action === "prefs") return "Couldn't save your push notification preferences.";
  if (action === "register") return "Couldn't register this device for push notifications.";
  return "Something went wrong. Please try again.";
}

function positiveIdOrNull(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const VALID_TARGETS = ["OWNER_LEAD", "BUYER_ENQUIRY", "OWNER_VISIT", "BUYER_VISIT", "OWNER_LISTING", "NONE"];

/**
 * Derive a safe navigation plan from an Expo push notification's `data` payload
 * and the caller's server-confirmed notification audience ("BUYER", "OWNER",
 * "BUYER+OWNER", or null).
 *
 * Rules:
 * - Never trusts arbitrary route names in the payload.
 * - Never navigates to an owner/buyer screen outside the signed-in role's
 *   allowed stream (`resolveNotificationTarget` enforces this).
 * - If the push payload contains an entity id (e.g. `visit_id`, `enquiry_id`,
 *   `entity_id`, `property_listing_id`, `id`), resolves the exact target screen.
 * - If the backend sent only `{ target: "OWNER_LEAD" }` (no id), still checks
 *   role compatibility and opens the guarded `"Notifications"` inbox so the user
 *   lands on the real notification list without guessing an id.
 */
export function extractPushNavPlan(data, currentAudience, focusAt = Date.now()) {
  const payload = data && typeof data === "object" ? data : {};
  const rawTarget = typeof payload.target === "string" ? payload.target.trim().toUpperCase() : "NONE";
  const targetKind = VALID_TARGETS.includes(rawTarget) ? rawTarget : "NONE";

  let entityId = null;
  if (targetKind === "OWNER_VISIT" || targetKind === "BUYER_VISIT") {
    entityId = positiveIdOrNull(payload.visit_id ?? payload.entity_id ?? payload.id);
  } else if (targetKind === "OWNER_LEAD" || targetKind === "BUYER_ENQUIRY") {
    entityId = positiveIdOrNull(payload.enquiry_id ?? payload.lead_id ?? payload.entity_id ?? payload.id);
  } else if (targetKind === "OWNER_LISTING") {
    entityId = positiveIdOrNull(payload.property_listing_id ?? payload.listing_id ?? payload.entity_id ?? payload.id);
  }

  if (targetKind !== "NONE" && entityId != null) {
    return resolveNotificationTarget(
      {
        type: typeof payload.type === "string" ? payload.type : "",
        target: { kind: targetKind, id: entityId },
      },
      currentAudience,
      focusAt
    );
  }

  const ownerKind = targetKind === "OWNER_LEAD" || targetKind === "OWNER_VISIT" || targetKind === "OWNER_LISTING";
  const buyerKind = targetKind === "BUYER_ENQUIRY" || targetKind === "BUYER_VISIT";
  if (ownerKind && !streamIncludesAudience(currentAudience, "OWNER")) {
    return { action: "wrongMode", mode: "Owner" };
  }
  if (buyerKind && !streamIncludesAudience(currentAudience, "BUYER")) {
    return { action: "wrongMode", mode: "Buyer" };
  }

  return { action: "inbox", targetKind };
}

/** Stable identifier for deduplicating cold-start + listener notification taps. */
export function notificationResponseKey(response) {
  if (!response || typeof response !== "object") return null;
  const req = response.notification && response.notification.request;
  if (req && typeof req.identifier === "string" && req.identifier) {
    return `${req.identifier}:${response.actionIdentifier || "default"}`;
  }
  const content = req && req.content;
  const data = content && content.data ? JSON.stringify(content.data) : "";
  const date = response.notification && response.notification.date ? String(response.notification.date) : "";
  return data || date ? `${date}:${data}:${response.actionIdentifier || "default"}` : null;
}
