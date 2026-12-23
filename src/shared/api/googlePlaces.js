/**
 * Property location search through the RESTAMP backend proxy.
 *
 * The app never calls Google Places / Geocoding directly and holds no
 * Places key: the backend (/owner/places/*) owns the server key, restricts
 * search to India, validates input and rate-limits per user and per IP.
 *
 *   GET /owner/places/autocomplete?q=&session_token=   -> { items: [...] }
 *   GET /owner/places/{place_id}?session_token=        -> PlaceLocationOut
 *   GET /owner/places/reverse-geocode?latitude=&longitude=
 *
 * PlaceLocationOut: { latitude, longitude, google_place_id|null,
 * formatted_address|null }. Results are returned in the picker's camelCase
 * location shape. Failures are thrown as PlacesError with a `kind` and an
 * owner-facing message — never fabricated results or default coordinates.
 */
import { apiGetAuth, isApiError } from "./client.js";

export class PlacesError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

/** Random session token (UUID v4 shape) grouping one search + one details call. */
export function newSessionToken(rand = Math.random) {
  const hex = () => Math.floor(rand() * 16).toString(16);
  const tpl = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx";
  return tpl.replace(/[xy]/g, (c) => {
    if (c === "x") return hex();
    return ((Math.floor(rand() * 16) & 0x3) | 0x8).toString(16);
  });
}

/** Map a backend/client error onto a PlacesError with honest copy. */
export function toPlacesError(e, action = "search") {
  if (e instanceof PlacesError) return e;
  const status = e && e.status;
  const what = action === "address" ? "Looking up the address" : "Location search";
  if (isApiError(e, "login")) return new PlacesError("login", "Your session has expired. Please log in again.");
  if (isApiError(e, "denied")) return new PlacesError("denied", "Location search is available to property owners only.");
  if (isApiError(e, "missing")) return new PlacesError("missing", "Google Maps did not return a location for this place.");
  if (isApiError(e, "validation")) return new PlacesError("validation", "That search can't be used. Please try different words.");
  if (status === 429) return new PlacesError("rate", "Too many location requests. Please wait a moment and try again.");
  if (status === 503) return new PlacesError("unavailable", "Location search is not available right now.");
  if (isApiError(e, "offline") || isApiError(e, "timeout")) {
    return new PlacesError("network", "Could not reach RESTAMP. Check your connection and try again.");
  }
  return new PlacesError("failed", `${what} failed. Please try again.`);
}

function cleanOpt(v) {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function toLocation(data) {
  // null/""/missing must not coerce to 0 (Number(null) === 0 would invent a
  // coordinate on the equator).
  const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));
  const lat = num(data && data.latitude);
  const lng = num(data && data.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new PlacesError("failed", "Google Maps did not return a location for this place.");
  }
  return {
    latitude: lat,
    longitude: lng,
    googlePlaceId: typeof data.google_place_id === "string" && data.google_place_id ? data.google_place_id : null,
    formattedAddress:
      typeof data.formatted_address === "string" && data.formatted_address.trim() ? data.formatted_address : null,
    establishmentName: cleanOpt(data.establishment_name),
    streetAddress: cleanOpt(data.street_address),
    locality: cleanOpt(data.locality),
    subLocality: cleanOpt(data.sub_locality),
    city: cleanOpt(data.city),
    district: cleanOpt(data.district),
    state: cleanOpt(data.state),
    stateCode: cleanOpt(data.state_code),
    postalCode: cleanOpt(data.postal_code),
  };
}

const TEST_GARBAGE_RE = /(?:^|\b)(?:e2e|seed|test|dummy)\b/i;

function normalizeStateKey(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Autocomplete Indian States/UTs via Google Places backend proxy, enriched
 * with canonical `states` table id/code when provided.
 */
export async function autocompleteIndianStates(input, { states = [], sessionToken, get = apiGetAuth } = {}) {
  const text = typeof input === "string" ? input.trim() : "";
  if (text.length < 1) return [];
  const params = { q: text.slice(0, 200) };
  if (sessionToken) params.session_token = sessionToken;
  let data;
  try {
    data = await get("/owner/places/states", params);
  } catch (e) {
    throw toPlacesError(e, "search");
  }
  const byName = new Map();
  for (const s of Array.isArray(states) ? states : []) {
    if (s && s.name) byName.set(normalizeStateKey(s.name), s);
  }
  const items = Array.isArray(data && data.items) ? data.items : [];
  const seen = new Set();
  const out = [];
  for (const p of items) {
    if (!p || typeof p.name !== "string") continue;
    const rawName = p.name.trim();
    if (!rawName || TEST_GARBAGE_RE.test(rawName)) continue;
    const canonical = byName.get(normalizeStateKey(rawName));
    const finalName = canonical ? canonical.name : rawName;
    const key = normalizeStateKey(finalName);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: p.id ?? canonical?.id ?? null,
      name: finalName,
      code: cleanOpt(p.state_code) || cleanOpt(canonical?.code) || "",
      placeId: cleanOpt(p.place_id),
      secondaryText: cleanOpt(p.secondary_text) || "India",
      fullText: cleanOpt(p.full_text) || finalName,
    });
  }
  return out;
}

/**
 * Autocomplete Indian districts/regions scoped to `state` via Google Places
 * backend proxy. Supports 1-character queries (e.g. "c" -> Chennai, Coimbatore).
 */
export async function autocompleteIndianDistricts(state, input, { sessionToken, get = apiGetAuth } = {}) {
  const stateClean = typeof state === "string" ? state.trim() : "";
  const text = typeof input === "string" ? input.trim() : "";
  if (!stateClean || text.length < 1) return [];
  const params = { state: stateClean.slice(0, 100), q: text.slice(0, 200) };
  if (sessionToken) params.session_token = sessionToken;
  let data;
  try {
    data = await get("/owner/places/districts", params);
  } catch (e) {
    throw toPlacesError(e, "search");
  }
  const expectedStateKey = normalizeStateKey(stateClean);
  const items = Array.isArray(data && data.items) ? data.items : [];
  const seen = new Set();
  const out = [];
  for (const p of items) {
    if (!p || typeof p.name !== "string") continue;
    const name = p.name.trim();
    if (!name || TEST_GARBAGE_RE.test(name)) continue;
    const itemState = cleanOpt(p.state);
    if (itemState && normalizeStateKey(itemState) !== expectedStateKey) continue;
    const key = normalizeStateKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: null,
      placeId: cleanOpt(p.place_id),
      name,
      state: itemState || stateClean,
      secondaryText: cleanOpt(p.secondary_text) || "",
      fullText: cleanOpt(p.full_text) || name,
      types: Array.isArray(p.types) ? p.types.filter((t) => typeof t === "string") : [],
    });
  }
  return out;
}

/**
 * Resolve a picked Google district suggestion into normalized { name, district, city, state, stateCode }.
 * Uses Place Details when available so regional towns map cleanly onto their administrative district.
 */
export async function resolveGoogleDistrictChoice(prediction, { expectedState, sessionToken, get = apiGetAuth } = {}) {
  const fallbackName = cleanOpt(prediction && prediction.name) || "";
  const fallbackState = cleanOpt(expectedState) || cleanOpt(prediction && prediction.state);
  if (!prediction || !prediction.placeId) {
    return { id: null, name: fallbackName, district: fallbackName, city: fallbackName, state: fallbackState, stateCode: null };
  }
  try {
    const details = await fetchPlaceLocation(prediction.placeId, { sessionToken, get });
    if (expectedState && details.state && normalizeStateKey(details.state) !== normalizeStateKey(expectedState)) {
      return { id: null, name: fallbackName, district: fallbackName, city: fallbackName, state: expectedState, stateCode: null };
    }
    const districtName = details.district || fallbackName || details.city || "";
    const cityName = details.city || districtName;
    return {
      id: null,
      name: districtName,
      district: districtName,
      city: cityName,
      state: details.state || fallbackState,
      stateCode: details.stateCode || null,
    };
  } catch {
    return { id: null, name: fallbackName, district: fallbackName, city: fallbackName, state: fallbackState, stateCode: null };
  }
}

/**
 * Autocomplete suggestions for `input` (India only, server-side).
 * Returns [{ placeId, primaryText, secondaryText, fullText }].
 */
export async function autocompletePlaces(input, { sessionToken, get = apiGetAuth } = {}) {
  const text = typeof input === "string" ? input.trim() : "";
  if (text.length < 2) return [];
  const params = { q: text.slice(0, 200) };
  if (sessionToken) params.session_token = sessionToken;
  let data;
  try {
    data = await get("/owner/places/autocomplete", params);
  } catch (e) {
    throw toPlacesError(e, "search");
  }
  const items = Array.isArray(data && data.items) ? data.items : [];
  return items
    .filter((p) => p && typeof p.place_id === "string" && p.place_id)
    .map((p) => ({
      placeId: p.place_id,
      primaryText: p.primary_text || p.full_text || "",
      secondaryText: p.secondary_text || "",
      fullText: p.full_text || "",
    }));
}

/** Place details -> { latitude, longitude, googlePlaceId, formattedAddress }. */
export async function fetchPlaceLocation(placeId, { sessionToken, get = apiGetAuth } = {}) {
  if (typeof placeId !== "string" || !placeId) {
    throw new PlacesError("failed", "Invalid place selected.");
  }
  const params = sessionToken ? { session_token: sessionToken } : {};
  let data;
  try {
    data = await get(`/owner/places/${encodeURIComponent(placeId)}`, params);
  } catch (e) {
    throw toPlacesError(e, "search");
  }
  return toLocation(data);
}

/**
 * Resolve a moved pin. Always returns the requested coordinates; the
 * address/place id are the NEW location's (null when Google has none) —
 * the previous place's id/address are never carried over.
 */
export async function reverseGeocode(latitude, longitude, { get = apiGetAuth } = {}) {
  let data;
  try {
    data = await get("/owner/places/reverse-geocode", { latitude, longitude });
  } catch (e) {
    throw toPlacesError(e, "address");
  }
  const loc = toLocation(data);
  // The pin is the truth: keep exactly the coordinates the owner chose.
  return { ...loc, latitude: Number(latitude), longitude: Number(longitude) };
}

/** Shared Places endpoints for any active authenticated user (Buyer, Owner, Dealer). */
export async function autocompletePlacesShared(input, { sessionToken, get = apiGetAuth } = {}) {
  const text = typeof input === "string" ? input.trim() : "";
  if (text.length < 2) return [];
  const params = { q: text.slice(0, 200) };
  if (sessionToken) params.session_token = sessionToken;
  let data;
  try {
    data = await get("/locations/places/autocomplete", params);
  } catch (e) {
    throw toPlacesError(e, "search");
  }
  const items = Array.isArray(data && data.items) ? data.items : [];
  return items
    .filter((p) => p && typeof p.place_id === "string" && p.place_id)
    .map((p) => ({
      placeId: p.place_id,
      primaryText: p.primary_text || p.full_text || "",
      secondaryText: p.secondary_text || "",
      fullText: p.full_text || "",
    }));
}

export async function fetchPlaceLocationShared(placeId, { sessionToken, get = apiGetAuth } = {}) {
  if (typeof placeId !== "string" || !placeId) {
    throw new PlacesError("failed", "Invalid place selected.");
  }
  const params = sessionToken ? { session_token: sessionToken } : {};
  let data;
  try {
    data = await get(`/locations/places/${encodeURIComponent(placeId)}`, params);
  } catch (e) {
    throw toPlacesError(e, "search");
  }
  return toLocation(data);
}

export async function reverseGeocodeShared(latitude, longitude, { get = apiGetAuth } = {}) {
  let data;
  try {
    data = await get("/locations/places/reverse-geocode", { latitude, longitude });
  } catch (e) {
    throw toPlacesError(e, "address");
  }
  const loc = toLocation(data);
  return { ...loc, latitude: Number(latitude), longitude: Number(longitude) };
}
