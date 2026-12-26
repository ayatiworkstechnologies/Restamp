import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stageRoleDeps, applyRoleImports, stageApiClient } from "./lib/stageRoleDeps.mjs";
import { PROPERTY_TYPES } from "../src/features/buyer/data/properties.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const tmp = mkdtempSync(path.join(tmpdir(), "phase-b-test-"));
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
const { buildListingParams, toUiProperty, titleCaseType } = await import(pathToFileURL(path.join(tmp, "mappers.js")).href);

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

const ownerScreenSrc = readFileSync(path.join(root, "src/features/owner/screens/OwnerAddPropertyScreen.js"), "utf8");
const searchScreenSrc = readFileSync(path.join(root, "src/features/buyer/screens/SearchScreen.js"), "utf8");
const searchModalSrc = readFileSync(path.join(root, "src/features/buyer/components/SearchPropertyModal.js"), "utf8");

check("B1 buyer properties list uses single Home / Villa", PROPERTY_TYPES.some((p) => p.name === "Home / Villa")
  && !PROPERTY_TYPES.some((p) => p.name === "Villa" || p.name === "Home"));
check("B2 owner residential list has Home / Villa, Builder Floor, Studio Apartment, Land",
  ownerScreenSrc.includes('"Home / Villa"')
  && ownerScreenSrc.includes('"Builder Floor"')
  && ownerScreenSrc.includes('"Studio Apartment"')
  && ownerScreenSrc.includes('"Land"')
  && !ownerScreenSrc.includes('const RESIDENTIAL_TYPES = [\n  "Apartment",\n  "Home",\n  "Villa"'));
check("B3 search screen and modal expose Home / Villa",
  searchScreenSrc.includes('"Home / Villa"') && searchModalSrc.includes('"Home / Villa"'));

check("B4 buildListingParams maps Home / Villa -> HOME_VILLA",
  buildListingParams({ selectedType: "Home / Villa" }, 1, 20).property_type === "HOME_VILLA");
check("B5 titleCaseType preserves Apartment subtypes and House/Villa codes cleanly",
  titleCaseType("HOUSE") === "House"
  && titleCaseType("VILLA") === "Villa"
  && titleCaseType("APARTMENT", "Builder Floor") === "Builder Floor"
  && titleCaseType("APARTMENT", "Studio Apartment") === "Studio Apartment");

const bfCard = toUiProperty({
  listing_id: 1, title: "Sunrise Heights", price_paise: 500000000, price_period: "TOTAL",
  price_display: "₹50 L", transaction_type: "BUY", property_type: "APARTMENT",
  property_subtype: "Builder Floor", locality: "Adyar", city: "Chennai",
  pincode: "600020", location_label: "Adyar, Chennai",
});
check("B6 toUiProperty preserves Builder Floor type", bfCard.type === "Builder Floor" && bfCard.propertySubtype === "Builder Floor");

const baseProps = {
  lookingTo: "Resale", category: "Residential", pincode: "600040",
  locality: "Anna Nagar", city: "Chennai", price: "8500000",
  propertyLocation: { latitude: 13.085, longitude: 80.210 },
};

const hvPayload = buildPayload({ ...baseProps, propertyType: "Home / Villa", title: "My Corner Bungalow" });
const bfPayload = buildPayload({ ...baseProps, propertyType: "Builder Floor", title: "Custom Floor" });
const saPayload = buildPayload({ ...baseProps, propertyType: "Studio Apartment", title: "Compact Pad" });
const landPayload = buildPayload({ ...baseProps, propertyType: "Land", title: "Farm Plot" });

check("B7 buildPayload maps Home / Villa, Builder Floor, Studio Apartment, Land cleanly",
  hvPayload.property_type === "VILLA"
  && bfPayload.property_type === "APARTMENT" && bfPayload.property_subtype === "Builder Floor"
  && saPayload.property_type === "APARTMENT" && saPayload.property_subtype === "Studio Apartment"
  && landPayload.property_type === "AGRICULTURAL_LAND");

check("B8 toEditForm restores HOUSE & VILLA as Home / Villa and preserves Builder Floor / Studio Apartment",
  toEditForm({ listing_id: 1, transaction_type: "BUY", property_type: "HOUSE", price_paise: 100000, title: "Old House" }).propertyType === "Home / Villa"
  && toEditForm({ listing_id: 2, transaction_type: "BUY", property_type: "VILLA", price_paise: 100000, title: "Old Villa" }).propertyType === "Home / Villa"
  && toEditForm({ listing_id: 3, transaction_type: "BUY", property_type: "APARTMENT", property_subtype: "Builder Floor", price_paise: 100000, title: "Custom" }).propertyType === "Builder Floor"
  && toEditForm({ listing_id: 4, transaction_type: "BUY", property_type: "APARTMENT", property_subtype: "Studio Apartment", price_paise: 100000, title: "Custom" }).propertyType === "Studio Apartment");

if (failures > 0) process.exit(1);
