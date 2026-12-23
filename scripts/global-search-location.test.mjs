import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");

const mappersUrl = pathToFileURL(path.join(ROOT, "src/shared/api/mappers.js")).href;
const propsUrl = pathToFileURL(path.join(ROOT, "src/features/buyer/data/properties.js")).href;

const mappers = await import(mappersUrl);
const props = await import(propsUrl);

// 1. Standardized 7 classifications across mappers & UI data
const EXPECTED_TYPES = [
  "Apartment",
  "Home / Villa",
  "Builder Floor",
  "Plot",
  "Land",
  "Studio Apartment",
  "Commercial",
];
assert.deepEqual(mappers.STANDARD_PROPERTY_TYPES, EXPECTED_TYPES);
assert.deepEqual(
  props.PROPERTY_TYPES.map((p) => p.name),
  EXPECTED_TYPES
);

// 2. Preserve Home / Villa + subtype display invariants
assert.equal(mappers.canonicalPropertyTypeLabel("HOUSE"), "Home / Villa");
assert.equal(mappers.canonicalPropertyTypeLabel("VILLA"), "Home / Villa");
assert.equal(mappers.canonicalPropertyTypeLabel("HOME_VILLA"), "Home / Villa");
assert.equal(mappers.canonicalPropertyTypeLabel("APARTMENT", "Builder Floor"), "Builder Floor");
assert.equal(mappers.canonicalPropertyTypeLabel("APARTMENT", "Studio Apartment"), "Studio Apartment");
assert.equal(mappers.canonicalPropertyTypeLabel("AGRICULTURAL_LAND"), "Land");
assert.equal(mappers.titleCaseType("HOUSE"), "House");
assert.equal(mappers.titleCaseType("VILLA"), "Villa");

// 3. buildListingParams combines pan-India filters & standardized types cleanly
const built = mappers.buildListingParams({
  dealType: "Buy",
  propertyType: "Home / Villa",
  bhk: "3 BHK",
  state: "Tamil Nadu",
  district: "Chennai",
  searchQuery: "3 BHK Villa Chennai",
  budgetMin: 7500000,
  budgetMax: 12500000,
  furnishing: "FURNISHED",
});
assert.equal(built.deal, "BUY");
assert.equal(built.property_type, "HOME_VILLA");
assert.equal(built.bedrooms, 3);
assert.equal(built.state, "Tamil Nadu");
assert.equal(built.district, "Chennai");
assert.equal(built.q, "3 BHK Villa Chennai");
assert.equal(built.min_price_paise, 750000000);
assert.equal(built.max_price_paise, 1250000000);

// Studio Apartment + Builder Floor + Land map to shared backend codes
assert.equal(mappers.buildListingParams({ propertyType: "Builder Floor" }).property_type, "BUILDER_FLOOR");
assert.equal(mappers.buildListingParams({ propertyType: "Studio Apartment" }).property_type, "STUDIO_APARTMENT");
assert.equal(mappers.buildListingParams({ propertyType: "Land" }).property_type, "AGRICULTURAL_LAND");

// 4. Empty search has NO silent Chennai or GPS restrictions
const emptyParams = mappers.buildListingParams({});
assert.equal(emptyParams.state, undefined);
assert.equal(emptyParams.district, undefined);
assert.equal(emptyParams.city, undefined);
assert.equal(emptyParams.q, undefined);

// 5. Verify SearchPropertyModal preserves existing buyer-flow invariants & uses nationwide location master
const modalSrc = fs.readFileSync(path.join(ROOT, "src/features/buyer/components/SearchPropertyModal.js"), "utf8");
assert.ok(modalSrc.includes('apiGet("/buyer/listings"'));
assert.ok(modalSrc.includes("suggReqId"));
assert.ok(modalSrc.includes("Matching Properties"));
assert.ok(!modalSrc.includes("/buyer/suggest"));
assert.ok(modalSrc.includes("fetchIndianStates"));
assert.ok(modalSrc.includes("searchDistricts"));
assert.ok(!modalSrc.includes("LOCALITY_LIST"));

// 6. Verify SearchScreen, HomeScreen, LoginScreen, ProfileScreen, OwnerProfileScreen integration
const searchSrc = fs.readFileSync(path.join(ROOT, "src/features/buyer/screens/SearchScreen.js"), "utf8");
assert.ok(searchSrc.includes("searchDistricts"));
assert.ok(searchSrc.includes('selectedDistrict || "District"'));
assert.ok(!searchSrc.includes("Anna Nagar, OMR, or Velachery"));

const homeSrc = fs.readFileSync(path.join(ROOT, "src/features/buyer/screens/HomeScreen.js"), "utf8");
assert.ok(homeSrc.includes("FEATURED_INDIA_LOCATIONS"));
assert.ok(homeSrc.includes("LocationCaptureModal"));
assert.ok(homeSrc.includes("state: filters.state"));

const loginSrc = fs.readFileSync(path.join(ROOT, "src/features/auth/screens/LoginScreen.js"), "utf8");
assert.ok(loginSrc.includes("LocationCaptureView"));
assert.ok(loginSrc.includes("step === 5"));

const profileSrc = fs.readFileSync(path.join(ROOT, "src/features/buyer/screens/ProfileScreen.js"), "utf8");
assert.ok(!profileSrc.includes("Registered residential address in Chennai."));
assert.ok(profileSrc.includes("LocationCaptureModal"));

const ownerProfileSrc = fs.readFileSync(path.join(ROOT, "src/features/owner/screens/OwnerProfileScreen.js"), "utf8");
assert.ok(ownerProfileSrc.includes("LocationCaptureModal"));

const locViewSrc = fs.readFileSync(path.join(ROOT, "src/features/location/LocationCaptureView.js"), "utf8");
assert.ok(locViewSrc.includes("Where are you looking from?"));
assert.ok(locViewSrc.includes("Use my current location"));
assert.ok(locViewSrc.includes("Enter location manually"));
assert.ok(locViewSrc.includes("Skip for now"));

console.log("ALL Restamp-App Global Search & Location assertions PASSED.");
