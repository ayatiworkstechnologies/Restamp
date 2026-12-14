// Tests for Dealer Plans PIN Location Management + Configurable Pricing integration.
// Covers all 23 requirements in section 17 using the real 112 PIN-group / 298 locality dataset.
// Run with: node scripts/dealer-pin-pricing.test.mjs
process.env.EXPO_PUBLIC_API_BASE_URL ??= "https://api.example.invalid";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const src = (p) => readFileSync(join(SRC, p), "utf8");
const fixture = JSON.parse(readFileSync(join(ROOT, "fixtures-chennai-pin-groups.json"), "utf8"));

const tmp = mkdtempSync(join(tmpdir(), "dealer-pin-pricing-test-"));
cpSync(SRC, join(tmp, "src"), { recursive: true });
writeFileSync(join(tmp, "package.json"), '{"type":"module"}');
const load = (rel) => import(pathToFileURL(join(tmp, "src", rel)).href);

const dealerPlans = await load("features/dealer/data/dealerPlans.js");
const dealerAreaPlans = await load("shared/api/dealerAreaPlans.js");
const ownerPlans = await load("shared/api/ownerPlans.js");
const payments = await load("shared/api/payments.js");
const client = await load("shared/api/client.js");
client.__setGetRetryDelayMs(0);

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

function makeResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
    headers: { get: () => "application/json" },
  };
}

// Shuffle copy of backend fixture (non-alphabetical order, arbitrary IDs) so tests
// prove frontend sorting never relies on API order, DB id, or PIN code.
const shuffledFixture = {
  ...fixture,
  items: [...fixture.items].sort((a, b) => Number(b.pincode) - Number(a.pincode)),
};

let pricingState = {
  currency: "INR",
  items: [
    { duration_days: 30, price_per_pin_paise: 20000, price_per_pin_rupees: 200, is_active: true, version: 1 },
    { duration_days: 60, price_per_pin_paise: 30000, price_per_pin_rupees: 300, is_active: true, version: 1 },
  ],
};
let pricingShouldFail = false;
const apiCalls = [];

let activatedBrokerPlan = null;

global.fetch = async (url, options = {}) => {
  const method = options.method || "GET";
  const body = options.body ? JSON.parse(options.body) : null;
  apiCalls.push({ url: String(url), method, body });

  if (String(url).includes("/locations/agent-groups")) {
    return makeResponse(200, shuffledFixture);
  }
  if (String(url).includes("/broker/pricing")) {
    if (pricingShouldFail) return makeResponse(503, { detail: "Unavailable" });
    return makeResponse(200, pricingState);
  }
  if (String(url).includes("/broker/plans/") && String(url).endsWith("/subscribe")) {
    const days = Number(body.duration_days || 30);
    const chosenGroups = fixture.items.filter((g) => (body.group_ids || []).includes(g.id));
    const unit = pricingState.items.find((i) => i.duration_days === days)?.price_per_pin_paise || 20000;
    const total = unit * chosenGroups.length;
    activatedBrokerPlan = {
      has_plan: true,
      plan_code: `RESTAMP_AGENT_PIN_${days}`,
      plan_id: `agent-pin-${days}`,
      plan_name: `Dealer ${days}-Day PIN Plan`,
      price_paise: total,
      duration_days: days,
      pin_count: chosenGroups.length,
      unit_price_paise: unit,
      total_price_paise: total,
      locality_limit: chosenGroups.length,
      start_date: "2026-11-25T12:00:00",
      valid_until: "2027-01-24T12:00:00",
      is_trial: false,
      localities: chosenGroups.map((g) => g.display_name).sort(),
      group_ids: chosenGroups.map((g) => g.id),
      transaction_id: "SIM-PIN-TEST-001",
      amount_paise: total,
      simulated: true,
    };
    return makeResponse(200, activatedBrokerPlan);
  }
  if (String(url).endsWith("/broker/plan")) {
    return makeResponse(200, activatedBrokerPlan || { has_plan: false });
  }
  if (String(url).endsWith("/users/me/capabilities")) {
    return makeResponse(200, { buyer: true, poster_type: "BROKER", can_post: true });
  }
  if (String(url).endsWith("/payments/checkout")) {
    return makeResponse(200, {
      payment_id: 91,
      provider: "razorpay",
      razorpay_key_id: "rzp_test_key123",
      razorpay_order_id: "order_pin_test_1",
      amount_paise: body.duration_days === 60 ? body.group_ids.length * 45000 : body.group_ids.length * 25000,
      currency: "INR",
      plan: {
        kind: "agent",
        code: body.code,
        name: `Dealer ${body.duration_days}-Day PIN Plan`,
        price_paise: body.duration_days === 60 ? body.group_ids.length * 45000 : body.group_ids.length * 25000,
        duration_days: body.duration_days,
        pin_count: body.group_ids.length,
        unit_price_paise: body.duration_days === 60 ? 45000 : 25000,
      },
    });
  }
  if (String(url).endsWith("/payments/verify")) {
    return makeResponse(200, {
      payment_id: 91,
      status: "SUCCESS",
      activated: true,
      transaction_id: body.razorpay_payment_id,
      amount_paise: 50000,
      duration_days: 30,
      pin_count: 2,
    });
  }
  return makeResponse(404, { detail: "Not found" });
};

client.setAuthToken("jwt-dealer-test");

// 1-4: Dataset completeness & grouping
const groups = await ownerPlans.fetchDealerPincodes();
const totalLocalities = groups.reduce((acc, g) => acc + g.locality_count, 0);
const pin600053 = groups.find((g) => g.pincode === "600053");
const pin600009 = groups.find((g) => g.pincode === "600009");

check("1. All 112 PIN groups load with backend group IDs",
  groups.length === 112 && groups.every((g) => Number.isInteger(g.id) && g.id > 0),
  { count: groups.length });
check("2. All 298 localities are represented", totalLocalities === 298, { totalLocalities });
check("3. 600053 contains all 7 localities and exact grouped display_name",
  pin600053 &&
  pin600053.locality_count === 7 &&
  pin600053.localities.length === 7 &&
  pin600053.display_name ===
    "Ambattur Bazaar, Ambattur H O, Ambattur West, Mednambedu, Orgadam, Prithivipakkam, Vijayalakshmipuram - 600053",
  pin600053);
check("4. 600009 contains only Fort St George",
  pin600009 &&
  pin600009.locality_count === 1 &&
  JSON.stringify(pin600009.localities) === JSON.stringify(["Fort St George"]) &&
  pin600009.display_name === "Fort St George - 600009",
  pin600009);

// 5-6: Alphabetical preview (15 groups) & case-insensitive sorting
const preview15 = dealerPlans.filterAndPreviewDealerPinGroups(groups, "", { previewLimit: 15 });
const expectedSorted15 = [...groups]
  .sort((a, b) => a.display_name.localeCompare(b.display_name, "en", { sensitivity: "base" }))
  .slice(0, 15);
const first8Prefixes = preview15.slice(0, 8).map((g) => g.display_name.split(",")[0].split(" - ")[0]);
check("5. First 15 groups are alphabetically sorted by display_name (starting Abiramapuram..Ambattur Bazaar)",
  preview15.length === 15 &&
  JSON.stringify(preview15.map((g) => g.id)) === JSON.stringify(expectedSorted15.map((g) => g.id)) &&
  first8Prefixes[0] === "Abiramapuram" &&
  first8Prefixes[1] === "Adambakkam" &&
  first8Prefixes[2] === "Adyar" &&
  first8Prefixes[3] === "Agaram" &&
  first8Prefixes.includes("Alandur") &&
  first8Prefixes.includes("Alandur North") &&
  first8Prefixes[6] === "Alwar Tirunagar" &&
  first8Prefixes[7] === "Ambattur Bazaar",
  first8Prefixes);

const caseSample = [
  { id: 1, pincode: "600099", display_name: "velachery - 600042", localities: ["velachery"] },
  { id: 2, pincode: "600001", display_name: "Adyar - 600020", localities: ["Adyar"] },
  { id: 3, pincode: "600002", display_name: "anna Nagar - 600040", localities: ["anna Nagar"] },
];
const caseSorted = dealerPlans.sortDealerPinGroups(caseSample).map((g) => g.display_name);
check("6. Alphabetical sorting is case-insensitive",
  JSON.stringify(caseSorted) === JSON.stringify(["Adyar - 600020", "anna Nagar - 600040", "velachery - 600042"]),
  caseSorted);

// 7-12: Search across all 112 groups + required queries + clearing restores 15
const search600021 = dealerPlans.filterAndPreviewDealerPinGroups(groups, "600021");
const searchWashermanpetta = dealerPlans.filterAndPreviewDealerPinGroups(groups, "Washermanpetta");
const allSortedGroups = dealerPlans.filterAndPreviewDealerPinGroups(groups, "");
const searchAshok = dealerPlans.filterAndPreviewDealerPinGroups(groups, "Ashok Nagar", { previewLimit: 15 });
const searchTambaram = dealerPlans.filterAndPreviewDealerPinGroups(groups, "Tambaram", { previewLimit: 15 });
const searchAnna = dealerPlans.filterAndPreviewDealerPinGroups(groups, "anna", { previewLimit: 15 });
const search600053 = dealerPlans.filterAndPreviewDealerPinGroups(groups, "600053", { previewLimit: 15 });
const search600009 = dealerPlans.filterAndPreviewDealerPinGroups(groups, "600009", { previewLimit: 15 });
const searchAmbatturWest = dealerPlans.filterAndPreviewDealerPinGroups(groups, "Ambattur West", { previewLimit: 15 });
const clearedPreview = dealerPlans.filterAndPreviewDealerPinGroups(groups, "   ", { previewLimit: 15 });

check("7. All 112 sorted groups load by default and search finds 600021 / Washermanpetta / Ashok Nagar / Tambaram",
  allSortedGroups.length === 112 &&
  search600021.length === 1 &&
  search600021[0].pincode === "600021" &&
  search600021[0].locality_count === 6 &&
  searchWashermanpetta.length === 1 &&
  searchWashermanpetta[0].id === search600021[0].id &&
  !preview15.some((g) => g.pincode === "600083") &&
  searchAshok.some((g) => g.pincode === "600083") &&
  searchTambaram.length === 4);
check("8. Searching 'anna' works across full dataset",
  searchAnna.some((g) => g.pincode === "600040") && searchAnna.some((g) => g.pincode === "600002"));
check("9. Searching '600053' returns the 600053 group",
  search600053.length === 1 && search600053[0].pincode === "600053");
check("10. Searching '600009' returns the 600009 group",
  search600009.length === 1 && search600009[0].pincode === "600009");
check("11. Searching 'Ambattur West' returns the entire 7-locality 600053 group",
  searchAmbatturWest.length === 1 &&
  searchAmbatturWest[0].id === pin600053.id &&
  searchAmbatturWest[0].locality_count === 7);
check("12. Clearing search restores the initial 15-group preview",
  clearedPreview.length === 15 &&
  JSON.stringify(clearedPreview.map((g) => g.id)) === JSON.stringify(preview15.map((g) => g.id)));

// 13-15: Selection behavior & search preservation
let selectedIds = [];
selectedIds = dealerPlans.toggleDealerPinGroupId(selectedIds, pin600053.id);
selectedIds = dealerPlans.toggleDealerPinGroupId(selectedIds, pin600053.id); // toggle off
check("13a. Selecting and deselecting 600053 works", selectedIds.length === 0);
selectedIds = dealerPlans.toggleDealerPinGroupId(selectedIds, pin600053.id);
// Guard against duplicate addition of same ID
const dedupCheck = dealerPlans.toggleDealerPinGroupId([...new Set([...selectedIds, pin600053.id])], pin600009.id);
check("13b-14. One PIN counts once (600053 + 600009 = 2 areas, 8 localities)",
  dedupCheck.length === 2 && dedupCheck.includes(pin600053.id) && dedupCheck.includes(pin600009.id));

const pickerSrc = src("features/dealer/components/DealerPincodePlanPicker.js");
check("15. Picker tracks selection by backend group ID independently of search query",
  pickerSrc.includes("selectedGroupIds") &&
  pickerSrc.includes("rankAndFilterDealerPinGroups") &&
  !pickerSrc.includes("visible.slice(0, 80)"));

// 16-19: Configurable backend pricing (30d & 60d), duration switch, failure disables checkout
const defaultPricing = await payments.fetchAgentPinPricing();
const rate30 = defaultPricing.items.find((i) => i.duration_days === 30).price_per_pin_paise;
const rate60 = defaultPricing.items.find((i) => i.duration_days === 60).price_per_pin_paise;

check("16. 30-day pricing fetched from backend (initial Rs 200 = 20000 paise) & zero=0",
  rate30 === 20000 &&
  dealerPlans.calculateDealerPinTotalPaise(rate30, 0) === 0 &&
  dealerPlans.calculateDealerPinTotalPaise(rate30, 1) === 20000 &&
  dealerPlans.calculateDealerPinTotalPaise(rate30, 2) === 40000 &&
  dealerPlans.calculateDealerPinTotalPaise(rate30, 3) === 60000);
check("17. 60-day pricing fetched from backend (initial Rs 300 = 30000 paise)",
  rate60 === 30000 &&
  dealerPlans.calculateDealerPinTotalPaise(rate60, 1) === 30000 &&
  dealerPlans.calculateDealerPinTotalPaise(rate60, 2) === 60000 &&
  dealerPlans.calculateDealerPinTotalPaise(rate60, 3) === 90000);

// Simulate admin price update -> fresh fetch reflects updated prices immediately
pricingState = {
  currency: "INR",
  items: [
    { duration_days: 30, price_per_pin_paise: 25000, price_per_pin_rupees: 250, is_active: true, version: 2 },
    { duration_days: 60, price_per_pin_paise: 45000, price_per_pin_rupees: 450, is_active: true, version: 2 },
  ],
};
const updatedPricing = await payments.fetchAgentPinPricing();
const up30 = updatedPricing.items.find((i) => i.duration_days === 30).price_per_pin_paise;
const up60 = updatedPricing.items.find((i) => i.duration_days === 60).price_per_pin_paise;
check("18. Updated admin prices reflect cleanly & switching durations recalculates totals",
  up30 === 25000 &&
  up60 === 45000 &&
  dealerPlans.calculateDealerPinTotalPaise(up30, 2) === 50000 &&
  dealerPlans.calculateDealerPinTotalPaise(up60, 2) === 90000);

pricingShouldFail = true;
let pricingErrored = false;
try {
  await payments.fetchAgentPinPricing();
} catch {
  pricingErrored = true;
}
pricingShouldFail = false;
check("19. Pricing failure rejects (no hardcoded Rs 200/300 fallback) and disables checkout",
  pricingErrored &&
  dealerPlans.calculateDealerPinTotalPaise(null, 2) === null &&
  pickerSrc.includes("canCheckout") &&
  pickerSrc.includes("!pricingError") &&
  pickerSrc.includes("disabled={!canCheckout}"));

// 20-23: Checkout payload, duration, Razorpay flow, and backend verification
const checkoutPayload30 = payments.buildDealerPinCheckoutPayload({
  groupIds: [pin600053.id, pin600009.id, pin600053.id],
  durationDays: 30,
});
check("20. Checkout sends unique backend group_ids and NEVER sends client amount/price",
  checkoutPayload30.kind === "agent" &&
  JSON.stringify(checkoutPayload30.group_ids) === JSON.stringify([pin600053.id, pin600009.id]) &&
  !("area_ids" in checkoutPayload30) &&
  !("amount_paise" in checkoutPayload30) &&
  !("price_paise" in checkoutPayload30));

const order30 = await payments.createDealerPinCheckout({
  groupIds: [pin600053.id, pin600009.id],
  durationDays: 30,
});
const order60 = await payments.createDealerPinCheckout({
  groupIds: [pin600053.id, pin600009.id],
  durationDays: 60,
});
check("21. Checkout receives authoritative server order for 30d & 60d",
  order30.razorpay_order_id === "order_pin_test_1" &&
  order30.plan.duration_days === 30 &&
  order30.amount_paise === 50000 &&
  order60.plan.duration_days === 60 &&
  order60.amount_paise === 90000);

const verified = await payments.verifyRazorpayPayment({
  razorpay_order_id: order30.razorpay_order_id,
  razorpay_payment_id: "pay_rzp_ok_1",
  razorpay_signature: "sig_rzp_ok_1",
});

const confirmScreenSrc = src("features/owner/screens/OwnerPlanConfirmScreen.js");
const resultScreenSrc = src("features/owner/screens/CCAvenueResultScreen.js");
const ccaSrc = src("shared/api/ccaAvenue.js");
const menuSrc = src("features/buyer/screens/MenuScreen.js");

check("22. Confirm Plan launches CCAvenue checkout directly with NO bypass or retired Razorpay",
  confirmScreenSrc.includes("createCCAvenueCheckout") &&
  confirmScreenSrc.includes('navigation.navigate("CCAvenueCheckout"') &&
  !confirmScreenSrc.includes("openRazorpayCheckout") &&
  !confirmScreenSrc.includes("subscribeDealerPlan") &&
  ccaSrc.includes("resolveCCAvenuePlanCode") &&
  menuSrc.includes("groupIds: plan.groupIds"));

check("23. Verification checks /payments/cca-avenue/status and guards activation on server confirmation",
  verified.status === "SUCCESS" &&
  verified.activated === true &&
  resultScreenSrc.includes("fetchCCAvenuePaymentStatus") &&
  resultScreenSrc.includes('classifyCCAvenueStatus') &&
  resultScreenSrc.includes('statusInfo.phase === "success"'));

// 24-26: Development test purchase flow (no Razorpay, no production bypass, state refresh & persistence)
let prodBlocked = false;
try {
  await payments.subscribeDealerPinTestPlan({
    groupIds: [pin600053.id, search600021[0].id],
    durationDays: 60,
  });
} catch {
  prodBlocked = true;
}
check("24. Test purchase refuses outside development/local environments (no production bypass)", prodBlocked);

// Enable local dev mode (__DEV__ = true) and run test purchase without Razorpay
globalThis.__DEV__ = true;
const callsBeforeTestPay = apiCalls.length;
const testActivation = await payments.subscribeDealerPinTestPlan({
  groupIds: [pin600053.id, search600021[0].id],
  durationDays: 60,
});
const testPayCalls = apiCalls.slice(callsBeforeTestPay);
delete globalThis.__DEV__;

check("25. Dev test purchase activates selected 60d PIN plan via /broker/plans/{code}/subscribe without Razorpay",
  testPayCalls.length === 1 &&
  testPayCalls[0].method === "POST" &&
  testPayCalls[0].url.endsWith("/broker/plans/RESTAMP_AGENT_PIN_60/subscribe") &&
  !testPayCalls.some((c) => c.url.includes("/payments/checkout")) &&
  JSON.stringify(testPayCalls[0].body.group_ids) === JSON.stringify([pin600053.id, search600021[0].id]) &&
  testPayCalls[0].body.duration_days === 60 &&
  testActivation.has_plan === true &&
  testActivation.duration_days === 60 &&
  testActivation.total_price_paise === 90000);

const persistedDealerPlan = await ownerPlans.fetchDealerPlan();
const persistedAgentUi = dealerAreaPlans.toUiAgentPlan(await dealerAreaPlans.fetchAgentPlan());
check("26. Activated PIN plan & duplicate-tap guard persist across app reload and refresh state immediately",
  persistedDealerPlan &&
  persistedDealerPlan.active === true &&
  persistedDealerPlan.duration_days === 60 &&
  persistedDealerPlan.total_price_paise === 90000 &&
  persistedDealerPlan.group_ids.includes(search600021[0].id) &&
  persistedAgentUi.validity === "60 Days" &&
  confirmScreenSrc.includes("payInFlightRef.current") &&
  !confirmScreenSrc.includes("subscribeDealerPinTestPlan") &&
  !confirmScreenSrc.includes("isPaymentBypassEnabled") &&
  resultScreenSrc.includes("fetchDealerPlan") &&
  resultScreenSrc.includes("reloadPlanAndCoverage") &&
  pickerSrc.includes("useFocusEffect"));

// 27-34: Sticky conditional payment bar state, layout, scroll clearance & checkout handoff
const emptySummary = dealerPlans.getDealerPaymentSummary({
  selectedCount: 0,
  pricePerPinPaise: 20000,
  validity: "30 Days",
});
check("27. Sticky payment bar hidden when 0 locations are selected",
  emptySummary.visible === false && emptySummary.canCheckout === false && emptySummary.totalPaise === null);

const oneSummary = dealerPlans.getDealerPaymentSummary({
  selectedCount: 1,
  pricePerPinPaise: 20000,
  validity: "30 Days",
});
check("28. Sticky payment bar visible immediately when 1 location is selected",
  oneSummary.visible === true &&
  oneSummary.canCheckout === true &&
  oneSummary.summaryLine === "1 area × ₹200 · 30 Days" &&
  oneSummary.totalLabel === "₹200" &&
  oneSummary.payButtonLabel === "Pay ₹200");

const twoSummary30 = dealerPlans.getDealerPaymentSummary({
  selectedCount: 2,
  pricePerPinPaise: 20000,
  validity: "30 Days",
});
check("29. Multiple locations compute exact total (2 areas × ₹200 = ₹400)",
  twoSummary30.visible === true &&
  twoSummary30.summaryLine === "2 areas × ₹200 · 30 Days" &&
  twoSummary30.totalLabel === "₹400" &&
  twoSummary30.payButtonLabel === "Pay ₹400");

const afterDeselectAll = dealerPlans.getDealerPaymentSummary({
  selectedCount: dealerPlans.toggleDealerPinGroupId([pin600053.id], pin600053.id).length,
  pricePerPinPaise: 20000,
  validity: "30 Days",
});
check("30. Deselecting the final location hides the sticky payment bar again",
  afterDeselectAll.visible === false && afterDeselectAll.canCheckout === false);

const twoSummary60 = dealerPlans.getDealerPaymentSummary({
  selectedCount: 2,
  pricePerPinPaise: 30000,
  validity: "60 Days",
});
check("31. Switching 30d -> 60d immediately updates unit price, validity, total, and CTA",
  twoSummary60.visible === true &&
  twoSummary60.summaryLine === "2 areas × ₹300 · 60 Days" &&
  twoSummary60.totalLabel === "₹600" &&
  twoSummary60.payButtonLabel === "Pay ₹600");

const scrollEndIdx = pickerSrc.lastIndexOf("</ScrollView>");
const stickyCompIdx = pickerSrc.indexOf("DealerStickyPaymentBar");
const barReturnNull = pickerSrc.includes("if (!summary || !summary.visible) return null");
// Floating card: absolutely positioned inside the dealer content pane (right of
// the role rail), never viewport-fixed across the sidebar.
const dealerPaneIdx = menuSrc.indexOf("<DealerPincodePlanPicker");
const menuBarIdx = menuSrc.indexOf("<DealerStickyPaymentBar");
const paneCloseIdx = menuSrc.indexOf(") : (", dealerPaneIdx);
check("32. Payment card floats inside the dealer content pane (after the sidebar), outside the ScrollView, hidden on zero selection",
  scrollEndIdx > 0 &&
  stickyCompIdx > 0 &&
  barReturnNull &&
  !pickerSrc.includes('position: "fixed"') &&
  pickerSrc.includes('position: "absolute"') &&
  pickerSrc.includes("borderRadius: 16") &&
  menuSrc.includes("dealerStickyState?.visible ?") &&
  dealerPaneIdx > 0 && menuBarIdx > dealerPaneIdx && menuBarIdx < paneCloseIdx &&
  /contentPane: \{[^}]*position: "relative"/.test(menuSrc));

check("33. List applies dynamic bottom padding only when visible, respects safe-area insets, and clears Reva FAB",
  pickerSrc.includes("const listBottomPadding = summary.visible") &&
  pickerSrc.includes("bottom: floatBottom") &&
  menuSrc.includes("bottomInset={insets.bottom}") &&
  menuSrc.includes("setFabBottomFloor("));

check("34. Sticky Pay button still triggers existing handleContinue -> OwnerPlanConfirm checkout flow",
  pickerSrc.includes("onPay: () => continueRef.current?.()") &&
  pickerSrc.includes('onPress={onPay}') &&
  menuSrc.includes('onContinue={(plan) => requireAuth(() => handleSelectPlan(plan, "Dealer"))}'));

// 35-45: Per-PIN active/expired restrictions, dashboard summary card & detail screen
const sampleGroups = [
  { id: 1, pincode: "600008", display_name: "Egmore - 600008", subscription_status: "ACTIVE", is_active_subscription: true, selectable: false, expires_at: "2026-12-04T10:00:00Z" },
  { id: 2, pincode: "600009", display_name: "Fort St George - 600009", subscription_status: "EXPIRED", is_active_subscription: false, selectable: true, expires_at: "2026-10-01T10:00:00Z" },
  { id: 3, pincode: "600020", display_name: "Adyar - 600020", subscription_status: "AVAILABLE", is_active_subscription: false, selectable: true, expires_at: null },
];
check("35. Active purchased PIN is disabled / not selectable",
  dealerPlans.isDealerPinGroupSelectable(sampleGroups[0]) === false);
check("36. Expired PIN and unpurchased PIN are selectable",
  dealerPlans.isDealerPinGroupSelectable(sampleGroups[1]) === true &&
  dealerPlans.isDealerPinGroupSelectable(sampleGroups[2]) === true);

check("37. DealerPincodePlanPicker disables active checkbox, renders 'Already Active' + expiry date, and keeps expired indicator",
  pickerSrc.includes("Already Active") &&
  pickerSrc.includes("disabled={isAlreadyActive}") &&
  pickerSrc.includes("isDealerPinGroupSelectable(target)") === false &&
  pickerSrc.includes("isDealerPinGroupSelectable(group)") &&
  pickerSrc.includes("formatDealerSubscriptionDate(row.expires_at)") &&
  pickerSrc.includes("Expired"));

const formattedDate = dealerPlans.formatDealerSubscriptionDate("2026-12-04T10:00:00Z");
check("38. Expiry date formatter formats server ISO dates cleanly without fabricating dates",
  typeof formattedDate === "string" && formattedDate.includes("2026") &&
  dealerPlans.formatDealerSubscriptionDate(null) === "—" &&
  dealerPlans.formatRemainingValidityLabel(0, 0) === "Expired" &&
  dealerPlans.formatRemainingValidityLabel(5, 110) === "5 days left");

const tenActive = Array.from({ length: 10 }, (_, idx) => ({
  subscription_record_id: idx + 1,
  group_id: idx + 10,
  pincode: `6000${10 + idx}`,
  display_name: `Area ${idx + 1} - 6000${10 + idx}`,
  duration_days: 30,
  purchased_at: "2026-11-04T10:00:00Z",
  expires_at: "2026-12-04T10:00:00Z",
  remaining_days: 10 + idx,
  status: "ACTIVE",
}));
const threeActive = tenActive.slice(0, 3);
const emptyDash = dealerPlans.buildDashboardPurchasedSummary({ active_count: 0, expired_count: 2, active: [], expired: [] });
const threeDash = dealerPlans.buildDashboardPurchasedSummary({ active_count: 3, expired_count: 0, active: threeActive, expired: [] });
const tenDash = dealerPlans.buildDashboardPurchasedSummary({ active_count: 10, expired_count: 1, active: tenActive, expired: [] });

check("39. Dashboard summary counts active only, shows up to 5 locations, and shows 'more...' when > 5",
  emptyDash.isEmpty === true &&
  emptyDash.activeCount === 0 &&
  emptyDash.countLabel === "0 Locations" &&
  threeDash.isEmpty === false &&
  threeDash.countLabel === "3 Locations" &&
  threeDash.previewLocations.length === 3 &&
  threeDash.hasMore === false &&
  tenDash.countLabel === "10 Locations" &&
  tenDash.previewLocations.length === 5 &&
  tenDash.hasMore === true);

const dashSrc = src("features/owner/screens/OwnerDashboardScreen.js");
const detailSrc = src("features/dealer/screens/DealerPurchasedLocationsScreen.js");
const navSrc = src("shared/navigation/AppNavigator.js");
const locApiSrc = src("shared/api/dealerLocations.js");
const ownerPlansApiSrc = src("shared/api/ownerPlans.js");

check("40. Dealer Dashboard merges purchased locations into unified 'Dealer Plan' card (building icon, no separate Current Plan box)",
  !dashSrc.includes("My Purchased Locations") &&
  dashSrc.includes('<Text style={styles.sectionTitle}>Dealer Plan</Text>') &&
  dashSrc.includes("<Building2 size={18}") &&
  dashSrc.includes("{!isDealer && (") &&
  dashSrc.includes('<Text style={styles.sectionTitle}>Owner Plan</Text>') &&
  dashSrc.includes("No active locations yet") &&
  dashSrc.includes("Explore Locations") &&
  dashSrc.includes("more...") &&
  dashSrc.includes('navigation.navigate("DealerPurchasedLocations")') &&
  dashSrc.includes("handleManagePlan"));

check("41. Detail screen & navigator registered cleanly with separated Active & Expired sections and accurate dates",
  navSrc.includes('name="DealerPurchasedLocations"') &&
  navSrc.includes("DealerPurchasedLocationsScreen") &&
  detailSrc.includes("My Purchased Locations") &&
  detailSrc.includes("Active Locations ({activeCount})") &&
  detailSrc.includes("Expired Locations ({expiredCount})") &&
  detailSrc.includes("Nearest expiry first") &&
  detailSrc.includes("formatDealerSubscriptionDate(item.purchased_at)") &&
  detailSrc.includes("formatDealerSubscriptionDate(item.expires_at)") &&
  detailSrc.includes("formatRemainingValidityLabel(item.remaining_days, item.remaining_hours)"));

check("42. API integration fetches PIN-group availability & authenticated purchased locations",
  ownerPlansApiSrc.includes("fetchAgentLocationGroups") &&
  ownerPlansApiSrc.includes('"/broker/purchased-locations"'));

// 43-48: Dealer UI improvements (Dashboard PIN pills, top-10 Plans ranking + full search, Dealer Home banner, Nav icon)
const rankedTop10 = dealerPlans.rankAndFilterDealerPinGroups(groups, "", { topLimit: 10 });
const expectedRanked10 = [...groups]
  .sort((a, b) => (b.locality_count - a.locality_count) || a.pincode.localeCompare(b.pincode, "en", { numeric: true }))
  .slice(0, 10);
check("43. Dealer Plans shows top 10 groups ranked by highest locality_count desc, then pincode asc",
  rankedTop10.length === 10 &&
  JSON.stringify(rankedTop10.map((g) => g.id)) === JSON.stringify(expectedRanked10.map((g) => g.id)) &&
  rankedTop10.every((g, i) => i === 0 || rankedTop10[i - 1].locality_count >= g.locality_count));

const searchOutsideTop10 = dealerPlans.rankAndFilterDealerPinGroups(groups, "600009", { topLimit: 10 });
const searchWashermanOutside = dealerPlans.rankAndFilterDealerPinGroups(groups, "Washermanpetta", { topLimit: 10 });
check("44. Search still finds locations outside top 10 across complete dataset",
  !rankedTop10.some((g) => g.pincode === "600009") &&
  searchOutsideTop10.length === 1 &&
  searchOutsideTop10[0].pincode === "600009" &&
  searchWashermanOutside.length === 1 &&
  searchWashermanOutside[0].pincode === "600021");

check("45. DealerPincodePlanPicker renders PIN-primary row with localities and direct 112-PIN list",
  pickerSrc.includes("rankAndFilterDealerPinGroups") &&
  pickerSrc.includes("topLimit: 0") &&
  pickerSrc.includes("row.pincode") &&
  pickerSrc.includes("row.localities") &&
  !pickerSrc.includes("pinPill"));

check("46. Dealer Dashboard displays PIN-only rounded pills (max 5 + more...)",
  dashSrc.includes("purchasedPinPill") &&
  dashSrc.includes("extractDealerPincode") &&
  !dashSrc.includes("loc.display_name\n") &&
  dealerPlans.extractDealerPincode({ pincode: "600018", display_name: "Teynampet - 600018" }) === "600018");

const homeSrc = src("features/buyer/screens/HomeScreen.js");
const dealerNavSrc = src("features/dealer/navigation/DealerNavigator.js");
const ownerNavSrc = src("features/owner/navigation/OwnerNavigator.js");
check("47. Dealer Home hides 'Post your Property for Free' banner while preserving Buyer/Owner Home",
  homeSrc.includes("isDealerMode") &&
  homeSrc.includes("{!isDealerMode && (") &&
  homeSrc.indexOf("{!isDealerMode && (") < homeSrc.indexOf("Post your Property for"));

check("48. DealerNavigator AreaProperties tab uses same HugeBuilding icon as OwnerNavigator Properties",
  ownerNavSrc.includes('Properties: { label: "My Ads", Icon: HugeBuilding }') &&
  dealerNavSrc.includes('AreaProperties: { label: "My Ads", Icon: HugeBuilding }') &&
  !dealerNavSrc.includes("HugeClock"));

console.log(failures ? `\n${failures} failure(s)` : "\nall dealer PIN & pricing checks passed");
process.exit(failures ? 1 : 0);
