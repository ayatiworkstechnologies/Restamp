// Tests for Profile -> My Plan Redesign, Shared Dealer PIN Pills,
// Owner <-> Dealer Cross-Selling, Navigation, and Expired/Loading/Error states.
// Run with: node scripts/profile-plans-cross-sell.test.mjs
process.env.EXPO_PUBLIC_API_BASE_URL ??= "https://api.example.invalid";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const src = (p) => readFileSync(join(SRC, p), "utf8");

const tmp = mkdtempSync(join(tmpdir(), "profile-plans-cross-sell-test-"));
cpSync(SRC, join(tmp, "src"), { recursive: true });
writeFileSync(join(tmp, "package.json"), '{"type":"module"}');
const load = (rel) => import(pathToFileURL(join(tmp, "src", rel)).href);

const profilePlans = await load("features/owner/utils/profilePlans.js");
const dealerPlans = await load("features/dealer/data/dealerPlans.js");

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

const NOW_MS = Date.parse("2026-11-27T12:00:00Z");

const activeOwnerSub = {
  id: "owner-super",
  name: "Super Plan",
  planName: "Super Plan",
  validity: "45 Days",
  listingLimit: 3,
  usedListings: 1,
  active: true,
  hasPurchased: true,
  status: "Active",
  expiryDate: "10 Jan 2027",
  endDateIso: "2027-01-10T12:00:00Z",
};

const expiredOwnerSub = {
  ...activeOwnerSub,
  endDateIso: "2026-10-01T12:00:00Z",
  expiryDate: "01 Oct 2026",
};

const makePinRows = (count, { status = "ACTIVE", expiresAt = "2027-01-26T12:00:00Z", durationDays = 60 } = {}) =>
  Array.from({ length: count }, (_, idx) => ({
    subscription_record_id: idx + 1,
    group_id: 100 + idx,
    pincode: `6000${String(10 + idx).padStart(2, "0")}`,
    display_name: `Locality ${idx + 1} - 6000${String(10 + idx).padStart(2, "0")}`,
    duration_days: durationDays,
    purchased_at: "2026-11-27T10:00:00Z",
    expires_at: expiresAt,
    remaining_days: status === "ACTIVE" ? 60 : 0,
    status,
  }));

const dealer11Active = {
  active_count: 11,
  expired_count: 2,
  active: makePinRows(11, { status: "ACTIVE", expiresAt: "2027-01-26T12:00:00Z", durationDays: 60 }),
  expired: makePinRows(2, { status: "EXPIRED", expiresAt: "2026-11-01T12:00:00Z", durationDays: 30 }),
};

const dealerAllExpired = {
  active_count: 0,
  expired_count: 3,
  active: [],
  expired: makePinRows(3, { status: "EXPIRED", expiresAt: "2026-11-01T12:00:00Z", durationDays: 30 }),
};

const activeDealerSub = {
  id: "agent-pin-60",
  name: "Dealer 60-Day PIN Plan",
  planName: "Dealer 60-Day PIN Plan",
  active: true,
  hasPurchased: true,
  isTrial: false,
  status: "Active",
  expiryDate: "26 Jan 2027",
  endDateIso: "2027-01-26T12:00:00Z",
};

// 1-4: Cross-selling scenarios A, B, C, D
const dealerOnly = profilePlans.resolveProfilePlansAndCrossSell({
  subscription: null,
  dealerSubscription: activeDealerSub,
  purchasedData: dealer11Active,
  isDealerMode: true,
  nowMs: NOW_MS,
});
check("1. Dealer-only user sees Owner Plan suggestion and suppresses Dealer suggestion",
  dealerOnly.hasActiveDealer === true &&
  dealerOnly.hasActiveOwner === false &&
  dealerOnly.showExploreOwner === true &&
  dealerOnly.showExploreDealer === false,
  dealerOnly);

const ownerOnly = profilePlans.resolveProfilePlansAndCrossSell({
  subscription: activeOwnerSub,
  dealerSubscription: null,
  purchasedData: { active_count: 0, expired_count: 0, active: [], expired: [] },
  isDealerMode: false,
  nowMs: NOW_MS,
});
check("2. Owner-only user suppresses Dealer Plan cross-sell while DEALER_ENABLED is false",
  ownerOnly.hasActiveOwner === true &&
  ownerOnly.hasActiveDealer === false &&
  ownerOnly.showExploreDealer === false &&
  ownerOnly.showExploreOwner === false &&
  JSON.stringify(ownerOnly.cardOrder) === JSON.stringify(["owner"]),
  ownerOnly);

const bothPlans = profilePlans.resolveProfilePlansAndCrossSell({
  subscription: activeOwnerSub,
  dealerSubscription: activeDealerSub,
  purchasedData: dealer11Active,
  isDealerMode: true,
  nowMs: NOW_MS,
});
check("3. User with both active Owner and Dealer plans sees neither cross-sell suggestion and shows only owner card while DEALER_ENABLED is false",
  bothPlans.hasBothPlans === true &&
  bothPlans.showExploreOwner === false &&
  bothPlans.showExploreDealer === false &&
  bothPlans.cardOrder.length === 1 &&
  bothPlans.cardOrder[0] === "owner",
  bothPlans);

const neitherPlan = profilePlans.resolveProfilePlansAndCrossSell({
  subscription: { active: true, status: "Active", listingLimit: 5, usedListings: 0 }, // INITIAL_SUBSCRIPTION guard only
  dealerSubscription: null,
  purchasedData: { active_count: 0, expired_count: 0, active: [], expired: [] },
  isDealerMode: false,
  nowMs: NOW_MS,
});
check("4. User with neither purchased plan sees neither cross-sell suggestion",
  neitherPlan.hasNeitherPlan === true &&
  neitherPlan.showExploreOwner === false &&
  neitherPlan.showExploreDealer === false,
  neitherPlan);

// 5-6: Expired plans do not count as active & never suppress complementary suggestions
const expiredDealerPlusActiveOwner = profilePlans.resolveProfilePlansAndCrossSell({
  subscription: activeOwnerSub,
  dealerSubscription: { ...activeDealerSub, endDateIso: "2026-11-01T12:00:00Z" },
  purchasedData: dealerAllExpired,
  isDealerMode: false,
  nowMs: NOW_MS,
});
check("5. Expired Dealer Plan does not count as active and Dealer cross-sell stays hidden while DEALER_ENABLED is false",
  expiredDealerPlusActiveOwner.hasActiveDealer === false &&
  expiredDealerPlusActiveOwner.dealer.isExpired === true &&
  expiredDealerPlusActiveOwner.showExploreDealer === false &&
  expiredDealerPlusActiveOwner.showExploreOwner === false &&
  JSON.stringify(expiredDealerPlusActiveOwner.cardOrder) === JSON.stringify(["owner"]),
  expiredDealerPlusActiveOwner);

const expiredOwnerPlusActiveDealer = profilePlans.resolveProfilePlansAndCrossSell({
  subscription: expiredOwnerSub,
  dealerSubscription: activeDealerSub,
  purchasedData: dealer11Active,
  isDealerMode: true,
  nowMs: NOW_MS,
});
check("6. Expired Owner Plan does not count as active and does NOT suppress Owner suggestion",
  expiredOwnerPlusActiveDealer.hasActiveOwner === false &&
  expiredOwnerPlusActiveDealer.owner.isExpired === true &&
  expiredOwnerPlusActiveDealer.showExploreOwner === true &&
  expiredOwnerPlusActiveDealer.showExploreDealer === false,
  expiredOwnerPlusActiveDealer);

// 7. Loading & API error states never flash incorrect cross-sell suggestions
const loadingState = profilePlans.resolveProfilePlansAndCrossSell({
  subscription: null,
  dealerSubscription: null,
  purchasedData: null,
  ownerStatus: "loading",
  dealerStatus: "ready",
  purchasedStatus: "ready",
  isDealerMode: true,
  nowMs: NOW_MS,
});
const errorState = profilePlans.resolveProfilePlansAndCrossSell({
  subscription: null,
  dealerSubscription: activeDealerSub,
  purchasedData: dealer11Active,
  ownerStatus: "error",
  dealerStatus: "ready",
  purchasedStatus: "ready",
  isDealerMode: true,
  nowMs: NOW_MS,
});
check("7. Loading and API error states hide cross-sell suggestions cleanly",
  loadingState.isLoading === true &&
  loadingState.showExploreOwner === false &&
  loadingState.showExploreDealer === false &&
  errorState.hasError === true &&
  errorState.showExploreOwner === false &&
  errorState.showExploreDealer === false);

// 8-13: My Plan PIN pill data, counts (excluding expired), expiry dates, Owner fallback
const mixedPurchased = {
  active_count: 11,
  expired_count: 2,
  active: [
    ...makePinRows(10, { status: "ACTIVE", expiresAt: "2027-01-26T12:00:00Z", durationDays: 60 }),
    {
      subscription_record_id: 99,
      group_id: 999,
      pincode: "600099",
      display_name: "Stale Pending Expire - 600099",
      duration_days: 30,
      expires_at: "2026-11-26T12:00:00Z", // expired before NOW_MS
      status: "ACTIVE",
    },
  ],
  expired: [],
};
const mixedResolved = profilePlans.resolveDealerPlanState({
  dealerSubscription: activeDealerSub,
  purchasedData: mixedPurchased,
  nowMs: NOW_MS,
});
check("8-12. Active count excludes expired PINs, caps initial preview at 5, shows more..., and keeps expiry date",
  dealerOnly.dealer.summary.previewLocations.length === 5 &&
  dealerOnly.dealer.summary.hasMore === true &&
  dealerOnly.dealer.summary.countLabel === "11 Locations" &&
  mixedResolved.summary.activeCount === 10 &&
  mixedResolved.summary.countLabel === "10 Locations" &&
  dealerOnly.dealer.expiryDateLabel === dealerPlans.formatDealerSubscriptionDate("2027-01-26T12:00:00Z") &&
  dealerOnly.dealer.summary.previewLocations.every((loc) => /^\d{6}$/.test(dealerPlans.extractDealerPincode(loc))));

check("13. Owner Plan without PIN coverage keeps Owner Plan title and does not show PIN coverage",
  ownerOnly.owner.planTitle === "Super Plan" &&
  ownerOnly.owner.expiryDateLabel === "10 Jan 2027" &&
  ownerOnly.cardOrder.includes("owner") &&
  !ownerOnly.cardOrder.includes("dealer"));

// 14-21: Screen wiring, navigation destinations, shared PIN pill component & regressions
const profileSrc = src("features/owner/screens/OwnerProfileScreen.js");
const pillSrc = src("features/dealer/components/DealerPinPillsRow.js");
const pickerSrc = src("features/dealer/components/DealerPincodePlanPicker.js");
const dashSrc = src("features/owner/screens/OwnerDashboardScreen.js");
const ownerCtxSrc = src("features/owner/context/OwnerContext.js");

check("14-18. Profile MY PLAN links Dealer/Owner Manage Plan, cross-sell CTAs, and card details correctly",
  profileSrc.includes('navigation.navigate("RolePlans", { lockedTab: "dealer" })') &&
  profileSrc.includes('navigation.navigate("RolePlans", { lockedTab: "owner" })') &&
  profileSrc.includes('navigation.navigate("DealerPurchasedLocations")') &&
  profileSrc.includes("CROSS_SELL_COPY.exploreOwner") &&
  profileSrc.includes("CROSS_SELL_COPY.exploreDealer") &&
  profileSrc.includes("onPress={openDealerPlans}") &&
  profileSrc.includes("onPress={openOwnerPlans}") &&
  profileSrc.includes("d.isActive || d.isExpired ? openDealerDetails : openDealerPlans"));

check("19. Profile reuses DealerPinPillsRow and exact light-blue rounded pill style from Dashboard",
  profileSrc.includes("DealerPinPillsRow") &&
  pillSrc.includes('backgroundColor: "#EFF6FF"') &&
  pillSrc.includes('borderRadius: 999') &&
  pillSrc.includes('more...') &&
  dashSrc.includes("purchasedPinPill") &&
  dashSrc.includes("extractDealerPincode"));

check("20. Cross-sell copy & loading/error guards are wired into OwnerProfileScreen & OwnerContext",
  profilePlans.CROSS_SELL_COPY.exploreOwner.title === "Unlock more with an Owner Plan!" &&
  profilePlans.CROSS_SELL_COPY.exploreDealer.title === "Grow your business with a Dealer Plan!" &&
  profileSrc.includes("planSummary.isLoading") &&
  profileSrc.includes("planSummary.hasError") &&
  ownerCtxSrc.includes("ownerPlanStatus") &&
  ownerCtxSrc.includes("dealerPurchasedStatus"));

check("21. DealerPincodePlanPicker renders PIN-primary row UI with localities while keeping top-10 by locality count",
  pickerSrc.includes("row.pincode") &&
  pickerSrc.includes("row.localities") &&
  pickerSrc.includes("rankAndFilterDealerPinGroups") &&
  pickerSrc.includes("DealerStickyPaymentBar") &&
  !pickerSrc.includes("pinPill"));

console.log(failures ? `\n${failures} failure(s)` : "\nall profile plans & cross-sell checks passed");
process.exit(failures ? 1 : 0);
