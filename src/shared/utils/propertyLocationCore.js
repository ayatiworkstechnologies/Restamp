/**
 * Property location (Google Maps pin) — pure helpers, framework-free so they
 * can be tested from scripts/property-location.test.mjs.
 *
 * Form shape (camelCase, what OwnerAddPropertyScreen keeps in state and in
 * draft snapshots):
 *   { latitude: number, longitude: number,
 *     googlePlaceId: string|null, formattedAddress: string|null }
 * or `null` when no location has been chosen.
 *
 * Backend contract (snake_case): latitude, longitude, google_place_id,
 * formatted_address. A NEW listing must carry both coordinates; a PATCH must
 * never send null coordinates (the backend refuses to clear a pin), so the
 * payload helper omits every location key unless a complete location exists.
 *
 * Honesty rule: no default/fallback coordinate is ever invented here. A
 * missing or invalid location is `null`, never a placeholder city centre.
 */

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function cleanText(value, max) {
  if (typeof value !== "string") return null;
  const t = value.trim();
  if (!t) return null;
  return t.length > max ? t.slice(0, max) : t;
}

/** True when lat/lng are finite numbers inside the WGS84 ranges. */
export function isValidCoordinatePair(latitude, longitude) {
  const lat = toFiniteNumber(latitude);
  const lng = toFiniteNumber(longitude);
  if (lat === null || lng === null) return false;
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/**
 * Normalize anything location-like (form object, draft snapshot value,
 * camelCase or snake_case) into the form shape, or null when it does not
 * hold a valid coordinate pair.
 */
export function normalizeLocation(value) {
  if (!value || typeof value !== "object") return null;
  const latitude = toFiniteNumber(value.latitude ?? value.lat);
  const longitude = toFiniteNumber(value.longitude ?? value.lng);
  if (!isValidCoordinatePair(latitude, longitude)) return null;
  return {
    latitude,
    longitude,
    googlePlaceId: cleanText(value.googlePlaceId ?? value.google_place_id, 255),
    formattedAddress: cleanText(value.formattedAddress ?? value.formatted_address, 500),
  };
}

/** Location from a backend listing (OwnerListingOut / ListingDetail). */
export function locationFromListing(detail) {
  if (!detail || typeof detail !== "object") return null;
  return normalizeLocation({
    latitude: detail.latitude,
    longitude: detail.longitude,
    google_place_id: detail.google_place_id,
    formatted_address: detail.formatted_address,
  });
}

export function isCompleteLocation(value) {
  return normalizeLocation(value) !== null;
}

/**
 * Backend payload fragment. Complete location -> all four keys (place id /
 * formatted address may be null). Otherwise -> {} so a PATCH of a legacy
 * listing never sends null coordinates and a draft never invents any.
 */
export function locationPayload(value) {
  const loc = normalizeLocation(value);
  if (!loc) return {};
  return {
    latitude: loc.latitude,
    longitude: loc.longitude,
    google_place_id: loc.googlePlaceId,
    formatted_address: loc.formattedAddress,
  };
}

/** Same location (coordinates to 1e-7, metadata exact)? Used for dirty checks. */
export function sameLocation(a, b) {
  const x = normalizeLocation(a);
  const y = normalizeLocation(b);
  if (!x || !y) return x === y;
  const eq = (p, q) => Math.abs(p - q) < 1e-7;
  return (
    eq(x.latitude, y.latitude) &&
    eq(x.longitude, y.longitude) &&
    x.googlePlaceId === y.googlePlaceId &&
    x.formattedAddress === y.formattedAddress
  );
}

/**
 * Move the pin (marker drag / map tap). The NEW coordinates are kept and the
 * previous place id / formatted address are CLEARED: they described the old
 * spot and must never be presented as the new location's. The caller then
 * reverse-geocodes the new pin to fill them (or leaves them null on failure).
 * An invalid position keeps the previous location unchanged.
 */
export function withCoordinates(value, latitude, longitude) {
  if (!isValidCoordinatePair(latitude, longitude)) return normalizeLocation(value);
  return {
    latitude: Number(latitude),
    longitude: Number(longitude),
    googlePlaceId: null,
    formattedAddress: null,
  };
}

/**
 * Apply a reverse-geocode result for the pin at (latitude, longitude). Only
 * accepted when it is for the CURRENT pin (a slower response for an older pin
 * position is ignored -> returns `current` unchanged). Coordinates stay the
 * pin's; address/place id come from the result (null when none).
 */
export function applyReverseGeocode(current, result) {
  const cur = normalizeLocation(current);
  const res = normalizeLocation(result);
  if (!cur || !res) return cur;
  const eq = (p, q) => Math.abs(p - q) < 1e-7;
  if (!eq(cur.latitude, res.latitude) || !eq(cur.longitude, res.longitude)) return cur;
  return {
    latitude: cur.latitude,
    longitude: cur.longitude,
    googlePlaceId: res.googlePlaceId,
    formattedAddress: res.formattedAddress,
  };
}

/** Human-readable coordinates for display ("13.041800, 80.234100"). */
export function formatCoordinates(value) {
  const loc = normalizeLocation(value);
  if (!loc) return "";
  return `${loc.latitude.toFixed(6)}, ${loc.longitude.toFixed(6)}`;
}

/**
 * "Open in Google Maps" universal URL (works on Android, iOS and web; opens
 * the Maps app when installed). Uses the exact pin; the place id is added
 * only as a hint. Null when there is no location.
 */
export function googleMapsUrl(value) {
  const loc = normalizeLocation(value);
  if (!loc) return null;
  const q = encodeURIComponent(`${loc.latitude},${loc.longitude}`);
  const place = loc.googlePlaceId ? `&query_place_id=${encodeURIComponent(loc.googlePlaceId)}` : "";
  return `https://www.google.com/maps/search/?api=1&query=${q}${place}`;
}

export const LOCATION_REQUIRED_MESSAGE =
  "Please set the property's exact location on the map before publishing.";

/**
 * Map a backend 422 about location onto a clear owner-facing message, or
 * null when the error is not location-related (caller keeps its own text).
 * Never swallows the error: callers show this message.
 */
export function locationErrorMessage(error) {
  const raw = error && (error.detail ?? error.message);
  const detail = typeof raw === "string" ? raw.toLowerCase() : "";
  if (!detail) return null;
  if (detail.includes("latitude and longitude are required")) {
    return LOCATION_REQUIRED_MESSAGE;
  }
  if (detail.includes("must be supplied together")) {
    return "The map location is incomplete. Please set the location on the map again.";
  }
  if (detail.includes("cannot be cleared")) {
    return "A property's map location can be changed but not removed. Please keep or reselect a location.";
  }
  if (detail.includes("latitude/longitude out of range")) {
    return "The selected map location is invalid. Please pick the location again.";
  }
  return null;
}
