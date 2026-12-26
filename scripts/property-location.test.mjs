// Regression tests for the property location (Google Maps pin) integration.
// Run with: node scripts/property-location.test.mjs  (plain node, no deps)
//
// Covers:
// - propertyLocationCore: normalization (no default coordinate), pair/range
//   validation, payload omission when incomplete, marker move, dirty compare,
//   Google Maps URL, backend 422 message mapping.
// - owner.js: create payload carries all four keys; PATCH payload of a
//   legacy listing (no pin) sends NO location keys (never null coords);
//   toEditForm restores the saved pin (null for legacy).
// - buyer listings.js: guest detail uses the public request and exposes no
//   exact location; a signed-in viewer sends its session and gets the pin.
// - googlePlaces.js: India-restricted autocomplete, details field mask,
//   honest errors (config / denied / network / missing coordinates).
// - OwnerAddPropertyScreen wiring (static): no fake/default coordinates,
//   location in draft snapshot + validation for new listings only.
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stageRoleDeps, applyRoleImports , stageApiClient } from "./lib/stageRoleDeps.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const tmp = mkdtempSync(join(tmpdir(), "property-location-test-"));

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log(`ok - ${name}`);
  else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

// --- stage modules ---------------------------------------------------------
stageRoleDeps(tmp);
copyFileSync(join(SRC, "shared", "utils", "propertyLocationCore.js"), join(tmp, "core.mjs"));
copyFileSync(join(SRC, "shared", "utils", "currentLocation.js"), join(tmp, "currentLocation.mjs"));
copyFileSync(join(SRC, "shared", "api", "googlePlaces.js"), join(tmp, "googlePlaces.mjs"));
stageApiClient(tmp);
copyFileSync(join(SRC, "shared", "api", "mappers.js"), join(tmp, "mappers.js"));
copyFileSync(join(SRC, "features", "owner", "api", "owner.js"), join(tmp, "owner.js"));
copyFileSync(join(SRC, "features", "buyer", "api", "listings.js"), join(tmp, "listings.js"));
writeFileSync(
  join(tmp, "currentLocation.mjs"),
  readFileSync(join(tmp, "currentLocation.mjs"), "utf8").replace("./propertyLocationCore.js", "./core.mjs")
);
for (const f of ["owner.js", "listings.js"]) {
  writeFileSync(
    join(tmp, f),
    readFileSync(join(tmp, f), "utf8")
      .replace(/from "[^"]*client(\.js)?"/g, 'from "./client.js"')
      .replace(/from "[^"]*mappers(\.js)?"/g, 'from "./mappers.js"')
  );
}
applyRoleImports(tmp, ["owner.js", "listings.js"]);

const core = await import(pathToFileURL(join(tmp, "core.mjs")).href);
const currentLoc = await import(pathToFileURL(join(tmp, "currentLocation.mjs")).href);
const places = await import(pathToFileURL(join(tmp, "googlePlaces.mjs")).href);
const owner = await import(pathToFileURL(join(tmp, "owner.js")).href);
const listings = await import(pathToFileURL(join(tmp, "listings.js")).href);
const client = await import(pathToFileURL(join(tmp, "client.js")).href);

const LOC = { latitude: 13.0418, longitude: 80.2341, googlePlaceId: "ChIJ-test", formattedAddress: "T. Nagar, Chennai" };

// --- 1. core ---------------------------------------------------------------
check("C1 no location -> null (no default coordinate)", core.normalizeLocation(null) === null && core.normalizeLocation({}) === null);
check("C2 partial location -> null", core.normalizeLocation({ latitude: 13 }) === null);
check("C3 out of range -> null", core.normalizeLocation({ latitude: 91, longitude: 80 }) === null && core.normalizeLocation({ latitude: 13, longitude: 181 }) === null);
check("C4 NaN / strings handled", core.normalizeLocation({ latitude: "abc", longitude: 80 }) === null && core.normalizeLocation({ latitude: "13.5", longitude: "80.1" })?.latitude === 13.5);
check("C5 snake_case accepted + blank metadata -> null",
  JSON.stringify(core.normalizeLocation({ latitude: 13, longitude: 80, google_place_id: "  ", formatted_address: " X " })) ===
  JSON.stringify({ latitude: 13, longitude: 80, googlePlaceId: null, formattedAddress: "X" }));
check("C6 payload complete -> four snake_case keys", JSON.stringify(core.locationPayload(LOC)) ===
  JSON.stringify({ latitude: 13.0418, longitude: 80.2341, google_place_id: "ChIJ-test", formatted_address: "T. Nagar, Chennai" }));
check("C7 payload incomplete -> {} (never null coords)", Object.keys(core.locationPayload(null)).length === 0 && Object.keys(core.locationPayload({ latitude: 13 })).length === 0);
const moved = core.withCoordinates(LOC, 13.05, 80.25);
check("C8 marker move keeps new coords and CLEARS the old place id/address",
  moved.latitude === 13.05 && moved.longitude === 80.25 && moved.googlePlaceId === null && moved.formattedAddress === null, moved);
const geocoded = core.applyReverseGeocode(moved, { latitude: 13.05, longitude: 80.25, googlePlaceId: "ChIJ-new", formattedAddress: "New St" });
check("C8b reverse geocode for the current pin fills the NEW place", geocoded.googlePlaceId === "ChIJ-new" && geocoded.formattedAddress === "New St" && geocoded.latitude === 13.05);
const stale = core.applyReverseGeocode(moved, { latitude: 13.0418, longitude: 80.2341, googlePlaceId: "ChIJ-old", formattedAddress: "Old St" });
check("C8c reverse geocode for an older pin position is ignored", stale.googlePlaceId === null && stale.formattedAddress === null && stale.latitude === 13.05);
const noAddr = core.applyReverseGeocode(moved, { latitude: 13.05, longitude: 80.25, googlePlaceId: null, formattedAddress: null });
check("C8d no result keeps address/place null (never stale)", noAddr.googlePlaceId === null && noAddr.formattedAddress === null);
check("C9 invalid move keeps previous pin", core.withCoordinates(LOC, 200, 80).latitude === 13.0418);
check("C10 sameLocation", core.sameLocation(LOC, { ...LOC }) && !core.sameLocation(LOC, moved) && core.sameLocation(null, null) && !core.sameLocation(LOC, null));
const url = core.googleMapsUrl(LOC);
check("C11 Google Maps URL uses exact pin + place id", url === "https://www.google.com/maps/search/?api=1&query=13.0418%2C80.2341&query_place_id=ChIJ-test", url);
check("C12 no location -> no URL", core.googleMapsUrl(null) === null);
check("C13 422 required", core.locationErrorMessage({ detail: "latitude and longitude are required" }) === core.LOCATION_REQUIRED_MESSAGE);
check("C14 422 pair", /incomplete/.test(core.locationErrorMessage({ detail: "latitude and longitude must be supplied together" }) || ""));
check("C15 422 cleared", /cannot|not removed/.test(core.locationErrorMessage({ detail: "latitude and longitude cannot be cleared" }) || ""));
check("C16 non-location error -> null", core.locationErrorMessage({ detail: "Not found" }) === null && core.locationErrorMessage(null) === null);
check("C17 formatCoordinates", core.formatCoordinates(LOC) === "13.041800, 80.234100" && core.formatCoordinates(null) === "");

// --- 2. owner.js payloads ----------------------------------------------------
const baseProperty = {
  title: "Flat", lookingTo: "Rent", propertyType: "Apartment", price: 25000,
  city: "Chennai", district: "Chennai", locality: "T. Nagar", pincode: "600017",
  contact: { phone: "+919840100001", email: "" },
};
const createPayload = owner.buildPayload({ ...baseProperty, propertyLocation: LOC });
check("O1 create payload has all four location keys",
  createPayload.latitude === 13.0418 && createPayload.longitude === 80.2341 &&
  createPayload.google_place_id === "ChIJ-test" && createPayload.formatted_address === "T. Nagar, Chennai", createPayload);
const legacyPatch = owner.buildUpdatePayload({ ...baseProperty, propertyLocation: null });
check("O2 legacy PATCH sends no location keys (no null coordinates)",
  !("latitude" in legacyPatch) && !("longitude" in legacyPatch) && !("google_place_id" in legacyPatch) && !("formatted_address" in legacyPatch), legacyPatch);
const changedPatch = owner.buildUpdatePayload({ ...baseProperty, propertyLocation: geocoded });
check("O3 changed location PATCH updates all four fields",
  changedPatch.latitude === 13.05 && changedPatch.longitude === 80.25 &&
  changedPatch.google_place_id === "ChIJ-new" && changedPatch.formatted_address === "New St", changedPatch);
const coordsOnlyPatch = owner.buildUpdatePayload({ ...baseProperty, propertyLocation: moved });
check("O3b coordinates-only pin sends null place id/address (old ones never resent)",
  coordsOnlyPatch.latitude === 13.05 && coordsOnlyPatch.google_place_id === null && coordsOnlyPatch.formatted_address === null);
const partialPatch = owner.buildUpdatePayload({ ...baseProperty, latitude: 13.0, longitude: null });
check("O4 partial location never sent", !("latitude" in partialPatch) && !("longitude" in partialPatch));
const detail = { listing_id: 5, title: "T", transaction_type: "RENT", property_type: "APARTMENT", price_paise: 2500000,
  latitude: 13.0418, longitude: 80.2341, google_place_id: "ChIJ-test", formatted_address: "T. Nagar, Chennai", photos: [] };
check("O5 toEditForm restores saved pin", core.sameLocation(owner.toEditForm(detail).propertyLocation, LOC));
check("O6 toEditForm legacy -> null pin", owner.toEditForm({ ...detail, latitude: null, longitude: null }).propertyLocation === null);
check("O7 toOwnerProperty carries the saved pin (owner detail modal)", core.sameLocation(owner.toOwnerProperty({ ...detail, price_period: "MONTHLY" }).location, LOC));
check("O8 toOwnerProperty legacy -> null pin", owner.toOwnerProperty({ ...detail, price_period: "MONTHLY", latitude: null, longitude: null }).location === null);

// --- 3. buyer detail: guest vs signed-in ---------------------------------------
const calls = [];
const detailBody = (withPin) => ({
  listing_id: 9, title: "D", price_paise: 100, price_period: "TOTAL", price_display: "₹1",
  transaction_type: "BUY", property_type: "APARTMENT", locality: "L", city: "Chennai", pincode: "600017",
  location_label: "L, Chennai", gallery: [],
  latitude: withPin ? 13.0418 : null, longitude: withPin ? 80.2341 : null,
  google_place_id: withPin ? "ChIJ-test" : null, formatted_address: withPin ? "T. Nagar, Chennai" : null,
});
let respondWithPin = false;
globalThis.fetch = async (url, init = {}) => {
  const headers = init.headers || {};
  const auth = headers.Authorization || headers.authorization || (typeof headers.get === "function" ? headers.get("Authorization") : undefined);
  calls.push({ url: String(url), auth: auth || null });
  return new Response(JSON.stringify(detailBody(respondWithPin)), { status: 200, headers: { "Content-Type": "application/json" } });
};
client.setAuthToken(null);
const guest = await listings.fetchListingDetail(9);
check("B1 guest uses public request (no Authorization)", calls.length === 1 && calls[0].auth === null, calls);
check("B2 guest detail has no exact location", guest.exactLocation === null);
check("B3 location never added to listing cards", !("exactLocation" in client) && !("latitude" in guest) && !("exactLocation" in (await import(pathToFileURL(join(tmp, "mappers.js")).href)).toUiProperty(detailBody(true))));
calls.length = 0;
respondWithPin = true;
client.setAuthToken("tok-123");
const signedIn = await listings.fetchListingDetail(9);
check("B4 signed-in detail sends its session", calls.length >= 1 && /Bearer tok-123/.test(calls[0].auth || ""), calls);
check("B5 signed-in detail exposes the backend pin", core.sameLocation(signedIn.exactLocation, LOC), signedIn.exactLocation);
client.setAuthToken(null);

// --- 4. Places client (RESTAMP backend proxy) ---------------------------------
const gets = [];
const fakeGet = (impl) => async (path, params) => { gets.push({ path, params }); return impl(path, params); };
const apiErr = (kind, status) => new client.ApiError(kind, status, "x");
check("P1 short input -> no request", (await places.autocompletePlaces("T", { get: fakeGet(() => ({})) })).length === 0 && gets.length === 0);
const sugg = await places.autocompletePlaces("  T Nagar ", {
  sessionToken: "s1",
  get: fakeGet(() => ({ items: [{ place_id: "p1", primary_text: "T. Nagar", secondary_text: "Chennai", full_text: "T. Nagar, Chennai" }, { place_id: "" }] })),
});
check("P2 autocomplete calls the backend proxy (no Google URL, no key)",
  gets[0].path === "/owner/places/autocomplete" && gets[0].params.q === "T Nagar" && gets[0].params.session_token === "s1" &&
  !JSON.stringify(gets[0]).includes("googleapis") && !("key" in gets[0].params), gets[0]);
check("P3 suggestions mapped, invalid ids dropped", sugg.length === 1 && sugg[0].placeId === "p1" && sugg[0].primaryText === "T. Nagar");
gets.length = 0;
const place = await places.fetchPlaceLocation("p 1", {
  sessionToken: "s1",
  get: fakeGet(() => ({ latitude: 13.04, longitude: 80.23, google_place_id: "p1", formatted_address: "T. Nagar, Chennai 600017" })),
});
check("P4 details via backend, id URL-encoded, mapped to picker shape",
  gets[0].path === "/owner/places/p%201" && place.latitude === 13.04 && place.googlePlaceId === "p1" && place.formattedAddress === "T. Nagar, Chennai 600017", gets[0]);
gets.length = 0;
const rev = await places.reverseGeocode(13.05, 80.25, {
  get: fakeGet(() => ({ latitude: 13.0500001, longitude: 80.25, google_place_id: "ChIJ-new", formatted_address: "12, New St" })),
});
check("P5 reverse geocode via backend keeps the exact pin + new place",
  gets[0].path === "/owner/places/reverse-geocode" && gets[0].params.latitude === 13.05 &&
  rev.latitude === 13.05 && rev.longitude === 80.25 && rev.googlePlaceId === "ChIJ-new" && rev.formattedAddress === "12, New St", rev);
const revNone = await places.reverseGeocode(13.05, 80.25, { get: fakeGet(() => ({ latitude: 13.05, longitude: 80.25, google_place_id: null, formatted_address: null })) });
check("P6 reverse geocode with no result -> null place/address", revNone.googlePlaceId === null && revNone.formattedAddress === null);
const errKind = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };
let e1 = await errKind(() => places.reverseGeocode(13, 80, { get: fakeGet(() => { throw apiErr("retry", 502); }) }));
check("P7 failed reverse geocode -> PlacesError (caller shows retry, never stale)", e1 instanceof places.PlacesError && e1.kind === "failed" && /address/i.test(e1.message), e1 && e1.message);
e1 = await errKind(() => places.autocompletePlaces("T Nagar", { get: fakeGet(() => { throw apiErr("retry", 503); }) }));
check("P8 503 -> unavailable", e1 && e1.kind === "unavailable");
e1 = await errKind(() => places.autocompletePlaces("T Nagar", { get: fakeGet(() => { throw apiErr("retry", 429); }) }));
check("P9 429 -> rate", e1 && e1.kind === "rate");
e1 = await errKind(() => places.autocompletePlaces("T Nagar", { get: fakeGet(() => { throw apiErr("denied", 403); }) }));
check("P10 403 -> owners only", e1 && e1.kind === "denied");
e1 = await errKind(() => places.fetchPlaceLocation("p1", { get: fakeGet(() => { throw apiErr("missing", 404); }) }));
check("P11 404 place -> missing (no default)", e1 && e1.kind === "missing");
e1 = await errKind(() => places.fetchPlaceLocation("p1", { get: fakeGet(() => ({ latitude: null, longitude: 80 })) }));
check("P12 response without coordinates -> error", e1 && e1.kind === "failed");
check("P13 session token shape", /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(places.newSessionToken()));
const placesSrc = readFileSync(join(SRC, "shared", "api", "googlePlaces.js"), "utf8");
check("P14 app no longer calls Google Places directly or reads a Places key",
  !placesSrc.includes("places.googleapis.com") && !placesSrc.includes("EXPO_PUBLIC_GOOGLE_MAPS_API_KEY") && !placesSrc.includes("X-Goog-Api-Key"));

// --- 5. static wiring checks ----------------------------------------------------
const screen = readFileSync(join(SRC, "features", "owner", "screens", "OwnerAddPropertyScreen.js"), "utf8");
check("S1 fake pinned coordinates removed", !screen.includes("13.0850") && !screen.includes("80.2101") && !screen.includes("mapLocationSet"));
check("S2 location is part of the draft snapshot", /propertyName, hasRera, reraNumber, propertyLocation, currentStep,\r?\n  \}\);/.test(screen));
check("S3 draft restore normalizes location", screen.includes('key === "propertyLocation"') && screen.includes("normalizeLocation(d.propertyLocation)"));
check("S4 new listings require the pin; edits of legacy listings do not",
  screen.includes("if (!isEditing && !isCompleteLocation(propertyLocation))"));
check("S5 location sent with the property", /\r?\n\s+propertyLocation,\r?\n\s+price: rentAmount,/.test(screen));
check("S6 rejected legacy listing prompts for location before resubmit",
  screen.includes('fresh.verification_status === "REJECTED" && !locationFromListing(fresh)') && screen.includes("Location Needed to Resubmit"));
check("S7 backend location 422s surfaced, not swallowed", (screen.match(/locationErrorMessage\(err\)/g) || []).length === 2);
const pickerSrc = readFileSync(join(SRC, "features", "owner", "components", "LocationPickerModal.js"), "utf8");
// expo-location may appear only as the lazy loader used by the tap handler;
// GPS must never run from an effect (no auto-fill) and there is no default region.
check("S8 picker has no GPS auto-fill and no default region",
  !/getCurrentPosition|initialRegion/.test(pickerSrc) &&
  (pickerSrc.match(/requestCurrentDeviceLocation\(/g) || []).length === 1 &&
  /const handleUseCurrentLocation = async \(\) => \{[\s\S]*?requestCurrentDeviceLocation\(/.test(pickerSrc) &&
  !/useEffect\(\(\) => \{[^}]*requestCurrentDeviceLocation/.test(pickerSrc) &&
  !/import \* as \w+ from "expo-location"|from "expo-location";/.test(pickerSrc));
check("S8b pin move reverse-geocodes and clears the old place first",
  pickerSrc.includes("withCoordinates(selected, lat, lng)") && pickerSrc.includes("reverseGeocode(lat, lng)") && pickerSrc.includes("applyReverseGeocode(prev, res)"));
check("S8c only the latest lookup applies; confirm blocked while resolving",
  pickerSrc.includes("seq !== geocodeSeq.current") && pickerSrc.includes('if (addressStatus === "resolving") return;') &&
  pickerSrc.includes('disabled={!selected || resolving || addressStatus === "resolving"}'));
check("S8d failed lookup shows retry, confirm labelled coordinates-only",
  pickerSrc.includes('addressStatus === "failed"') && pickerSrc.includes("location-address-retry") && pickerSrc.includes("Confirm Pin (no address)"));
check("S8e picking a result does not re-trigger search", pickerSrc.includes("skipSearchRef.current = true"));
const ownerModal = readFileSync(join(SRC, "features", "owner", "screens", "OwnerPropertyDetailModal.js"), "utf8");
check("S8f owner detail shows the location section, null-safe for legacy",
  ownerModal.includes("<PropertyLocationSection") && ownerModal.includes("property.location || property.propertyLocation || null"));
const webMap = readFileSync(join(SRC, "shared", "components", "PropertyLocationMap.web.js"), "utf8");
check("S8g web map key only renders the map (no Places import)", !webMap.includes("googlePlaces"));
const mapNative = readFileSync(join(SRC, "shared", "components", "PropertyLocationMap.js"), "utf8");
check("S9 native map uses Google provider + draggable marker with onDragEnd",
  mapNative.includes("provider={PROVIDER_GOOGLE}") && mapNative.includes("draggable={editable}") && mapNative.includes("onDragEnd"));
const appConfig = readFileSync(join(ROOT, "..", "app.config.js"), "utf8");
check("S10 native keys come from env, never hard-coded",
  appConfig.includes("process.env.GOOGLE_MAPS_ANDROID_API_KEY") && appConfig.includes("process.env.GOOGLE_MAPS_IOS_API_KEY") && !/AIza[0-9A-Za-z_-]{20,}/.test(appConfig));
check("S11 no Google API key literal in src", !/AIza[0-9A-Za-z_-]{20,}/.test(screen + pickerSrc + mapNative));

// --- 6. Residual sample defaults, current location, Web config & Dealer/Review UI ---
check("I1 Add Property initial state and FORM_DEFAULTS have no Anna Nagar or sample address prefill",
  screen.includes('const [locality, setLocality] = useState("");') &&
  screen.includes('const [subLocality, setSubLocality] = useState("");') &&
  screen.includes('const [apartmentSociety, setApartmentSociety] = useState("");') &&
  screen.includes('const [houseNo, setHouseNo] = useState("");') &&
  screen.includes('const [landmark, setLandmark] = useState("");') &&
  screen.includes('const [stateName, setStateName] = useState("");') &&
  screen.includes('const [city, setCity] = useState("");') &&
  screen.includes('const [district, setDistrict] = useState("");') &&
  screen.includes('district: "", locality: "", pincode: "", subLocality: "",') &&
  screen.includes("Location status: NOT SELECTED") &&
  !screen.includes('useState("Anna Nagar")') &&
  !screen.includes('useState("Green Acres Residency")') &&
  !screen.includes('useState("5th Avenue, Shanthi Colony")'));

check("I2 Review step displays selected address, confirmation status, and inline Set/Change action",
  screen.includes("Selected address: {propertyLocation.formattedAddress}") &&
  screen.includes("Location confirmed") &&
  screen.includes("Location status: NOT SELECTED (required before publishing)"));

check("P15 backend unavailable (offline/timeout) maps to PlacesError network",
  (await errKind(() => places.autocompletePlaces("Adyar", { get: fakeGet(() => { throw apiErr("offline", 0); }) })))?.kind === "network" &&
  (await errKind(() => places.fetchPlaceLocation("p1", { get: fakeGet(() => "not-an-object") })))?.kind === "failed");

// Current location helper (optional user-triggered GPS only)
const gpsOk = await currentLoc.requestCurrentDeviceLocation({
  navigatorObj: {
    geolocation: {
      getCurrentPosition: (ok) => ok({ coords: { latitude: 13.0604, longitude: 80.2496 } }),
    },
  },
  windowObj: { isSecureContext: true, location: { hostname: "localhost" } },
});
const gpsPin = core.withCoordinates(LOC, gpsOk.latitude, gpsOk.longitude);
check("G1 current location returns valid coords and clears any prior place id/address",
  gpsPin.latitude === 13.0604 && gpsPin.longitude === 80.2496 &&
  gpsPin.googlePlaceId === null && gpsPin.formattedAddress === null);

let gpsErr = await errKind(() => currentLoc.requestCurrentDeviceLocation({
  navigatorObj: { geolocation: { getCurrentPosition: (_ok, fail) => fail({ code: 1 }) } },
  windowObj: { isSecureContext: true, location: { hostname: "localhost" } },
}));
check("G2 denied GPS permission gives honest non-blocking error", gpsErr?.kind === "denied");

gpsErr = await errKind(() => currentLoc.requestCurrentDeviceLocation({
  navigatorObj: { geolocation: { getCurrentPosition: () => {} } },
  windowObj: { isSecureContext: false, location: { hostname: "192.168.0.5" } },
}));
check("G3 insecure non-localhost HTTP origin refuses cleanly with search fallback message", gpsErr?.kind === "insecure");

check("G4 LocationPickerModal wires Use My Current Location button + stale pick guard",
  pickerSrc.includes("handleUseCurrentLocation") &&
  pickerSrc.includes("use-current-location-button") &&
  pickerSrc.includes("seq !== pickSeq.current"));

// --- Native GPS via expo-location (Android device path) ---------------------
// Fake expo-location module: every native call is recorded; no default
// coordinate exists anywhere in this fake, so a pass proves nothing is invented.
function fakeExpo({
  perm = { status: "granted", granted: true, canAskAgain: true },
  afterRequest = { status: "granted", granted: true, canAskAgain: true },
  services = true,
  enableProvider = "accept",
  position = { coords: { latitude: 13.0827, longitude: 80.2707, accuracy: 8 } },
  lastKnown = null,
} = {}) {
  const calls = [];
  return {
    calls,
    Accuracy: { Balanced: 3, High: 4 },
    getForegroundPermissionsAsync: async () => { calls.push("getPerm"); return perm; },
    requestForegroundPermissionsAsync: async () => { calls.push("requestPerm"); return afterRequest; },
    hasServicesEnabledAsync: async () => { calls.push("services"); return services; },
    enableNetworkProviderAsync: async () => {
      calls.push("enableProvider");
      if (enableProvider !== "accept") throw new Error("Location request has been rejected: user declined");
    },
    getCurrentPositionAsync: (opts) => {
      calls.push(["position", opts]);
      if (position === "hang") return new Promise(() => {});
      if (position instanceof Error) return Promise.reject(position);
      return Promise.resolve(position);
    },
    getLastKnownPositionAsync: async (opts) => { calls.push(["lastKnown", opts]); return lastKnown; },
  };
}
const instantTimers = { set: (fn) => { Promise.resolve().then(fn); return 1; }, clear: () => {} };
const neverTimers = { set: () => 1, clear: () => {} };
const native = (mod, extra = {}) => currentLoc.requestCurrentDeviceLocation({
  navigatorObj: {}, windowObj: null, platformOS: "android",
  expoLocationLoader: async () => mod, timers: neverTimers, ...extra,
});
const codedErr = (code, message) => Object.assign(new Error(message), { code });

let ex = fakeExpo({
  perm: { status: "undetermined", granted: false, canAskAgain: true },
});
const gpsNative = await native(ex);
check("GN1 permission granted -> real device coordinates returned (lat/lng numbers, source gps)",
  gpsNative.latitude === 13.0827 && gpsNative.longitude === 80.2707 &&
  gpsNative.accuracy === 8 && gpsNative.source === "gps", gpsNative);
check("GN2 permission is requested and AWAITED before coordinates are read",
  JSON.stringify(ex.calls.slice(0, 3).map((c) => (Array.isArray(c) ? c[0] : c))) ===
    JSON.stringify(["getPerm", "requestPerm", "services"]) &&
  ex.calls.findIndex((c) => Array.isArray(c) && c[0] === "position") > ex.calls.indexOf("requestPerm"));
const posOpts = ex.calls.find((c) => Array.isArray(c) && c[0] === "position")?.[1];
check("GN3 high accuracy requested and Android settings dialog allowed",
  posOpts?.accuracy === 4 && posOpts?.mayShowUserSettingsDialog === true, posOpts);

ex = fakeExpo();
await native(ex);
check("GN4 already granted -> no second permission prompt", !ex.calls.includes("requestPerm"));

ex = fakeExpo({
  perm: { status: "undetermined", granted: false, canAskAgain: true },
  afterRequest: { status: "denied", granted: false, canAskAgain: true },
});
gpsErr = await errKind(() => native(ex));
check("GN5 permission denied -> kind denied, explains why, no position read",
  gpsErr?.kind === "denied" && /drop the property pin/.test(gpsErr.message) &&
  !ex.calls.some((c) => Array.isArray(c) && c[0] === "position"));

ex = fakeExpo({ perm: { status: "denied", granted: false, canAskAgain: false } });
gpsErr = await errKind(() => native(ex));
check("GN6 permanently denied -> kind blocked, points to Settings, does not re-prompt",
  gpsErr?.kind === "blocked" && /Settings/.test(gpsErr.message) && !ex.calls.includes("requestPerm"));

ex = fakeExpo({
  perm: { status: "undetermined", granted: false, canAskAgain: true },
  afterRequest: { status: "denied", granted: false, canAskAgain: false },
});
gpsErr = await errKind(() => native(ex));
check("GN7 'Don't allow' that blocks future prompts -> kind blocked", gpsErr?.kind === "blocked");

ex = fakeExpo({ services: false, enableProvider: "decline" });
gpsErr = await errKind(() => native(ex));
check("GN8 GPS/location services off and owner declines dialog -> kind services_disabled, no position read",
  gpsErr?.kind === "services_disabled" && ex.calls.includes("enableProvider") &&
  !ex.calls.some((c) => Array.isArray(c) && c[0] === "position"));

ex = fakeExpo({ services: false, enableProvider: "accept" });
const afterEnable = await native(ex);
check("GN9 owner turns location on from the system dialog -> coordinates obtained",
  afterEnable.latitude === 13.0827 && ex.calls.includes("enableProvider"));

ex = fakeExpo({ position: "hang", lastKnown: null });
gpsErr = await errKind(() => native(ex, { timers: instantTimers }));
check("GN10 GPS timeout with no recent fix -> kind timeout (no invented coordinate)",
  gpsErr?.kind === "timeout");
const lkOpts = ex.calls.find((c) => Array.isArray(c) && c[0] === "lastKnown")?.[1];
check("GN11 timeout fallback only accepts a fix <= 60 s old and <= 100 m accurate",
  lkOpts?.maxAge === 60000 && lkOpts?.requiredAccuracy === 100, lkOpts);

ex = fakeExpo({ position: "hang", lastKnown: { coords: { latitude: 13.05, longitude: 80.21, accuracy: 30 } } });
const recentFix = await native(ex, { timers: instantTimers });
check("GN12 timeout but a recent real device fix exists -> used and labelled last_known",
  recentFix.latitude === 13.05 && recentFix.source === "last_known");

gpsErr = await errKind(() => native(fakeExpo({ position: codedErr("ERR_LOCATION_SETTINGS_UNSATISFIED", "Location request failed due to unsatisfied device settings") })));
check("GN13 ERR_LOCATION_SETTINGS_UNSATISFIED -> services_disabled", gpsErr?.kind === "services_disabled");
gpsErr = await errKind(() => native(fakeExpo({ position: codedErr("ERR_CURRENT_LOCATION_IS_UNAVAILABLE", "Current location is unavailable. Make sure that location services are enabled") })));
check("GN14 ERR_CURRENT_LOCATION_IS_UNAVAILABLE -> unavailable", gpsErr?.kind === "unavailable");
gpsErr = await errKind(() => native(fakeExpo({ position: codedErr("ERR_LOCATION_UNAUTHORIZED", "Not authorized to use location services") })));
check("GN15 ERR_LOCATION_UNAUTHORIZED -> denied", gpsErr?.kind === "denied");
gpsErr = await errKind(() => native(fakeExpo({ position: { coords: { latitude: 999, longitude: 80 } } })));
check("GN16 invalid coordinates from device -> unavailable (never passed on)", gpsErr?.kind === "unavailable");

gpsErr = await errKind(() => currentLoc.requestCurrentDeviceLocation({
  navigatorObj: {}, windowObj: null, platformOS: "android",
  expoLocationLoader: async () => { throw new Error("Cannot find native module 'ExpoLocation'"); },
}));
check("GN17 native module missing -> module_unavailable (not the old generic 'GPS unavailable')",
  gpsErr?.kind === "module_unavailable");

// Map + marker update, and persistence of the GPS pin into the submission.
const nativeMapSrc = readFileSync(join(SRC, "shared", "components", "PropertyLocationMap.js"), "utf8");
check("GN18 picker passes expo-location on native and sets the GPS pin as the selected location",
  pickerSrc.includes('import("expo-location")') &&
  pickerSrc.includes("expoLocationLoader: loadExpoLocation") &&
  /requestCurrentDeviceLocation\(\{[\s\S]*?\}\);\s*const next = withCoordinates\(null, coords\.latitude, coords\.longitude\);[\s\S]*?setSelected\(next\);/.test(pickerSrc));
check("GN19 map re-centres and the marker follows when the selected coordinates change",
  nativeMapSrc.includes("animateToRegion") &&
  nativeMapSrc.includes("[loc?.latitude, loc?.longitude]") &&
  /<Marker[\s\S]*?coordinate=\{coordinate\}/.test(nativeMapSrc));
const gpsLoc = core.withCoordinates(null, gpsNative.latitude, gpsNative.longitude);
const gpsCreate = owner.buildPayload({ ...baseProperty, propertyLocation: gpsLoc });
check("GN20 GPS coordinates persist into the create-property payload",
  gpsCreate.latitude === 13.0827 && gpsCreate.longitude === 80.2707, gpsCreate);
check("GN21 blocked permission offers Open Settings on native only",
  pickerSrc.includes("Linking.openSettings()") && pickerSrc.includes('e?.kind === "blocked" && Platform.OS !== "web"'));
const appJsonLoc = JSON.parse(readFileSync(join(ROOT, "..", "app.json"), "utf8"));
const locPlugin = (appJsonLoc.expo.plugins || []).find((p) => Array.isArray(p) && p[0] === "expo-location");
check("GN22 expo-location plugin registered with background location OFF",
  locPlugin && locPlugin[1].isAndroidBackgroundLocationEnabled === false &&
  locPlugin[1].isAndroidForegroundServiceEnabled === false &&
  !appJsonLoc.expo.android.permissions.includes("android.permission.ACCESS_BACKGROUND_LOCATION"));
const pkgLoc = JSON.parse(readFileSync(join(ROOT, "..", "package.json"), "utf8"));
check("GN23 expo-location is a dependency", typeof pkgLoc.dependencies["expo-location"] === "string");

check("W1 Web map checks EXPO_PUBLIC_GOOGLE_MAPS_API_KEY and handles gm_authFailure",
  webMap.includes("EXPO_PUBLIC_GOOGLE_MAPS_API_KEY") &&
  webMap.includes("gm_authFailure") &&
  webMap.includes("isWebMapsConfigured") &&
  webMap.includes("missing EXPO_PUBLIC_GOOGLE_MAPS_API_KEY"));

const detailModalSrc = readFileSync(join(SRC, "features", "buyer", "components", "PropertyDetailModal.js"), "utf8");
const locSecSrc = readFileSync(join(SRC, "features", "buyer", "components", "PropertyLocationSection.js"), "utf8");
check("V1 PropertyDetailModal & PropertyLocationSection pass loading state & support buyer/dealer/guest/legacy",
  detailModalSrc.includes("loading={loadingLocation}") &&
  locSecSrc.includes("Loading property map location") &&
  locSecSrc.includes("Open in Google Maps") &&
  locSecSrc.includes("Log in to view the exact property location on the map."));

const appJson = JSON.parse(readFileSync(join(ROOT, "..", "app.json"), "utf8"));
check("N1 app.json declares Android & iOS runtime location permissions for optional current-location button",
  Array.isArray(appJson?.expo?.android?.permissions) &&
  appJson.expo.android.permissions.includes("android.permission.ACCESS_FINE_LOCATION") &&
  Boolean(appJson?.expo?.ios?.infoPlist?.NSLocationWhenInUseUsageDescription));

console.log(failures ? `\n${failures} failure(s)` : "\nall property location checks passed");
process.exit(failures ? 1 : 0);
