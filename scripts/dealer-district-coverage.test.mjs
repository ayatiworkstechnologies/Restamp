// District-based Dealer coverage on mobile: grouping, filters, purchased and
// expired PINs, district removal / new PINs (backend-driven), no Chennai-zone
// catalogue, and parity with the website helpers.
// Run with: node scripts/dealer-district-coverage.test.mjs
process.env.EXPO_PUBLIC_API_BASE_URL ??= "https://api.example.invalid";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const src = (p) => readFileSync(join(SRC, p), "utf8");

const tmp = mkdtempSync(join(tmpdir(), "dealer-district-coverage-"));
cpSync(SRC, join(tmp, "src"), { recursive: true });
writeFileSync(join(tmp, "package.json"), '{"type":"module"}');
const load = (rel) => import(pathToFileURL(join(tmp, "src", rel)).href);

const core = await load("features/dealer/utils/dealerCoverageCore.js");
const ownerPlans = await load("shared/api/ownerPlans.js");
const client = await load("shared/api/client.js");
client.__setGetRetryDelayMs?.(0);

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log(`ok - ${name}`);
  else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

const pin = (id, pincode, primary, state, district, extra = {}) => ({
  id, pincode, primary_name: primary, state, district, localities: [primary], locality_count: 1,
  display_name: `${primary} - ${pincode}`, ...extra,
});

let catalogue = [
  pin(1, "600040", "Anna Nagar", "Tamil Nadu", "Chennai"),
  pin(2, "600028", "RA Puram", "Tamil Nadu", "Chennai", { subscription_status: "ACTIVE", is_active_subscription: true, selectable: false, expires_at: "2027-01-01T00:00:00" }),
  pin(3, "600042", "Velachery", "Tamil Nadu", "Chennai", { subscription_status: "EXPIRED", selectable: true, expires_at: "2026-11-01T00:00:00" }),
  pin(4, "641002", "RS Puram", "Tamil Nadu", "Coimbatore"),
  pin(5, "560001", "MG Road", "Karnataka", "Bengaluru Urban", { localities: ["MG Road", "Brigade Road"], locality_count: 2 }),
];
const requested = [];
globalThis.fetch = async (url) => {
  requested.push(String(url));
  if (String(url).includes("/locations/agent-groups")) {
    return { ok: true, status: 200, headers: { get: () => "application/json" },
      json: async () => ({ items: catalogue }), text: async () => JSON.stringify({ items: catalogue }) };
  }
  return { ok: false, status: 404, headers: { get: () => "application/json" },
    json: async () => ({ detail: "Not found" }), text: async () => "{}" };
};
client.setAuthToken("jwt-dealer-coverage-test");

// 1. Backend-driven catalogue with state/district on every PIN
let pins = await ownerPlans.fetchDealerPincodes();
check("1. PINs load from /locations/agent-groups only",
  pins.length === 5 && requested.every((u) => !u.includes("locality-catalog")), requested);
check("2. Each PIN carries its backend state and district (no zone)",
  pins.every((p) => p.state && p.district && !("zone" in p)));

// 3. Grouping state -> district -> PIN
const tree = core.groupPins(pins);
check("3. Grouped by state then district, alphabetical",
  JSON.stringify(tree.map((s) => [s.state, s.districts.map((d) => d.district)])) ===
    JSON.stringify([["Karnataka", ["Bengaluru Urban"]], ["Tamil Nadu", ["Chennai", "Coimbatore"]]]));
check("4. PINs ascending within a district",
  tree[1].districts[0].pins.map((p) => p.pincode).join(",") === "600028,600040,600042");

// 5-8. Filters and search
check("5. State options from catalogue", core.stateOptions(pins).join("|") === "Karnataka|Tamil Nadu");
check("6. District options limited to chosen state",
  core.districtOptions(pins, "Tamil Nadu").join("|") === "Chennai|Coimbatore" &&
  core.districtOptions(pins, "All").length === 3);
check("7. State + district filter",
  core.filterPins(pins, { state: "Tamil Nadu", district: "Coimbatore" }).map((p) => p.pincode).join() === "641002");
check("8. Search by PIN and by locality",
  core.filterPins(pins, { query: "5600" }).map((p) => p.pincode).join() === "560001" &&
  core.filterPins(pins, { query: "brigade" }).map((p) => p.pincode).join() === "560001" &&
  core.filterPins(pins, { query: "velach" }).map((p) => p.pincode).join() === "600042");
check("9. hasLocationFilter", core.hasLocationFilter({ state: "Karnataka" }) && !core.hasLocationFilter({ state: "All", district: null }));

// 10-11. Purchased / expired PIN status preserved from backend
const ra = pins.find((p) => p.pincode === "600028");
const vel = pins.find((p) => p.pincode === "600042");
check("10. Active purchased PIN is not selectable", ra.selectable === false && ra.is_active_subscription === true);
check("11. Expired PIN is selectable for repurchase", vel.selectable === true && vel.subscription_status === "EXPIRED");

// 12. District removal: backend stops returning it -> it disappears
catalogue = catalogue.filter((p) => p.district !== "Coimbatore");
pins = await ownerPlans.fetchDealerPincodes();
check("12. Removed district disappears on reload", !pins.some((p) => p.district === "Coimbatore"));

// 13. New verified PIN in a live district appears with no client change
catalogue = [...catalogue, pin(6, "600099", "New Colony", "Tamil Nadu", "Chennai")];
pins = await ownerPlans.fetchDealerPincodes();
check("13. Newly published PIN appears automatically", pins.some((p) => p.pincode === "600099"));

// 14-16. No Chennai-zone catalogue or state/district chips in active Dealer PIN picker
const picker = src("features/dealer/components/DealerPincodePlanPicker.js");
const areaSel = src("features/dealerArea/screens/DealerAreaLocationSelectScreen.js");
const locApi = src("shared/api/dealerLocations.js");
check("14. Dealer PIN picker displays all PINs directly without zone/state/district filter chips",
  !picker.includes("row.zone") &&
  !picker.includes("groupPins(") &&
  !picker.includes("dealer-state-chip-") &&
  !picker.includes("dealer-district-chip-") &&
  !picker.includes("All states") &&
  picker.includes("topLimit: 0") &&
  picker.includes("`PIN ${row.pincode}`") &&
  picker.includes("row.localities") &&
  picker.includes("groupIds:"));
check("15. Legacy area selector has no Chennai zone chips",
  !areaSel.includes("AGENT_ZONES") && !/North Chennai|South Chennai|Central Chennai/.test(areaSel));
check("16. No local/legacy location catalogue fallback",
  !locApi.includes("locality-catalog") && !locApi.includes("North Chennai"));

// 17. Website parity: state/district filter chips also removed from DealerPinSelector
const webPicker = join(ROOT, "..", "..", "restamp-website-clean", "src", "components", "dealer", "DealerPinSelector.tsx");
let web = "";
try { web = readFileSync(webPicker, "utf8"); } catch { web = ""; }
check("17. Website DealerPinSelector removes state/district filters and shows PIN primary",
  !web || (!web.includes("All states") && !web.includes("All districts") && web.includes("PIN {g.pincode}")));

// 18-27. PIN-group purchases: /locations/agent-groups, /broker/purchased-locations, group_ids only.
const payments = await load("shared/api/payments.js");
const pinItems = [
  { id: 41, pincode: "600040", primary_name: "Anna Nagar", localities: ["Anna Nagar", "Shenoy Nagar"], locality_count: 2,
    display_name: "Anna Nagar, Shenoy Nagar - 600040", state: "Tamil Nadu", district: "Chennai" },
  { id: 42, pincode: "600042", primary_name: "Velachery", localities: ["Velachery"], locality_count: 1,
    display_name: "Velachery - 600042", state: "Tamil Nadu", district: "Chennai",
    subscription_status: "ACTIVE", is_active_subscription: true, selectable: false, expires_at: "2027-01-01T00:00:00Z" },
  { id: 44, pincode: "600020", primary_name: "Adyar", localities: ["Adyar"], locality_count: 1,
    display_name: "Adyar - 600020", state: "Tamil Nadu", district: "Chennai",
    subscription_status: "EXPIRED", selectable: true },
];
const seen = [];
globalThis.fetch = async (url) => {
  seen.push(String(url));
  const body = String(url).includes("/locations/agent-groups")
    ? { items: pinItems, total: pinItems.length }
    : String(url).includes("/broker/purchased-locations")
      ? { active_count: 1, expired_count: 1,
          active: [{ subscription_record_id: 9, group_id: 42, pincode: "600042", display_name: "Velachery - 600042",
                     purchased_at: "2026-12-01T00:00:00Z", expires_at: "2027-01-01T00:00:00Z", remaining_days: 30,
                     status: "ACTIVE", selectable: false }],
          expired: [{ subscription_record_id: 8, group_id: 44, pincode: "600020", display_name: "Adyar - 600020",
                      purchased_at: "2026-09-01T00:00:00Z", expires_at: "2026-10-31T00:00:00Z", remaining_days: 0,
                      status: "EXPIRED", selectable: true }] }
      : { detail: "Not found" };
  return { ok: !body.detail, status: body.detail ? 404 : 200, headers: { get: () => "application/json" },
    json: async () => body, text: async () => JSON.stringify(body) };
};
const rows = await ownerPlans.fetchDealerPincodes();
check("18. PIN catalogue loads from /locations/agent-groups with include_status=true",
  rows.length === 3 && seen.some((u) => u.includes("/locations/agent-groups") && u.includes("include_status=true")));
check("19. Localities are grouped under their PIN code on each row",
  rows[0].pincode === "600040" && rows[0].localities.length === 2 && rows[0].locality_count === 2);
const dp = await load("features/dealer/data/dealerPlans.js");
check("20. Active PIN groups are not selectable; expired is (renewal)",
  dp.isDealerPinGroupSelectable(rows[0]) && !dp.isDealerPinGroupSelectable(rows[1]) && dp.isDealerPinGroupSelectable(rows[2]));
check("21. Each PIN group is a single purchase unit with unique group ID",
  new Set(rows.map((r) => r.pincode)).size === 3 && new Set(rows.map((r) => r.id)).size === 3);
const ck = payments.buildDealerPinCheckoutPayload({ groupIds: [41, "44", 41, -1], durationDays: 60 });
check("22. Checkout payload sends unique group_ids only (no area_ids, no price)",
  ck.kind === "agent" && ck.code === "RESTAMP_AGENT_PIN_60" && ck.duration_days === 60 &&
  JSON.stringify(ck.group_ids) === JSON.stringify([41, 44]) && !("area_ids" in ck));
const by = payments.buildDealerPinBypassPayload({ groupIds: [41], durationDays: 30, idempotencyKey: "k" });
check("23. Bypass payload sends group_ids", JSON.stringify(by) === JSON.stringify({ group_ids: [41], duration_days: 30, idempotency_key: "k" }));
const summary30 = dp.getDealerPaymentSummary({ selectedCount: 3, pricePerPinPaise: 20000, validity: "30 Days", pricingLoading: false, pricingError: null });
const summary60 = dp.getDealerPaymentSummary({ selectedCount: 10, pricePerPinPaise: 30000, validity: "60 Days", pricingLoading: false, pricingError: null });
check("24. Total = PIN groups x backend unit price (3 x Rs 200, 10 x Rs 300)",
  summary30.totalPaise === 60000 && summary60.totalPaise === 300000);
const purchased = await ownerPlans.fetchDealerPurchasedLocations();
check("25. Purchased PIN groups load from /broker/purchased-locations with active and expired sections",
  purchased.active_count === 1 && purchased.active[0].pincode === "600042" &&
  purchased.expired_count === 1 && purchased.expired[0].pincode === "600020");
const menuSrc = src("features/buyer/screens/MenuScreen.js");
const paySrc = src("features/owner/screens/OwnerPaymentScreen.js");
check("26. Plans -> confirm -> payment carry groupIds (never areaIds) for Dealers",
  menuSrc.includes("groupIds: plan.groupIds") && picker.includes("groupIds: selectedGroups.map((g) => g.id)") &&
  paySrc.includes("const groupIds = Array.isArray(plan?.groupIds)") && !/areaIds/.test(paySrc));
const nav = src("shared/navigation/AppNavigator.js");
check("27. Retired Agent selector routes redirect cleanly to canonical Dealer PIN plans",
  nav.includes('features/dealer/screens/DealerAreaPlansRedirectScreen.js') &&
  !nav.includes("dealerArea/screens/DealerAreaLocationSelectScreen.js") &&
  src("features/dealer/screens/DealerAreaPlansRedirectScreen.js").includes('navigation.replace("RolePlans", { lockedTab: "dealer" })'));

console.log(failures === 0 ? "\nall dealer district coverage tests passed" : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
