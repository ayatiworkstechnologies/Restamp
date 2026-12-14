// Regression tests for PIN-code-subscription-driven Dealer Area Properties.
// Run with: node scripts/dealer-pin-area-properties.test.mjs
process.env.EXPO_PUBLIC_API_BASE_URL ??= "https://api.example.invalid";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const src = (p) => readFileSync(join(SRC, p), "utf8");
const tmp = mkdtempSync(join(tmpdir(), "dealer-pin-area-test-"));
cpSync(SRC, join(tmp, "src"), { recursive: true });
writeFileSync(join(tmp, "package.json"), '{"type":"module"}');
const load = (rel) => import(pathToFileURL(join(tmp, "src", rel)).href);

const core = await load("features/dealerArea/utils/dealerAreaCore.js");
const profilePlans = await load("features/owner/utils/profilePlans.js");
const mappers = await load("shared/api/mappers.js");

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

const BADGE = { BUY: "sale", RESALE: "resale", RENT: "rent", LEASE: "lease" };
const makeProp = (id, title, locality, pincode, deal = "BUY", rupees = 6500000) => {
  const ui = mappers.toUiProperty({
    listing_id: id,
    title,
    price_paise: rupees * 100,
    price_period: deal === "RENT" ? "MONTHLY" : "TOTAL",
    price_display: deal === "RENT" ? "₹25,000/mo" : "₹65.00 L",
    transaction_type: deal,
    property_type: "APARTMENT",
    area_value: 1100,
    area_unit: "sqft",
    bedrooms: 2,
    locality,
    city: "Chennai",
    pincode,
    location_label: `${locality}, Chennai ${pincode}`,
    cover_image_url: null,
  });
  ui.badgeType = BADGE[ui.transactionType] || "sale";
  return ui;
};

// 1. PIN normalization
check(
  "1. normalizePincode normalizes whitespace, hyphens, and numbers to 6 digits",
  core.normalizePincode("600018") === "600018" &&
    core.normalizePincode(" 600 088 ") === "600088" &&
    core.normalizePincode("600-082") === "600082" &&
    core.normalizePincode(600016) === "600016" &&
    core.normalizePincode("Teynampet, Alwarpet - 600018") === "600018" &&
    core.normalizePincode("60001") === "" &&
    core.normalizePincode("invalid") === ""
);

// 2. Multiple localities under ONE purchased PIN match via 6-digit PIN, not locality name alone
const pin600018Option = core.formatPurchasedPinOptionLabel({
  pincode: "600018",
  primary_name: "Teynampet",
  display_name: "Teynampet, Alwarpet, Gopalapuram - 600018",
  localities: ["Teynampet", "Alwarpet", "Gopalapuram"],
});
const props = [
  makeProp(1, "Teynampet Flat", "Teynampet", "600018"),
  makeProp(2, "Alwarpet Home", "Alwarpet", " 600 018 "),
  makeProp(3, "Gopalapuram Apt", "Gopalapuram", "600-018"),
  makeProp(4, "Same Locality Different Unpurchased PIN", "Teynampet", "600035"),
  makeProp(5, "Adambakkam Flat", "Adambakkam", "600088"),
  makeProp(6, "Adyar Unpurchased", "Adyar", "600020"),
];

check(
  "2. Multi-locality PIN 600018 shows all 3 localities under 600018 and rejects same-locality unpurchased 600035",
  JSON.stringify(
    core.filterAgentProperties(props, { localities: [pin600018Option] }).map((p) => p.id)
  ) === "[1,2,3]"
);

// 3. Active purchased PIN filtering (1 active PIN, multiple active PINs, 0 active PINs)
check(
  "3. filterPropertiesByActivePincodes scopes strictly to active purchased PINs",
  JSON.stringify(core.filterPropertiesByActivePincodes(props, ["600018"]).map((p) => p.id)) === "[1,2,3]" &&
    JSON.stringify(core.filterPropertiesByActivePincodes(props, ["600018", "600088"]).map((p) => p.id)) ===
      "[1,2,3,5]" &&
    core.filterPropertiesByActivePincodes(props, []).length === 0
);

// 4. Expiry filtering on /broker/purchased-locations payload
const nowMs = Date.parse("2026-11-28T12:00:00Z");
const purchased = profilePlans.filterActivePurchasedLocations(
  {
    active: [
      { pincode: "600018", status: "ACTIVE", expires_at: "2026-12-28T12:00:00Z", display_name: "Teynampet - 600018" },
      { pincode: "600088", status: "ACTIVE", expires_at: "2026-11-28T11:59:00Z", display_name: "Adambakkam - 600088" },
    ],
    expired: [
      { pincode: "600082", status: "EXPIRED", expires_at: "2026-11-01T12:00:00Z", display_name: "Agaram - 600082" },
    ],
  },
  nowMs
);
check(
  "4. Expired timestamp in active array is filtered out immediately",
  purchased.activeCount === 1 &&
    purchased.active[0].pincode === "600018" &&
    purchased.expiredCount === 2
);

// 5. Source wiring checks (UI preserved, DealerAreaContext uses purchased-locations & clears expired state)
const ctxSrc = src("features/dealerArea/context/DealerAreaContext.js");
const propsSrc = src("features/dealerArea/screens/DealerAreaPropertiesScreen.js");
const resultSrc = src("features/owner/screens/CCAvenueResultScreen.js");
const navSrc = src("features/dealer/navigation/DealerNavigator.js");

check(
  "5. DealerAreaContext fetches /broker/purchased-locations, filters active PINs, and clears stale state on expiry",
  ctxSrc.includes("fetchDealerPurchasedLocations") &&
    ctxSrc.includes("filterActivePurchasedLocations") &&
    ctxSrc.includes("filterPropertiesByActivePincodes") &&
    ctxSrc.includes("clearPlanState({ expired: true })") &&
    ctxSrc.includes("clearPlanState({ expired: false })")
);

check(
  "6. DealerAreaPropertiesScreen preserves existing UI while using PIN-based filter options",
  propsSrc.includes("<PropertySearchCard") &&
    propsSrc.includes("<PropertyDetailModal") &&
    propsSrc.includes("<ViewNumberSheet") &&
    propsSrc.includes("selectedLocationPincodes(selectedLocalityFilters)") &&
    propsSrc.includes('title="No properties available in your selected locations."')
);

check(
  "7. Payment completion & DealerNavigator role check trigger reloadPlanAndCoverage",
  resultSrc.includes("reloadPlanAndCoverage?.()") &&
    navSrc.includes("reloadPlanAndCoverage?.()")
);

console.log(failures ? `\n${failures} failure(s)` : "\nall dealer PIN area properties checks passed");
process.exit(failures ? 1 : 0);
