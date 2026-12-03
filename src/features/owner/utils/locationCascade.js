/**
 * Add Property location cascade — pure rules for State -> District ->
 * Locality -> PIN autocomplete. Framework-free (tested by
 * scripts/rera-and-location.test.mjs).
 *
 * Suggestions come from the backend location chain (GET /locations/*), each
 * level scoped by its parent's database id, so nothing from another state or
 * district is offered. A value typed without picking a suggestion is still
 * allowed (most of India is not in the database yet); the backend validates
 * the state <-> PIN pair either way.
 *
 * City is no longer asked for: it is derived from the picked district's
 * stored city, or else the district name (backend does the same).
 */

export const EMPTY_LOCATION = Object.freeze({
  state: "", stateCode: "", stateId: null,
  district: "", districtId: null, city: "",
  locality: "", localityId: null,
  pincode: "",
});

/** Pick (or type) a state: a different state clears everything below it. */
export function selectState(loc, state) {
  const name = typeof state === "string" ? state : state?.name || "";
  const code = typeof state === "string" ? "" : state?.code || "";
  const id = typeof state === "string" ? null : state?.id ?? null;
  const same = sameName(loc.state, name) && (!code || !loc.stateCode || code === loc.stateCode);
  const next = { ...loc, state: name, stateCode: code, stateId: id };
  if (same) return { ...next, stateCode: code || loc.stateCode, stateId: id ?? loc.stateId };
  return { ...next, district: "", districtId: null, city: "", locality: "", localityId: null, pincode: "" };
}

/** Pick (or type) a district: a different district clears locality + PIN. */
export function selectDistrict(loc, district) {
  const name = typeof district === "string" ? district : district?.name || "";
  const id = typeof district === "string" ? null : district?.id ?? null;
  const city = typeof district === "string" ? name.trim() : district?.city || name;
  if (sameName(loc.district, name) && (id === null || id === loc.districtId)) {
    return { ...loc, district: name, districtId: id ?? loc.districtId, city: city || loc.city };
  }
  return { ...loc, district: name, districtId: id, city, locality: "", localityId: null, pincode: "" };
}

/**
 * Pick (or type) a locality. The PIN is kept only if it still belongs to the
 * new locality (a picked locality carries its PIN list); a single-PIN
 * locality fills the PIN in.
 */
export function selectLocality(loc, locality) {
  const name = typeof locality === "string" ? locality : locality?.name || "";
  const id = typeof locality === "string" ? null : locality?.id ?? null;
  const pins = typeof locality === "string" ? null : locality?.pincodes || [];
  let pincode = loc.pincode;
  if (pins) {
    if (pins.length === 1) pincode = pins[0];
    else if (!pins.includes(pincode)) pincode = "";
  } else if (loc.localityId !== null && !sameName(loc.locality, name)) {
    pincode = ""; // left a known locality for a typed one: old PIN no longer applies
  }
  return { ...loc, locality: name, localityId: id, pincode };
}

/** Pick a PIN suggestion (fills its locality) or type digits. */
export function selectPincode(loc, pin) {
  if (pin && typeof pin === "object") {
    return { ...loc, pincode: pin.pincode, locality: pin.locality || loc.locality, localityId: pin.locality_id ?? loc.localityId };
  }
  return { ...loc, pincode: String(pin || "").replace(/[^0-9]/g, "").slice(0, 6) };
}

/** Case-insensitive partial match on name (or exact code), prefix first. */
export function filterStates(states, query, limit = 12) {
  const q = String(query || "").trim().toLowerCase();
  const list = Array.isArray(states) ? states : [];
  if (!q) return list.slice(0, limit);
  const hits = list.filter((s) => s.name.toLowerCase().includes(q) || String(s.code || "").toLowerCase() === q);
  hits.sort((a, b) => rank(a.name, q) - rank(b.name, q) || a.name.localeCompare(b.name));
  return hits.slice(0, limit);
}

/** The state row whose name or code equals the typed text exactly. */
export function matchState(states, text) {
  const t = String(text || "").trim().toLowerCase();
  if (!t) return null;
  return (states || []).find((s) => s.name.toLowerCase() === t || String(s.code || "").toLowerCase() === t) || null;
}

/** Hide the suggestion list once the typed text equals a suggestion. */
export function visibleSuggestions(items, text, key = "name") {
  const t = String(text || "").trim().toLowerCase();
  const list = Array.isArray(items) ? items : [];
  if (list.some((i) => String(i[key] || "").toLowerCase() === t)) return [];
  return list;
}

function rank(name, q) {
  return name.toLowerCase().startsWith(q) ? 0 : 1;
}

function sameName(a, b) {
  return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
}

/**
 * Apply a confirmed Google Places / Map pin pick onto Add Property form state.
 * Switching to a different place clears stale locality, subLocality, and PIN
 * (when the new place omits postalCode), and never fills locality with
 * establishmentName or streetAddress.
 */
export function applyPickedPlaceToFormState(prevState, pickedLoc) {
  if (!pickedLoc || typeof pickedLoc !== "object") return prevState;
  const prevLoc = prevState?.propertyLocation || null;
  const nextLat = Number(pickedLoc.latitude);
  const nextLng = Number(pickedLoc.longitude);
  const prevLat = prevLoc ? Number(prevLoc.latitude) : NaN;
  const prevLng = prevLoc ? Number(prevLoc.longitude) : NaN;
  const coordsChanged =
    Number.isFinite(nextLat) && Number.isFinite(nextLng) &&
    Number.isFinite(prevLat) && Number.isFinite(prevLng) &&
    (Math.abs(nextLat - prevLat) > 1e-5 || Math.abs(nextLng - prevLng) > 1e-5);
  const placeChanged =
    !prevLoc ||
    Boolean(pickedLoc.googlePlaceId && prevLoc.googlePlaceId && pickedLoc.googlePlaceId !== prevLoc.googlePlaceId) ||
    coordsChanged;

  const prevCityNorm = String(prevState?.city || "").trim().toLowerCase();
  const nextCityNorm = String(pickedLoc.city || "").trim().toLowerCase();
  const cityChanged = Boolean(prevCityNorm && nextCityNorm && prevCityNorm !== nextCityNorm);

  let nextLocality = prevState?.locality || "";
  if ("locality" in pickedLoc) {
    if (pickedLoc.locality) nextLocality = pickedLoc.locality;
    else if (placeChanged || cityChanged) nextLocality = "";
  }

  let nextPincode = prevState?.pincode || "";
  if (pickedLoc.postalCode) {
    nextPincode = String(pickedLoc.postalCode).replace(/[^0-9]/g, "").slice(0, 6);
  } else if ("postalCode" in pickedLoc && (placeChanged || cityChanged)) {
    nextPincode = "";
  }

  const nextStateName = pickedLoc.state || prevState?.stateName || "";
  const nextStateCode = pickedLoc.stateCode || (pickedLoc.state ? "" : prevState?.stateCode || "");
  const nextDistrict = "district" in pickedLoc
    ? (pickedLoc.district || pickedLoc.city || "")
    : (pickedLoc.city || prevState?.district || "");
  const nextCity = pickedLoc.city || nextDistrict || prevState?.city || "";

  return {
    stateName: nextStateName,
    stateCode: nextStateCode,
    district: nextDistrict,
    city: nextCity,
    locality: nextLocality,
    subLocality: pickedLoc.subLocality || "",
    pincode: nextPincode,
  };
}
