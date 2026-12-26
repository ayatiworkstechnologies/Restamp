import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stageRoleDeps, applyRoleImports, stageApiClient } from "./lib/stageRoleDeps.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const tmp = mkdtempSync(path.join(tmpdir(), "phase-d-test-"));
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
const { buildPayload, toEditForm } = await import(pathToFileURL(path.join(tmp, "owner.js")).href);

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

const src = readFileSync(path.join(root, "src/features/owner/screens/OwnerAddPropertyScreen.js"), "utf8");

// 1. No fake property defaults remain in OwnerAddPropertyScreen.js
const forbiddenDefaults = [
  'useState("2")',
  'useState("1200")',
  'useState("1380")',
  'useState("1550")',
  'useState("8")',
  'useState("3")',
  'useState("25000")',
  'useState("100000")',
  'useState("3000")',
  'useState("25 Sep 2026")',
  'useState(["Pooja Room"])',
  'useState("Semi-Furnished")',
  'useState("Freehold")',
  'useState("East")',
  'useState("Park")',
  'useState("Full")',
  'Market average for Anna Nagar',
  'carpetArea: "1200"',
  'monthlyRent: "25000"',
  'availableFrom: "25 Sep 2026"',
  'coveredParking: 1',
  'openParking: 1',
];

for (const pat of forbiddenDefaults) {
  check(`D1 no fabricated default: ${pat}`, !src.includes(pat));
}

// 2. buildPayload rejects missing/zero price (no silent rawPrice=1 fabrication)
let threwMissingPrice = false;
try {
  buildPayload({
    lookingTo: "Rent",
    category: "Residential",
    propertyType: "Apartment",
    pincode: "600040",
    locality: "Anna Nagar",
    city: "Chennai",
    price: "",
    propertyLocation: { latitude: 13.085, longitude: 80.210 },
  });
} catch {
  threwMissingPrice = true;
}
check("D2 buildPayload rejects missing/zero price without silent rawPrice=1", threwMissingPrice);

// 3. toEditForm leaves absent nullable fields blank instead of fabricating defaults
const blankDetail = toEditForm({
  listing_id: 88,
  title: "Sparse Listing",
  transaction_type: "BUY",
  property_type: "APARTMENT",
  price_paise: null,
  bedrooms: null,
  construction_status: null,
  rent_terms: null,
  photos: [],
});
check("D3 toEditForm maps absent nullable fields to empty strings",
  blankDetail.bhk === ""
  && blankDetail.availabilityStatus === ""
  && blankDetail.availableFrom === ""
  && blankDetail.monthlyRent === "");

if (failures > 0) process.exit(1);
