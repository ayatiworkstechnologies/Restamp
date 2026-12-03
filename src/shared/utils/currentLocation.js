/**
 * Optional "Use My Current Location" helper for LocationPickerModal.
 *
 * Strictly user-initiated (never runs on mount or screen load, never asks GPS
 * permission unless the owner taps the button, and never confirms the pin
 * automatically). Framework-free core logic so Node tests can verify every
 * permission/error/coordinate branch.
 */
import { isValidCoordinatePair } from "./propertyLocationCore.js";

export class CurrentLocationError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

export function mapGeolocationError(err) {
  const code = err && typeof err.code === "number" ? err.code : null;
  if (code === 1) {
    return new CurrentLocationError(
      "denied",
      "Location permission was denied. You can still search for your address manually."
    );
  }
  if (code === 2) {
    return new CurrentLocationError(
      "unavailable",
      "Your current GPS position could not be determined. Please search for your address manually."
    );
  }
  if (code === 3) {
    return new CurrentLocationError(
      "timeout",
      "Location lookup timed out. Please try again or search manually."
    );
  }
  if (err instanceof CurrentLocationError) return err;
  return new CurrentLocationError(
    "failed",
    (err && err.message) || "Could not access current location. Please search manually."
  );
}

// --- Native (Android / iOS) path: expo-location ------------------------------
// React Native has no `navigator.geolocation`, so on a device the ONLY way to
// read GPS is expo-location. Every failure gets its own kind so the owner is
// told what to do; no fallback coordinate is ever invented.

/** Time allowed for a fresh fix before giving up (GPS cold start indoors). */
export const GPS_TIMEOUT_MS = 20000;
/** On timeout, a device fix this recent and this accurate is still accepted. */
export const LAST_KNOWN_MAX_AGE_MS = 60000;
export const LAST_KNOWN_REQUIRED_ACCURACY_M = 100;

const MSG = {
  denied:
    "Location permission was denied. RESTAMP uses it only to drop the property pin where you are standing. Tap the button again to allow it, or search for the address.",
  blocked:
    "Location permission is turned off for RESTAMP. Allow it in Settings > Apps > Restamp > Permissions > Location, or search for the address.",
  services_disabled:
    "Your phone's Location (GPS) is switched off. Turn on Location and try again, or search for the address.",
  timeout:
    "Could not get a GPS fix in time. Move near a window or outdoors and try again, or search for the address.",
  unavailable:
    "Your current location is unavailable right now. Check that Location is on and try again, or search for the address.",
  module_unavailable:
    "Current location is not available in this version of the app. Please search for the address.",
  failed: "Could not get your current location. Please try again or search for the address.",
};

function locErr(kind) {
  return new CurrentLocationError(kind, MSG[kind]);
}

/** Map an expo-location rejection (Android CodedException codes) to a kind. */
export function mapExpoLocationError(err) {
  if (err instanceof CurrentLocationError) return err;
  const code = String((err && err.code) || "");
  const msg = String((err && err.message) || "").toLowerCase();
  if (code === "ERR_LOCATION_UNAUTHORIZED" || msg.includes("not authorized")) return locErr("denied");
  if (code === "ERR_LOCATION_SETTINGS_UNSATISFIED" || msg.includes("unsatisfied device settings")) {
    return locErr("services_disabled");
  }
  if (
    code === "ERR_CURRENT_LOCATION_IS_UNAVAILABLE" ||
    code === "ERR_LOCATION_UNAVAILABLE" ||
    msg.includes("location is unavailable")
  ) {
    return locErr("unavailable");
  }
  return locErr("failed");
}

const TIMEOUT = Symbol("gps-timeout");

function raceTimeout(promise, ms, timers) {
  let handle = null;
  const timeout = new Promise((resolve) => {
    handle = timers.set(() => resolve(TIMEOUT), ms);
  });
  return Promise.race([promise, timeout]).finally(() => timers.clear(handle));
}

function coordsOf(pos, source) {
  const lat = pos?.coords?.latitude;
  const lng = pos?.coords?.longitude;
  if (!isValidCoordinatePair(lat, lng)) return null;
  const acc = pos?.coords?.accuracy;
  return {
    latitude: Number(lat),
    longitude: Number(lng),
    accuracy: typeof acc === "number" && Number.isFinite(acc) ? acc : null,
    source,
  };
}

async function readWithExpoLocation(expoLoc, { platformOS, timeoutMs, timers }) {
  // 1. Permission: ask only when the system will still show the dialog.
  let perm =
    typeof expoLoc.getForegroundPermissionsAsync === "function"
      ? await expoLoc.getForegroundPermissionsAsync()
      : null;
  if (!(perm?.granted || perm?.status === "granted")) {
    if (perm && perm.canAskAgain === false) throw locErr("blocked");
    perm = await expoLoc.requestForegroundPermissionsAsync();
    if (!(perm?.granted || perm?.status === "granted")) {
      throw locErr(perm?.canAskAgain === false ? "blocked" : "denied");
    }
  }

  // 2. Device location services. On Android offer the system "turn on
  //    location" dialog; if the owner declines, say so plainly.
  if (typeof expoLoc.hasServicesEnabledAsync === "function") {
    const enabled = await expoLoc.hasServicesEnabledAsync().catch(() => true);
    if (!enabled) {
      if (platformOS === "android" && typeof expoLoc.enableNetworkProviderAsync === "function") {
        try {
          await expoLoc.enableNetworkProviderAsync();
        } catch {
          throw locErr("services_disabled");
        }
      } else {
        throw locErr("services_disabled");
      }
    }
  }

  // 3. A fresh fix, bounded in time (getCurrentPositionAsync has no timeout).
  const High = expoLoc.Accuracy?.High ?? 4;
  let pos;
  try {
    pos = await raceTimeout(
      expoLoc.getCurrentPositionAsync({ accuracy: High, mayShowUserSettingsDialog: true }),
      timeoutMs,
      timers
    );
  } catch (e) {
    throw mapExpoLocationError(e);
  }

  if (pos === TIMEOUT) {
    // A REAL fix the device took within the last minute, accurate to 100 m,
    // is still the owner's position; anything older or vaguer is refused.
    const last =
      typeof expoLoc.getLastKnownPositionAsync === "function"
        ? await expoLoc
            .getLastKnownPositionAsync({
              maxAge: LAST_KNOWN_MAX_AGE_MS,
              requiredAccuracy: LAST_KNOWN_REQUIRED_ACCURACY_M,
            })
            .catch(() => null)
        : null;
    const recent = last ? coordsOf(last, "last_known") : null;
    if (recent) return recent;
    throw locErr("timeout");
  }

  const fresh = coordsOf(pos, "gps");
  if (!fresh) throw locErr("unavailable");
  return fresh;
}

/**
 * Request the device's coordinates once. Returns
 * `{ latitude, longitude, accuracy, source }`; throws CurrentLocationError
 * with kind denied | blocked | services_disabled | timeout | unavailable |
 * module_unavailable | unsupported | insecure | failed.
 *
 * Native callers pass `expoLocationLoader` (resolving to the expo-location
 * module). If it is given but cannot load and there is no browser
 * geolocation, the error is `module_unavailable` — never a fake position.
 */
export async function requestCurrentDeviceLocation({
  navigatorObj = typeof navigator !== "undefined" ? navigator : null,
  windowObj = typeof window !== "undefined" ? window : null,
  expoLocationLoader = null,
  platformOS = null,
  timeoutMs = GPS_TIMEOUT_MS,
  timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h) },
} = {}) {
  if (typeof expoLocationLoader === "function") {
    const expoLoc = await Promise.resolve()
      .then(expoLocationLoader)
      .catch(() => null);
    if (expoLoc && typeof expoLoc.requestForegroundPermissionsAsync === "function") {
      return readWithExpoLocation(expoLoc, { platformOS, timeoutMs, timers });
    }
    const hasBrowserGeo = !!(navigatorObj && navigatorObj.geolocation &&
      typeof navigatorObj.geolocation.getCurrentPosition === "function");
    if (!hasBrowserGeo) throw locErr("module_unavailable");
  }

  const geo = navigatorObj && navigatorObj.geolocation;
  if (!geo || typeof geo.getCurrentPosition !== "function") {
    throw new CurrentLocationError(
      "unsupported",
      "Current GPS location is unavailable on this device. Please search for your address manually."
    );
  }

  if (
    windowObj &&
    windowObj.isSecureContext === false &&
    windowObj.location &&
    !/^(localhost|127\.0\.0\.1)$/i.test(String(windowObj.location.hostname || ""))
  ) {
    throw new CurrentLocationError(
      "insecure",
      "Browser location requires HTTPS or localhost. Please search for your address manually."
    );
  }

  return new Promise((resolve, reject) => {
    geo.getCurrentPosition(
      (position) => {
        const lat = position?.coords?.latitude;
        const lng = position?.coords?.longitude;
        if (!isValidCoordinatePair(lat, lng)) {
          reject(new CurrentLocationError("unavailable", "Device returned invalid GPS coordinates."));
          return;
        }
        resolve({ latitude: Number(lat), longitude: Number(lng) });
      },
      (err) => reject(mapGeolocationError(err)),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });
}
