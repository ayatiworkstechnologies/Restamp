// Offline regression tests for:
// 1. Google Places State & District autocomplete helpers (mocked API responses)
// 2. Manual Locality & PIN Code inputs (autocomplete removed cleanly)
// 3. Google Places confirmation & switching stale-field clearing (Ayatiworks 600018)
// 4. Property Name cover title priority & "1 RK" BHK formatting across UI/API mappers
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stageRoleDeps, applyRoleImports, stageApiClient } from "./lib/stageRoleDeps.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
let failures = 0;

function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? ` (${JSON.stringify(extra)})` : ""}`);
  }
}

// Stage pure modules in temp dir to avoid React Native runtime imports
const tmp = mkdtempSync(join(tmpdir(), "loc-title-test-"));
stageRoleDeps(tmp);
stageApiClient(tmp);
copyFileSync(join(SRC, "shared", "api", "googlePlaces.js"), join(tmp, "googlePlaces.js"));
copyFileSync(join(SRC, "shared", "api", "mappers.js"), join(tmp, "mappers.js"));
copyFileSync(join(SRC, "features", "owner", "api", "owner.js"), join(tmp, "owner.js"));
copyFileSync(join(SRC, "features", "owner", "utils", "locationCascade.js"), join(tmp, "locationCascade.js"));
writeFileSync(
  join(tmp, "googlePlaces.js"),
  readFileSync(join(tmp, "googlePlaces.js"), "utf8").replace(/from "\.\/client(\.js)?"/g, 'from "./client.js"'),
);
writeFileSync(
  join(tmp, "owner.js"),
  readFileSync(join(tmp, "owner.js"), "utf8")
    .replace(/from "[^"]*client(\.js)?"/g, 'from "./client.js"')
    .replace(/from "[^"]*mappers(\.js)?"/g, 'from "./mappers.js"'),
);
applyRoleImports(tmp, ["googlePlaces.js", "mappers.js", "owner.js"]);

const places = await import(pathToFileURL(join(tmp, "googlePlaces.js")).href);
const cascade = await import(pathToFileURL(join(tmp, "locationCascade.js")).href);
const owner = await import(pathToFileURL(join(tmp, "owner.js")).href);
const mappers = await import(pathToFileURL(join(tmp, "mappers.js")).href);

const STATES = [
  { id: 1, name: "Karnataka", code: "KA" },
  { id: 2, name: "Tamil Nadu", code: "TN" },
];

// 1. State autocomplete merges canonical ids/codes and filters test noise
{
  const seen = [];
  const res = await places.autocompleteIndianStates("t", {
    states: STATES,
    sessionToken: "tok-1",
    get: async (path, params) => {
      seen.push({ path, params });
      return {
        items: [
          { place_id: "ChIJTamilNadu", name: "Tamil Nadu", secondary_text: "India" },
          { place_id: "ChIJTestState", name: "E2E State", secondary_text: "India" },
        ],
      };
    },
  });
  check("GP1 states hits /owner/places/states with 1-char query", seen[0].path === "/owner/places/states" && seen[0].params.q === "t");
  check("GP2 states merges canonical code & drops E2E State", res.length === 1 && res[0].code === "TN" && res[0].id === 2);
}

// 2. District autocomplete scoped to state, supports "c", drops test/sublocality noise
{
  const seen = [];
  const res = await places.autocompleteIndianDistricts("Tamil Nadu", "c", {
    sessionToken: "tok-2",
    get: async (path, params) => {
      seen.push({ path, params });
      return {
        items: [
          { place_id: "ChIJChennai", name: "Chennai", state: "Tamil Nadu", secondary_text: "Tamil Nadu, India", types: ["locality"] },
          { place_id: "ChIJCoimbatore", name: "Coimbatore", state: "Tamil Nadu", secondary_text: "Tamil Nadu, India", types: ["locality"] },
          { place_id: "ChIJCuddalore", name: "Cuddalore", state: "Tamil Nadu", secondary_text: "Tamil Nadu, India", types: ["locality"] },
          { place_id: "ChIJChengalpattu", name: "Chengalpattu", state: "Tamil Nadu", secondary_text: "Tamil Nadu, India", types: ["locality"] },
          { place_id: "ChIJE2E", name: "E2E District", state: "Tamil Nadu", secondary_text: "Tamil Nadu, India", types: ["administrative_area_level_2"] },
          { place_id: "ChIJWrongState", name: "Chittoor", state: "Andhra Pradesh", secondary_text: "Andhra Pradesh, India", types: ["locality"] },
        ],
      };
    },
  });
  check("GP3 districts passes state & q='c'", seen[0].path === "/owner/places/districts" && seen[0].params.state === "Tamil Nadu" && seen[0].params.q === "c");
  check(
    "GP4 districts returns TN districts and strips E2E & cross-state rows",
    JSON.stringify(res.map((d) => d.name)) === JSON.stringify(["Chennai", "Coimbatore", "Cuddalore", "Chengalpattu"]),
    res,
  );
  const blankStateRes = await places.autocompleteIndianDistricts("", "c", { get: async () => ({ items: [] }) });
  check("GP5 districts returns empty without a state", blankStateRes.length === 0);
}

// 3. resolveGoogleDistrictChoice normalizes towns -> district without breaking offline fallback
{
  const chidambaram = await places.resolveGoogleDistrictChoice(
    { placeId: "ChIJChid", name: "Chidambaram", state: "Tamil Nadu" },
    {
      expectedState: "Tamil Nadu",
      get: async () => ({
        latitude: 11.4,
        longitude: 79.69,
        locality: null,
        city: "Chidambaram",
        district: "Cuddalore",
        state: "Tamil Nadu",
        state_code: "TN",
      }),
    },
  );
  check("GP6 town resolves canonical administrative district Cuddalore", chidambaram.district === "Cuddalore" && chidambaram.city === "Chidambaram");

  const offlineFallback = await places.resolveGoogleDistrictChoice(
    { placeId: "ChIJFail", name: "Coimbatore", state: "Tamil Nadu" },
    { expectedState: "Tamil Nadu", get: async () => { throw new Error("network"); } },
  );
  check("GP7 district choice falls back cleanly on details error", offlineFallback.district === "Coimbatore");
}

// 4. Ayatiworks / Google Places switching & stale-field clearing
{
  const ayati = await places.fetchPlaceLocation("ChIJ-XNgL6ZnUjoR6oqfxRzldcA", {
    get: async () => ({
      latitude: 13.032887,
      longitude: 80.2508512,
      google_place_id: "ChIJ-XNgL6ZnUjoR6oqfxRzldcA",
      formatted_address: "No.18/24, TTK Road, Sri Ram Nagar, Alwarpet, Chennai, Tamil Nadu 600018, India",
      establishment_name: "Ayatiworks Technologies LLP",
      street_address: "18/24 TTK Road",
      locality: "Alwarpet",
      sub_locality: "Sri Ram Nagar",
      city: "Chennai",
      district: "Chennai",
      state: "Tamil Nadu",
      state_code: "TN",
      postal_code: "600018",
    }),
  });
  check(
    "GP8 fetchPlaceLocation preserves establishmentName separately from Alwarpet locality",
    ayati.locality === "Alwarpet" && ayati.establishmentName === "Ayatiworks Technologies LLP" && ayati.postalCode === "600018",
  );

  const afterAyati = cascade.applyPickedPlaceToFormState({}, ayati);
  check(
    "GP9 applyPickedPlaceToFormState fills Alwarpet + 600018 (never establishmentName)",
    afterAyati.locality === "Alwarpet" && afterAyati.subLocality === "Sri Ram Nagar" && afterAyati.pincode === "600018" && afterAyati.stateCode === "TN",
  );

  const sparsePlace = {
    latitude: 12.9716,
    longitude: 77.5946,
    googlePlaceId: "ChIJSparseKA",
    locality: null,
    subLocality: null,
    city: "Bengaluru",
    district: "Bengaluru Urban",
    state: "Karnataka",
    stateCode: "KA",
    postalCode: null,
  };
  const afterSwitch = cascade.applyPickedPlaceToFormState({ ...afterAyati, propertyLocation: ayati }, sparsePlace);
  check(
    "GP10 switching to another place with null locality/postalCode clears stale Alwarpet & 600018",
    afterSwitch.locality === "" && afterSwitch.subLocality === "" && afterSwitch.pincode === "" && afterSwitch.stateName === "Karnataka" && afterSwitch.stateCode === "KA",
    afterSwitch,
  );
}

// 5. LocationAutocompleteFields removes DB Locality/PIN autocomplete while keeping manual inputs
{
  const locFieldsSrc = readFileSync(join(SRC, "features", "owner", "components", "LocationAutocompleteFields.js"), "utf8");
  check(
    "LA1 LocationAutocompleteFields uses Google States/Districts helpers and removes searchLocalities/searchPincodes",
    locFieldsSrc.includes("autocompleteIndianStates") &&
      locFieldsSrc.includes("autocompleteIndianDistricts") &&
      !locFieldsSrc.includes("searchLocalities") &&
      !locFieldsSrc.includes("searchPincodes") &&
      !locFieldsSrc.includes("searchDistricts"),
  );
  check(
    "LA2 Only State and District render ChipRow (Locality & PIN Code are plain manual FormInputs)",
    (locFieldsSrc.match(/<ChipRow/g) || []).length === 2 &&
      locFieldsSrc.includes('label="Locality"') &&
      locFieldsSrc.includes('label="PIN Code"'),
  );
}

// 6. Property Name cover title priority & BHK formatting across Create/Review/Cards/Edit
{
  check(
    "PT1 Explicit Property Name overrides BHK + Property Type",
    owner.formatPropertyTitle({ propertyName: "Sunrise Residency", bhk: "1 RK", category: "Residential", propertyType: "Apartment" }) === "Sunrise Residency",
  );
  check(
    "PT2 Empty/whitespace Property Name falls back to BHK/Type",
    owner.formatPropertyTitle({ propertyName: "   ", bhk: "1 RK", category: "Residential", propertyType: "Apartment", locality: "Alwarpet" }) === "1 RK Apartment in Alwarpet",
  );
  check(
    "PT3 formatBhkChip prevents '1 RK BHK' duplication",
    owner.formatBhkChip("1 RK") === "1 RK" && owner.formatBhkChip("2") === "2 BHK" && owner.formatBhkChip("N/A") === null,
  );

  const payloadWithTitle = owner.buildPayload({
    lookingTo: "Rent",
    category: "Residential",
    propertyType: "Apartment",
    bhk: "1 RK",
    price: "30000",
    state: "Tamil Nadu",
    stateCode: "TN",
    district: "Chennai",
    locality: "Alwarpet",
    pincode: "600018",
    propertyName: "Sunrise Residency",
    propertyLocation: { latitude: 13.032887, longitude: 80.2508512 },
  });
  check("PT4 buildPayload sends Sunrise Residency as title", payloadWithTitle.title === "Sunrise Residency");

  const mappedOwner = owner.toOwnerProperty({
    listing_id: 42,
    title: "Sunrise Residency",
    transaction_type: "RENT",
    property_type: "APARTMENT",
    price_paise: 3000000,
    price_period: "MONTHLY",
    locality: "Alwarpet",
    city: "Chennai",
    photos: [],
    gallery: [],
  });
  check("PT5 toOwnerProperty preserves Sunrise Residency as title", mappedOwner.title === "Sunrise Residency");

  const mappedBuyer = mappers.toUiProperty({
    listing_id: 42,
    title: "Sunrise Residency",
    transaction_type: "RENT",
    property_type: "APARTMENT",
    price_paise: 3000000,
    locality: "Alwarpet",
    city: "Chennai",
    photos: [],
  });
  check("PT6 Buyer mapper preserves Sunrise Residency as title", mappedBuyer.title === "Sunrise Residency");

  const editForm = owner.toEditForm({
    listing_id: 42,
    title: "Sunrise Residency",
    transaction_type: "RENT",
    property_type: "APARTMENT",
    price_paise: 3000000,
    locality: "Alwarpet",
    city: "Chennai",
    photos: [],
  });
  check("PT7 toEditForm hydrates Sunrise Residency into propertyName", editForm.propertyName === "Sunrise Residency");

  const screenSrc = readFileSync(join(SRC, "features", "owner", "screens", "OwnerAddPropertyScreen.js"), "utf8");
  check(
    "PT8 Step 7 Review displays propertyTitle inside styles.buyerTitle",
    /<Text style=\{styles\.buyerTitle\}>\s*\{propertyTitle\}\s*<\/Text>/.test(screenSrc),
  );
}

if (failures) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nall Google Places, Ayatiworks PIN, and property title tests passed");
