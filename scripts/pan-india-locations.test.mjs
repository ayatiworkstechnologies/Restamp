// Regression tests for Phase A: Pan-India property location & buyer discovery.
// Run with: node scripts/pan-india-locations.test.mjs
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stageRoleDeps, applyRoleImports, stageApiClient } from "./lib/stageRoleDeps.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SHARED_API = join(ROOT, "..", "src", "shared", "api");
const OWNER_API = join(ROOT, "..", "src", "features", "owner", "api");
const tmp = mkdtempSync(join(tmpdir(), "pan-india-test-"));

stageRoleDeps(tmp);
stageApiClient(tmp);
copyFileSync(join(SHARED_API, "mappers.js"), join(tmp, "mappers.js"));
copyFileSync(join(SHARED_API, "googlePlaces.js"), join(tmp, "googlePlaces.js"));
copyFileSync(join(OWNER_API, "owner.js"), join(tmp, "owner.js"));

writeFileSync(
  join(tmp, "owner.js"),
  readFileSync(join(tmp, "owner.js"), "utf8")
    .replace(/from "[^"]*client(\.js)?"/g, 'from "./client.js"')
    .replace(/from "[^"]*mappers(\.js)?"/g, 'from "./mappers.js"')
);
writeFileSync(
  join(tmp, "googlePlaces.js"),
  readFileSync(join(tmp, "googlePlaces.js"), "utf8")
    .replace(/from "[^"]*client(\.js)?"/g, 'from "./client.js"')
);
applyRoleImports(tmp, ["owner.js"]);

const owner = await import(pathToFileURL(join(tmp, "owner.js")).href);
const mappers = await import(pathToFileURL(join(tmp, "mappers.js")).href);
const places = await import(pathToFileURL(join(tmp, "googlePlaces.js")).href);

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

// 1. Pan-India PIN validation (accepts valid 6-digit Indian PINs, rejects invalid)
for (const pin of ["110001", "400001", "560038", "600040", "600119", "641001", "700001"]) {
  check(`P1 accept PIN ${pin}`, owner.isValidIndianPincode(pin) === true);
}
for (const pin of ["000001", "012345", "12345", "1234567", "abcdef", "", "   "]) {
  check(`P2 reject PIN ${JSON.stringify(pin)}`, owner.isValidIndianPincode(pin) === false);
}

// 2. Owner payload creation includes state/state_code/district/city/locality/pincode with NO Chennai fallback
const kaPayload = owner.buildPayload({
  title: "Indiranagar Home",
  lookingTo: "Rent",
  propertyType: "Apartment",
  state: "Karnataka",
  stateCode: "KA",
  district: "Bengaluru Urban",
  city: "Bengaluru",
  locality: "Indiranagar",
  subLocality: "100 Feet Road",
  pincode: "560038",
  price: 45000,
  propertyLocation: { latitude: 12.9784, longitude: 77.6408, googlePlaceId: "ChIJ-ka", formattedAddress: "Indiranagar, Bengaluru" },
});
check(
  "P3 buildPayload sends Pan-India fields",
  kaPayload.state === "Karnataka" &&
    kaPayload.state_code === "KA" &&
    kaPayload.district === "Bengaluru Urban" &&
    kaPayload.city === "Bengaluru" &&
    kaPayload.locality === "Indiranagar" &&
    kaPayload.sub_locality === "100 Feet Road" &&
    kaPayload.pincode === "560038",
  kaPayload
);

let missingCityErr = null;
try {
  owner.buildPayload({
    title: "No City Flat",
    lookingTo: "Buy",
    propertyType: "Apartment",
    locality: "Koramangala",
    pincode: "560034",
    price: 9000000,
  });
} catch (e) {
  missingCityErr = e.message;
}
check("P4 buildPayload does NOT fall back to Chennai when city is omitted", /City is required/i.test(missingCityErr || ""), missingCityErr);

// 3. Edit hydration + display mapping keep Pan-India fields
const editForm = owner.toEditForm({
  listing_id: 99,
  title: "RS Puram Home",
  transaction_type: "BUY",
  property_type: "VILLA",
  price_paise: 1200000000,
  price_period: "TOTAL",
  state: "Tamil Nadu",
  state_code: "TN",
  district: "Coimbatore",
  city: "Coimbatore",
  locality: "RS Puram",
  sub_locality: "DB Road",
  pincode: "641002",
  photos: [],
});
check(
  "P5 toEditForm preserves state/stateCode/district/city/locality/pincode",
  editForm.state === "Tamil Nadu" &&
    editForm.stateCode === "TN" &&
    editForm.district === "Coimbatore" &&
    editForm.city === "Coimbatore" &&
    editForm.locality === "RS Puram" &&
    editForm.pincode === "641002",
  editForm
);

const ownerProp = owner.toOwnerProperty({
  listing_id: 99,
  title: "RS Puram Home",
  transaction_type: "BUY",
  property_type: "VILLA",
  price_paise: 1200000000,
  price_period: "TOTAL",
  price_display: "₹1.20 Cr",
  state: "Tamil Nadu",
  state_code: "TN",
  district: "Coimbatore",
  city: "Coimbatore",
  locality: "RS Puram",
  sub_locality: "DB Road",
  pincode: "641002",
});
check(
  "P6 toOwnerProperty maps Pan-India fields",
  ownerProp.state === "Tamil Nadu" &&
    ownerProp.stateCode === "TN" &&
    ownerProp.district === "Coimbatore" &&
    ownerProp.city === "Coimbatore" &&
    ownerProp.pincode === "641002",
  ownerProp
);

// 4. Google Places client carries address components cleanly
const det = await places.fetchPlaceLocation("ChIJ_cbe", {
  get: async () => ({
    latitude: 11.0085,
    longitude: 76.9499,
    google_place_id: "ChIJ_cbe",
    formatted_address: "RS Puram, Coimbatore, Tamil Nadu 641002, India",
    locality: "RS Puram",
    sub_locality: "DB Road",
    city: "Coimbatore",
    district: "Coimbatore",
    state: "Tamil Nadu",
    state_code: "TN",
    postal_code: "641002",
  }),
});
check(
  "P7 fetchPlaceLocation carries Pan-India address components",
  det.state === "Tamil Nadu" &&
    det.stateCode === "TN" &&
    det.district === "Coimbatore" &&
    det.city === "Coimbatore" &&
    det.locality === "RS Puram" &&
    det.subLocality === "DB Road" &&
    det.postalCode === "641002",
  det
);

// 5. Buyer mappers forward state/district/city/locality/pincode without Chennai assumptions
const buyerParams = mappers.buildListingParams(
  {
    dealTab: "Buy",
    state: "Maharashtra",
    district: "Mumbai Suburban",
    city: "Mumbai",
    locality: "Bandra West",
    pincode: "400050",
  },
  1,
  20
);
check(
  "P8 buildListingParams forwards state/district/city/locality/pincode",
  buyerParams.state === "Maharashtra" &&
    buyerParams.district === "Mumbai Suburban" &&
    buyerParams.city === "Mumbai" &&
    buyerParams.locality === "Bandra West" &&
    buyerParams.pincode === "400050",
  buyerParams
);

const uiCard = mappers.toUiProperty({
  listing_id: 123,
  title: "Bandra Apartment",
  price_paise: 2500000000,
  price_display: "₹2.50 Cr",
  transaction_type: "BUY",
  property_type: "APARTMENT",
  locality: "Bandra West",
  sub_locality: "Pali Hill",
  city: "Mumbai",
  district: "Mumbai Suburban",
  state: "Maharashtra",
  state_code: "MH",
  pincode: "400050",
  location_label: "Bandra West, Mumbai",
  photo_count: 3,
});
check(
  "P9 toUiProperty exposes subLocality/district/state/stateCode/city/pincode",
  uiCard.subLocality === "Pali Hill" &&
    uiCard.district === "Mumbai Suburban" &&
    uiCard.state === "Maharashtra" &&
    uiCard.stateCode === "MH" &&
    uiCard.city === "Mumbai" &&
    uiCard.pincode === "400050",
  uiCard
);

// 6. Source checks: empty defaults + no hardcoded Chennai fallback in Add Property & Buyer Search
const addSrc = readFileSync(join(ROOT, "..", "src", "features", "owner", "screens", "OwnerAddPropertyScreen.js"), "utf8");
const searchSrc = readFileSync(join(ROOT, "..", "src", "features", "buyer", "screens", "SearchScreen.js"), "utf8");
const modalSrc = readFileSync(join(ROOT, "..", "src", "features", "buyer", "components", "SearchPropertyModal.js"), "utf8");
const dealerLocSrc = readFileSync(join(ROOT, "..", "src", "shared", "api", "dealerLocations.js"), "utf8");

check("P10 OwnerAddProperty has no hardcoded Chennai initial city/district",
  !/useState\("Chennai"\)/.test(addSrc) && addSrc.includes("useState(\"\")") && addSrc.includes("fetchIndianStates"));
check("P11 Buyer SearchScreen & Modal use Pan-India discovery options without Chennai fallback",
  !/:\s*"Chennai"/.test(searchSrc) && !/Enter Locality in Chennai/.test(modalSrc) && searchSrc.includes("fetchDiscoveryOptions"));
// District-based Dealer coverage retired the Chennai zone catalogue.
check("P12 Dealer location API has no hardcoded Chennai zones or legacy catalogue",
  !dealerLocSrc.includes('"North Chennai"') && !dealerLocSrc.includes("AGENT_ZONES") && !dealerLocSrc.includes("/broker/locality-catalog"));

console.log(failures === 0 ? "\nall pan-india location tests passed" : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
