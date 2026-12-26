/**
 * Comprehensive Add Property reliability regression suite (frontend).
 * Run with: node scripts/add-property-reliability.test.mjs
 */
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stageRoleDeps, applyRoleImports, stageApiClient } from "./lib/stageRoleDeps.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const tmp = mkdtempSync(path.join(tmpdir(), "add-prop-reliability-"));
stageRoleDeps(tmp);
stageApiClient(tmp);
copyFileSync(path.join(root, "src/shared/api/mappers.js"), path.join(tmp, "mappers.js"));
copyFileSync(path.join(root, "src/features/owner/api/owner.js"), path.join(tmp, "owner.js"));
writeFileSync(
  path.join(tmp, "owner.js"),
  readFileSync(path.join(tmp, "owner.js"), "utf8")
    .replace(/from "[^"]*client(\.js)?"/g, 'from "./client.js"')
    .replace(/from "[^"]*mappers(\.js)?"/g, 'from "./mappers.js"')
);
applyRoleImports(tmp, ["owner.js"]);

const {
  buildPayload,
  buildUpdatePayload,
  toEditForm,
  normalizeUploadFile,
  parseOwnerNumeric,
  isValidOwnerPhone,
  orderPhotosWithCoverFirst,
  MAX_AREA_SQFT,
  MAX_TOTAL_FLOORS,
  MAX_PRICE_RUPEES,
} = await import(pathToFileURL(path.join(tmp, "owner.js")).href);

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

function baseLocation() {
  return {
    latitude: 13.0827,
    longitude: 80.2707,
    formattedAddress: "Anna Nagar, Chennai, Tamil Nadu 600040",
    placeId: "place_chennai_anna_nagar",
    state: "Tamil Nadu",
    stateCode: "TN",
    district: "Chennai",
    city: "Chennai",
    locality: "Anna Nagar",
    postalCode: "600040",
  };
}

function baseApartmentForm(overrides = {}) {
  return {
    lookingTo: "Rent",
    category: "Residential",
    propertyType: "Apartment",
    bhk: "2",
    phoneNumber: "+91 98401 23456",
    email: "owner@example.com",
    city: "Chennai",
    district: "Chennai",
    state: "Tamil Nadu",
    stateCode: "TN",
    locality: "Anna Nagar",
    subLocality: "2nd Avenue",
    apartmentSociety: "Sunrise Residency",
    houseNo: "14B",
    pincode: "600040",
    address: "Near Roundtana",
    location: baseLocation(),
    bedrooms: "2",
    bathrooms: "2",
    balconies: "1",
    carpetArea: "1200",
    builtUpArea: "1380",
    superBuiltUpArea: "1550",
    totalFloors: "8",
    floorOn: "3",
    duplex: "No",
    availabilityStatus: "Ready to Move",
    propertyAge: "1-5 Years",
    furnishing: "Semi-Furnished",
    propertyFacing: "East",
    rentAmount: "25000",
    depositAmount: "100000",
    maintAmount: "3000",
    maintenanceFrequency: "Monthly",
    rentNegotiable: true,
    availableFrom: "Immediately",
    tenantPreference: "Family",
    lockInPeriod: "1 Year",
    preferredAgreementDuration: "11 Months",
    otherRooms: ["Pooja Room"],
    coveredParking: 1,
    openParking: 1,
    amenities: ["Lift", "Power Backup"],
    propertyFeatures: ["Vastu Compliant"],
    additionalFeatures: ["Corner Property"],
    societyFeatures: ["24x7 Security"],
    overlooking: "Park",
    powerBackup: "Full",
    waterSupply: "Municipal Corporation",
    flooringType: "Vitrified",
    description: "Bright 2 BHK apartment near metro.",
    securityDeposit: "100000",
    maintenanceCharges: "3000",
    photos: [
      { id: "p1", url: "https://t.test/p1.jpg", category: "Living Room", isCover: false },
      { id: "p2", url: "https://t.test/p2.jpg", category: "Exterior View", isCover: true },
      { id: "p3", url: "https://t.test/p3.jpg", category: "Kitchen", isCover: false },
    ],
    images: ["https://t.test/p1.jpg", "https://t.test/p2.jpg", "https://t.test/p3.jpg"],
    coverPhoto: "https://t.test/p2.jpg",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. Numeric parsing correctness (no decimal digit-concatenation, no neg sign drop)
// ---------------------------------------------------------------------------
check("parseOwnerNumeric handles decimals accurately without concatenation", parseOwnerNumeric("1200.5") === 1200.5);
check("parseOwnerNumeric handles INR formatted numbers", parseOwnerNumeric(" ₹ 1,25,000 ") === 125000);
check("parseOwnerNumeric preserves negative sign so validators reject < 0", parseOwnerNumeric("-500") === -500);
check("parseOwnerNumeric handles scientific notation strictly", parseOwnerNumeric("1e4") === 10000);
check("parseOwnerNumeric returns NaN on letters/garbage", Number.isNaN(parseOwnerNumeric("1200abc")));
check("parseOwnerNumeric handles empty/null", parseOwnerNumeric("") === null && parseOwnerNumeric(null) === null);

const decPayload = buildPayload(
  baseApartmentForm({
    carpetArea: "1200.5",
    builtUpArea: "1380.2",
    superBuiltUpArea: "1550.8",
    rentAmount: "25000.4",
    securityDeposit: "100000.6",
    maintenanceCharges: "3000.5",
  })
);
check("decimal carpetArea rounds to 1201 (not 12005)", decPayload.area_value === 1201, decPayload.area_value);
check("decimal builtUpArea rounds to 1380", decPayload.built_up_area === 1380, decPayload.built_up_area);
check("decimal superBuiltUpArea rounds to 1551", decPayload.super_built_up_area === 1551, decPayload.super_built_up_area);
check("decimal rentAmount rounds to 25000", decPayload.price_rupees === 25000, decPayload.price_rupees);
check("decimal securityDeposit rounds to 100001", decPayload.rent_terms?.security_deposit_rupees === 100001);
check("decimal maintenanceCharges rounds to 3001", decPayload.rent_terms?.maintenance_rupees === 3001);

let negPriceThrew = false;
try {
  buildPayload(baseApartmentForm({ rentAmount: "-500" }));
} catch {
  negPriceThrew = true;
}
check("negative rentAmount throws validation error instead of becoming +500", negPriceThrew);

let subOnePriceThrew = false;
try {
  buildPayload(baseApartmentForm({ rentAmount: "0.4" }));
} catch {
  subOnePriceThrew = true;
}
check("sub-1 rupee rentAmount (0.4) throws instead of rounding to 0", subOnePriceThrew);

let sciPricePayload = buildPayload(baseApartmentForm({ rentAmount: "2e4" }));
check("scientific notation rentAmount (2e4) resolves to 20000", sciPricePayload.price_rupees === 20000);

// ---------------------------------------------------------------------------
// 2. Phone validation
// ---------------------------------------------------------------------------
check("valid Indian mobile passes", isValidOwnerPhone("+91 98401 23456") === true);
check("10-digit mobile passes", isValidOwnerPhone("9840123456") === true);
check("all-zeros fake number rejected", isValidOwnerPhone("0000000000") === false);
check("too-short phone rejected", isValidOwnerPhone("12345") === false);
check("letters in phone rejected", isValidOwnerPhone("98401abcde") === false);

// ---------------------------------------------------------------------------
// 3. Cover photo promotion to index 0 (create + update)
// ---------------------------------------------------------------------------
const coverOrdered = orderPhotosWithCoverFirst(
  [
    { id: "a", url: "https://t.test/a.jpg", category: "Living Room", isCover: false },
    { id: "b", url: "https://t.test/b.jpg", category: "Bedroom", isCover: true },
  ],
  { id: "b", url: "https://t.test/b.jpg", category: "Bedroom", isCover: true }
);
check("orderPhotosWithCoverFirst promotes cover to index 0", coverOrdered[0].id === "b" && coverOrdered[1].id === "a");

const objCoverPayload = buildPayload(
  baseApartmentForm({
    coverPhoto: { id: "p2", url: "https://t.test/p2.jpg", category: "Exterior View", isCover: true },
  })
);
check("buildPayload places coverPhoto at images[0]", decPayload.images[0] === "https://t.test/p2.jpg" && objCoverPayload.images[0] === "https://t.test/p2.jpg");
check("buildPayload places coverPhoto at photos[0]", decPayload.photos[0].url === "https://t.test/p2.jpg" && objCoverPayload.photos[0].url === "https://t.test/p2.jpg");

const updatePayload = buildUpdatePayload(baseApartmentForm());
check("buildUpdatePayload places coverPhoto at photos[0]", updatePayload.photos[0].url === "https://t.test/p2.jpg");

// ---------------------------------------------------------------------------
// 4. Land type isolation (Apartment -> Plot / Land / Commercial Land)
// ---------------------------------------------------------------------------
const plotPayload = buildPayload(
  baseApartmentForm({
    lookingTo: "Resale",
    propertyType: "Plot",
    bhk: "3",
    bedrooms: "3",
    bathrooms: "2",
    balconies: "2",
    totalFloors: "8",
    floorOn: "3",
    duplex: "Yes",
    furnishing: "Fully Furnished",
    otherRooms: ["Pooja Room", "Study Room"],
    title: "",
    rentAmount: "7500000",
    securityDeposit: "200000",
    maintenanceCharges: "0",
  })
);
check("Plot strips bedrooms/bathrooms/balconies", plotPayload.bedrooms === null && plotPayload.bathrooms === null && plotPayload.balconies === null);
check("Plot strips total_floors/floor_on/is_duplex", plotPayload.total_floors === null && plotPayload.floor_on === null && plotPayload.is_duplex === null);
check("Plot strips furnishing and other_rooms", plotPayload.furnishing === null && plotPayload.other_rooms.length === 0);
check("Plot title never starts with leaked BHK", !/BHK/i.test(plotPayload.title), plotPayload.title);
check("Plot Resale sets rent_terms to null", plotPayload.rent_terms === null);

const commLandPayload = buildPayload(
  baseApartmentForm({
    lookingTo: "Resale",
    category: "Commercial",
    propertyType: "Commercial Land",
    bhk: "2",
    bedrooms: "2",
    totalFloors: "5",
    furnishing: "Semi-Furnished",
    title: "",
    rentAmount: "15000000",
  })
);
check("Commercial Land maps property_type=COMMERCIAL + subtype='Commercial Land'", commLandPayload.property_type === "COMMERCIAL" && commLandPayload.property_subtype === "Commercial Land");
check("Commercial Land strips bedrooms/floors/furnishing", commLandPayload.bedrooms === null && commLandPayload.total_floors === null && commLandPayload.furnishing === null);

// ---------------------------------------------------------------------------
// 5. All transaction & property type combinations + Pan-India & Unicode
// ---------------------------------------------------------------------------
const builderFloorNew = buildPayload(
  baseApartmentForm({
    lookingTo: "New",
    category: "Residential",
    propertyType: "Builder Floor",
    bhk: "3",
    rentAmount: "9500000",
    city: "Bengaluru",
    district: "Bengaluru Urban",
    state: "Karnataka",
    stateCode: "KA",
    locality: "Indiranagar",
    pincode: "560038",
    location: {
      ...baseLocation(),
      latitude: 12.9784,
      longitude: 77.6408,
      state: "Karnataka",
      stateCode: "KA",
      district: "Bengaluru Urban",
      city: "Bengaluru",
      locality: "Indiranagar",
      postalCode: "560038",
    },
    title: "Kāveri Enclave & Co. — Phase 1",
  })
);
check("New + Builder Floor maps BUY + APARTMENT + Builder Floor subtype",
  builderFloorNew.transaction_type === "BUY" &&
  builderFloorNew.property_type === "APARTMENT" &&
  builderFloorNew.property_subtype === "Builder Floor" &&
  builderFloorNew.price_period === "TOTAL"
);
check("Pan-India Bengaluru + Unicode title preserved cleanly",
  builderFloorNew.city === "Bengaluru" &&
  builderFloorNew.state === "Karnataka" &&
  builderFloorNew.pincode === "560038" &&
  builderFloorNew.title.includes("Kāveri Enclave")
);

const leasePlot = buildPayload(
  baseApartmentForm({
    lookingTo: "Lease",
    category: "Residential",
    propertyType: "Plot",
    rentAmount: "45000",
    securityDeposit: "0",
    maintenanceCharges: "0",
    city: "Jaipur",
    district: "Jaipur",
    state: "Rajasthan",
    stateCode: "RJ",
    locality: "Vaishali Nagar",
    pincode: "302021",
    location: {
      ...baseLocation(),
      latitude: 26.9124,
      longitude: 75.7873,
      state: "Rajasthan",
      stateCode: "RJ",
      district: "Jaipur",
      city: "Jaipur",
      locality: "Vaishali Nagar",
      postalCode: "302021",
    },
  })
);
check("Lease + Plot preserves rent_terms and zero deposit",
  leasePlot.transaction_type === "LEASE" &&
  leasePlot.property_type === "PLOT" &&
  leasePlot.price_period === "MONTHLY" &&
  leasePlot.rent_terms?.security_deposit_rupees === 0
);

// ---------------------------------------------------------------------------
// 6. Edit hydration round-trip (toEditForm)
// ---------------------------------------------------------------------------
const editForm = toEditForm({
  listing_id: 99,
  title: "Sunrise Residency",
  transaction_type: "RESALE",
  property_type: "COMMERCIAL",
  property_subtype: "Shop",
  price_paise: 1250000000,
  price_period: "TOTAL",
  state: "Maharashtra",
  state_code: "MH",
  district: "Pune",
  city: "Pune",
  locality: "Koregaon Park",
  sub_locality: "Lane 5",
  pincode: "411001",
  address_line: "North Main Road",
  latitude: 18.5362,
  longitude: 73.894,
  area_value: 950,
  built_up_area: 1100,
  super_built_up_area: 1250,
  total_floors: 4,
  floor_on: "Ground",
  is_duplex: false,
  furnishing: "SEMI_FURNISHED",
  property_age_band: "1-5 Years",
  facing: "North",
  covered_parking: 2,
  open_parking: 1,
  amenities: ["Lift"],
  property_features: ["Corner Property"],
  additional_features: [],
  society_features: [],
  overlooking: ["Main Road"],
  other_rooms: [],
  photos: [
    { id: 1, url: "https://t.test/shop1.jpg", category: "Exterior View", is_cover: true, order_index: 0 },
  ],
});
check("toEditForm preserves commercial Shop + Pune state/pincode",
  editForm.category === "Commercial" &&
  editForm.propertyType === "Shop" &&
  editForm.city === "Pune" &&
  editForm.pincode === "411001" &&
  editForm.monthlyRent === "12500000" &&
  editForm.carpetArea === "950"
);

// ---------------------------------------------------------------------------
// 7. Upload file validation (HEIC / oversize / valid normalized MIME)
// ---------------------------------------------------------------------------
let heicRejected = false;
try {
  normalizeUploadFile({ name: "IMG_001.heic", type: "image/heic", size: 1024, uri: "file:///IMG_001.heic" });
} catch {
  heicRejected = true;
}
check("normalizeUploadFile rejects HEIC locally", heicRejected);

let oversizeRejected = false;
try {
  normalizeUploadFile({ name: "big.jpg", type: "image/jpeg", size: 11 * 1024 * 1024, uri: "file:///big.jpg" });
} catch {
  oversizeRejected = true;
}
check("normalizeUploadFile rejects >10MB file locally", oversizeRejected);

const pngNorm = normalizeUploadFile({ name: "pic.png", type: "image/jpeg", size: 5000, uri: "file:///pic.png" });
check("normalizeUploadFile aligns mismatched MIME with .png extension", pngNorm.type === "image/png" && pngNorm.name === "pic.png");

// ---------------------------------------------------------------------------
// 8. Screen static reliability invariants
// ---------------------------------------------------------------------------
const screenSrc = readFileSync(path.join(root, "src/features/owner/screens/OwnerAddPropertyScreen.js"), "utf8");
check("screen uses synchronous submittingRef double-tap guard", screenSrc.includes("submittingRef.current = true"));
check("screen clears stale fields via applyPropertySelection", screenSrc.includes("applyPropertySelection("));
check("screen gates Room/Floor/Furnishing/OtherRooms with !isLandType(propertyType)",
  (screenSrc.match(/!isLandType\(propertyType\)/g) || []).length >= 7
);
check("screen clamps handleNext step progression to <= 7", screenSrc.includes("Math.min(7, prev + 1)"));
check("screen reconciles cover photo order after retry uploads", screenSrc.includes("orderPhotosWithCoverFirst"));
check("screen clears stale subLocality on LocationPickerModal onConfirm",
  screenSrc.includes('setSubLocality(loc.subLocality || "")') || screenSrc.includes("setSubLocality(applied.subLocality)")
);
check("screen wires errors.builtUpArea, errors.superBuiltUpArea, errors.securityDeposit, errors.maintenanceCharges",
  screenSrc.includes("error={errors.builtUpArea}") &&
  screenSrc.includes("error={errors.superBuiltUpArea}") &&
  screenSrc.includes("error={errors.securityDeposit}") &&
  screenSrc.includes("error={errors.maintenanceCharges}")
);
check("constants align with backend integer caps", MAX_AREA_SQFT === 4294967295 && MAX_TOTAL_FLOORS === 65535 && MAX_PRICE_RUPEES === 999999999999);
check("screen uses future-safe relative date options instead of stale 2026 dates",
  !screenSrc.includes("25 Sep 2026") &&
  !screenSrc.includes("15 Oct 2026") &&
  !screenSrc.includes("01 Nov 2026") &&
  screenSrc.includes("Within 1 Month")
);
check("screen Review omits non-persisted rent terms on Resale/New",
  screenSrc.includes('lookingTo !== "Resale" && lookingTo !== "New" && rentNegotiable === "Yes"')
);

if (failures > 0) {
  console.error(`\nFAILED: ${failures} checks`);
  process.exit(1);
}
console.log("\nALL ADD PROPERTY RELIABILITY CHECKS PASSED");
