// Regression tests: RERA registration, Pan-India location cascade, photo
// readiness (upload keys + completion) for Add / Edit Property.
// Run with: node scripts/rera-and-location.test.mjs  (plain node, no deps)
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stageRoleDeps, applyRoleImports, stageApiClient } from "./lib/stageRoleDeps.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log(`ok - ${name}`);
  else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? ` (${JSON.stringify(extra)})` : ""}`);
  }
}

const rera = await import(pathToFileURL(join(SRC, "shared", "utils", "reraCore.js")).href);
const cascade = await import(pathToFileURL(join(SRC, "features", "owner", "utils", "locationCascade.js")).href);

// --- RERA ------------------------------------------------------------------------
check("R1 Yes -> No clears the number", rera.applyReraChoice("No", "P51700000001").reraNumber === "");
check("R2 No -> Yes keeps an empty number to fill", rera.applyReraChoice("Yes", "").hasRera === "Yes");
check("R3 deselect clears", JSON.stringify(rera.applyReraChoice("", "X1")) === JSON.stringify({ hasRera: "", reraNumber: "" }));
check("R4 Yes + empty -> required error", rera.reraError("Yes", "  ") === rera.RERA_REQUIRED_ERROR);
for (const bad of ["ABC", "NODIGITS", "TN//29/0001", "/TN/29/1", "TN/29/<x>1", "P" + "1".repeat(60)]) {
  check(`R5 invalid rejected: ${bad.slice(0, 20)}`, rera.reraError("Yes", bad) === rera.RERA_INVALID_ERROR);
}
for (const good of ["TN/29/Building/0007/2017", "p51700000001", "PRM/KA/RERA/1251/309/PR/171014/000287", "RC/REP/HARERA/GGM/123/2019", "UPRERAPRJ12345"]) {
  check(`R6 valid accepted: ${good.slice(0, 20)}`, rera.reraError("Yes", good) === null);
}
check("R7 No / unanswered never error", rera.reraError("No", "junk") === null && rera.reraError("", "") === null);
check("R8 payload Yes normalises", JSON.stringify(rera.reraPayload("Yes", " tn/29/building/1/2020 ")) ===
  JSON.stringify({ has_rera: true, rera_number: "TN/29/BUILDING/1/2020" }));
check("R9 payload No sends explicit false + null", JSON.stringify(rera.reraPayload("No", "X")) ===
  JSON.stringify({ has_rera: false, rera_number: null }));
check("R10 saved Yes loads for edit", rera.reraFromListing({ has_rera: true, rera_number: "P1234567" }).reraNumber === "P1234567");
check("R11 saved No loads for edit", rera.reraFromListing({ has_rera: false }).hasRera === "No");
check("R12 historical (null) loads as unanswered", rera.reraFromListing({ has_rera: null }).hasRera === "");
check("R13 display never says verified",
  rera.reraDisplay({ has_rera: true, rera_number: "P1" }) === "P1" &&
  rera.reraDisplay({ has_rera: false }) === "Not registered" && rera.reraDisplay({}) === null);

// --- Location cascade -------------------------------------------------------------
const STATES = [
  { id: 1, name: "Karnataka", code: "KA" }, { id: 2, name: "Tamil Nadu", code: "TN" },
  { id: 3, name: "Andhra Pradesh", code: "AP" }, { id: 4, name: "Uttar Pradesh", code: "UP" },
];
check("L1 'Tamil' suggests Tamil Nadu", cascade.filterStates(STATES, "Tamil").map((s) => s.name).join() === "Tamil Nadu");
check("L2 case-insensitive partial", cascade.filterStates(STATES, "pRADesh").length === 2);
check("L3 exact code matches", cascade.filterStates(STATES, "ka")[0].name === "Karnataka");
check("L4 matchState by name or code", cascade.matchState(STATES, "tamil nadu").id === 2 && cascade.matchState(STATES, "TN").id === 2);
check("L5 partial text is not a state", cascade.matchState(STATES, "Tamil") === null);

const full = {
  ...cascade.EMPTY_LOCATION, state: "Tamil Nadu", stateCode: "TN", stateId: 2,
  district: "Coimbatore", districtId: 10, city: "Coimbatore",
  locality: "RS Puram", localityId: 100, pincode: "641002",
};
const s1 = cascade.selectState(full, STATES[0]);
check("L6 state change clears district, locality, PIN and ids",
  s1.state === "Karnataka" && s1.stateId === 1 && s1.district === "" && s1.districtId === null &&
  s1.locality === "" && s1.localityId === null && s1.pincode === "" && s1.city === "");
const s1b = cascade.selectState(full, STATES[1]);
check("L7 re-picking the same state keeps dependants", s1b.district === "Coimbatore" && s1b.pincode === "641002");
const s1c = cascade.selectState(full, "Tamil");
check("L8 editing the state text clears dependants", s1c.district === "" && s1c.stateId === null);

const d1 = cascade.selectDistrict(full, { id: 11, name: "Chennai", city: "Chennai" });
check("L9 district change clears locality + PIN, derives city",
  d1.districtId === 11 && d1.city === "Chennai" && d1.locality === "" && d1.pincode === "" && d1.state === "Tamil Nadu");
const d2 = cascade.selectDistrict(full, "Tiruppur");
check("L10 typed new district: no id, city = district", d2.districtId === null && d2.city === "Tiruppur" && d2.pincode === "");
const d3 = cascade.selectDistrict(full, { id: 12, name: "Bengaluru Urban", city: "Bengaluru" });
check("L11 picked district keeps its stored city", d3.city === "Bengaluru");

const l1 = cascade.selectLocality(full, { id: 101, name: "Gandhipuram", pincodes: ["641012"] });
check("L12 single-PIN locality fills its PIN", l1.pincode === "641012" && l1.localityId === 101);
const l2 = cascade.selectLocality(full, { id: 102, name: "Peelamedu", pincodes: ["641004", "641014"] });
check("L13 PIN not of the new locality is cleared", l2.pincode === "");
const l3 = cascade.selectLocality({ ...full, pincode: "641004" }, { id: 102, name: "Peelamedu", pincodes: ["641004", "641014"] });
check("L14 PIN still valid for the locality is kept", l3.pincode === "641004");
const l4 = cascade.selectLocality(full, "Saibaba Colony");
check("L15 leaving a known locality for typed text clears the PIN", l4.pincode === "" && l4.localityId === null);

const p1 = cascade.selectPincode(full, { pincode: "641001", locality: "Town Hall", locality_id: 103 });
check("L16 picking a PIN fills its locality", p1.pincode === "641001" && p1.locality === "Town Hall" && p1.localityId === 103);
check("L17 typed PIN keeps digits only (max 6)", cascade.selectPincode(full, "64a1-0029").pincode === "641002");
check("L18 suggestions hide once text equals a suggestion",
  cascade.visibleSuggestions([{ name: "Chennai" }], "chennai").length === 0 &&
  cascade.visibleSuggestions([{ name: "Chennai" }], "Chen").length === 1);

// --- owner.js: payload, upload key, completion error, edit hydration --------------
const tmp = mkdtempSync(join(tmpdir(), "rera-loc-test-"));
stageRoleDeps(tmp);
copyFileSync(join(SRC, "features", "owner", "api", "owner.js"), join(tmp, "owner.js"));
stageApiClient(tmp);
copyFileSync(join(SRC, "shared", "api", "mappers.js"), join(tmp, "mappers.js"));
writeFileSync(
  join(tmp, "owner.js"),
  readFileSync(join(tmp, "owner.js"), "utf8")
    .replace(/from "[^"]*client(\.js)?"/g, 'from "./client.js"')
    .replace(/from "[^"]*mappers(\.js)?"/g, 'from "./mappers.js"')
);
applyRoleImports(tmp, ["owner.js"]);
const owner = await import(pathToFileURL(join(tmp, "owner.js")).href);

const base = {
  lookingTo: "Resale", category: "Residential", propertyType: "Apartment", bhk: "2 BHK",
  price: "5000000", state: "Tamil Nadu", stateCode: "TN", district: "Coimbatore", city: "",
  locality: "RS Puram", pincode: "641002", carpetArea: "1000", totalFloors: "5", floorOn: "2",
  propertyLocation: { latitude: 11.0, longitude: 76.95 }, title: "Flat",
};
let payload;
try {
  payload = owner.buildPayload({ ...base, hasRera: "Yes", reraNumber: "tn/29/building/7/2017", photosExpected: 3 });
} catch (e) {
  payload = { error: e.message };
}
check("O1 payload carries RERA Yes", payload.has_rera === true && payload.rera_number === "TN/29/BUILDING/7/2017", payload);
check("O2 payload carries photos_expected", payload.photos_expected === 3, payload.photos_expected);
check("O3 city derived from district when City is not asked", payload.city === "Coimbatore", payload.city);
const pNo = owner.buildPayload({ ...base, hasRera: "No", reraNumber: "leftover" });
check("O4 No sends false + null (leftover number dropped)", pNo.has_rera === false && pNo.rera_number === null);
const pNone = owner.buildPayload({ ...base });
check("O5 no photos declared -> no photos_expected key", !("photos_expected" in pNone));

check("O6 photosExpectedFor counts remote + local picks",
  owner.photosExpectedFor([
    { url: "https://x/a.jpg" }, { url: "file:///a.jpg" }, { url: "content://b" }, { url: "" },
  ]) === 3 && owner.photosExpectedFor([]) === null);
check("O7 upload key is stable and backend-safe",
  owner.uploadKeyFor("photo-1700000000-ab c") === "photo-1700000000-ab-c" && owner.uploadKeyFor(null) === null &&
  owner.uploadKeyFor("x".repeat(80)).length === 64);
check("O8 PHOTOS_INCOMPLETE recognised",
  owner.isPhotosIncompleteError({ status: 409, data: { code: "PHOTOS_INCOMPLETE" } }) &&
  !owner.isPhotosIncompleteError({ status: 409, data: { code: "OTHER" } }) &&
  !owner.isPhotosIncompleteError({ status: 500 }));
const form = owner.toEditForm({
  listing_id: 9, transaction_type: "RESALE", property_type: "APARTMENT", has_rera: true,
  rera_number: "P51700000001", photos: [], rent_terms: null,
});
check("O9 edit form loads saved RERA", form.hasRera === "Yes" && form.reraNumber === "P51700000001");
check("O10 owner card maps photo_upload_pending",
  owner.toOwnerProperty({ listing_id: 1, title: "t", transaction_type: "RENT", property_type: "APARTMENT",
    price_paise: 100, photo_upload_pending: true, photos: [], gallery: [] }).photoUploadPending === true);

// --- upload sends the key; completion endpoint is called -------------------------
{
  const client = await import(pathToFileURL(join(tmp, "client.js")).href);
  client.setAuthToken && client.setAuthToken("t");
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), init });
    if (String(url).endsWith("/photos/complete")) {
      return new Response(JSON.stringify({ detail: { code: "PHOTOS_INCOMPLETE", stored: 1, expected: 2 } }),
        { status: 409, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ id: 5, url: "https://cdn/x.jpg", order_index: 0, is_cover: true, replayed: true }),
      { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const saved = await owner.uploadListingPhoto(7, {
      uri: "file:///tmp/a.jpg", name: "a.jpg", type: "image/jpeg", size: 7,
      category: "Kitchen", clientUploadId: "photo-1",
    });
    const body = seen.find((r) => r.url.endsWith("/owner/listings/7/photos"))?.init?.body;
    check("U1 upload sends client_upload_id", body && typeof body.get === "function" && body.get("client_upload_id") === "photo-1");
    check("U2 replayed upload resolves like a normal upload", saved && saved.id === 5);
  } catch (e) {
    check("U1 upload sends client_upload_id", false, e.message);
  }
  try {
    await owner.completeListingPhotos(7);
    check("U3 incomplete completion rejects", false);
  } catch (e) {
    check("U3 incomplete completion rejects with PHOTOS_INCOMPLETE", owner.isPhotosIncompleteError(e), { s: e.status, d: e.data });
    check("U4 completion hits the right endpoint", seen.some((r) => r.url.endsWith("/owner/listings/7/photos/complete") && r.init.method === "POST"));
  }
}

// --- static wiring in the Add Property screen --------------------------------------
const screen = readFileSync(join(SRC, "features", "owner", "screens", "OwnerAddPropertyScreen.js"), "utf8");
check("W1 repeated submission guarded", /if \(isSubmitting \|\| submittingRef\.current\) return;/.test(screen));
check("W2 City input removed from the form", !/label="City"/.test(screen));
check("W3 location uses the autocomplete component", screen.includes("<LocationAutocompleteFields"));
check("W4 RERA section on Property Details step", screen.includes("<ReraSection") && screen.includes("reraError(hasRera, reraNumber)"));
check("W5 every upload carries a stable key", (screen.match(/clientUploadId: photo\.id/g) || []).length === 2);
check("W6 create path confirms photos before success",
  /newProperty\.photosExpected && !\(await confirmPhotosOrStay\(serverId\)\)/.test(screen));
check("W7 retry path re-declares the final photo count and confirms",
  /photos_expected: finalEndState\.length/.test(screen) && (screen.match(/confirmPhotosOrStay\(pendingListingId\)/g) || []).length === 2);
check("W8 retry never creates a second listing (create only outside pending path)",
  screen.indexOf("if (pendingListingId) {") < screen.indexOf("const created = await createOwnerListing(newProperty);"));
const fi = readFileSync(join(SRC, "features", "owner", "components", "FormInput.js"), "utf8");
check("W9 FormInput forwards onFocus (state suggestions while typing)", /if \(onFocus\) onFocus\(e\)/.test(fi));

if (failures) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nall RERA / location / photo-readiness checks passed");
