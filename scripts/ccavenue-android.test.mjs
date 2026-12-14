import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CCAVENUE_DEEP_LINK_URL,
  buildCCAvenueAutoPostHtml,
  buildCCAvenueCheckoutPayload,
  classifyCCAvenueStatus,
  classifyCheckoutNavigation,
  clearPendingCCAvenueCheckout,
  createCCAvenueCheckout,
  fetchCCAvenuePaymentStatus,
  formatCCAvenueCheckoutError,
  inferCCAvenueKindFromPlanCode,
  isCCAvenueReturnUrl,
  loadPendingCCAvenueCheckout,
  nextCCAvenuePollDelayMs,
  parseAndroidIntentUrl,
  parseCCAvenueDeepLink,
  prepareDirectCCAvenueCheckoutParams,
  resolveCCAvenueExitNavigation,
  resolveCCAvenueKind,
  resolveCCAvenuePlanCode,
  savePendingCCAvenueCheckout,
  shouldOfferPendingCheckoutResume,
} from "../src/shared/api/ccaAvenue.js";
import { API_BASE_URL, ApiError, setAuthToken } from "../src/shared/api/client.js";

if (!API_BASE_URL && !process.env.__CCAVENUE_TEST_REEXEC) {
  execFileSync(process.execPath, [fileURLToPath(import.meta.url)], {
    stdio: "inherit",
    env: {
      ...process.env,
      EXPO_PUBLIC_API_BASE_URL: "https://api.restamp.in",
      __CCAVENUE_TEST_REEXEC: "1",
    },
  });
  process.exit(0);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

// 1. Checkout payload = backend CCAvenueCheckoutIn { kind, code, return_url, group_ids:number[] }
//    (never an amount; dealer -> backend "agent" with a duration-specific PIN plan code)
assert.equal(resolveCCAvenueKind("dealer"), "agent");
assert.equal(resolveCCAvenueKind("buyer"), "buyer");
assert.equal(resolveCCAvenueKind("owner"), "owner");
assert.throws(() => resolveCCAvenueKind("credits"), /Unsupported/);
assert.equal(resolveCCAvenuePlanCode({ kind: "owner", code: "owner-super" }), "RESTAMP_OWNER_SUPER");
assert.equal(resolveCCAvenuePlanCode({ kind: "buyer", code: "RESTAMP_BUYER_PLUS" }), "RESTAMP_BUYER_PLUS");
assert.equal(resolveCCAvenuePlanCode({ kind: "dealer", durationDays: 30 }), "RESTAMP_AGENT_PIN_30");
assert.equal(resolveCCAvenuePlanCode({ kind: "dealer", durationDays: 60 }), "RESTAMP_AGENT_PIN_60");

const buyerPayload = buildCCAvenueCheckoutPayload({
  kind: "buyer",
  code: "RESTAMP_BUYER_PLUS",
  returnUrl: CCAVENUE_DEEP_LINK_URL,
});
assert.deepEqual(buyerPayload, {
  kind: "buyer",
  code: "RESTAMP_BUYER_PLUS",
  return_url: "restamp://payments/cca-avenue/result",
  group_ids: [],
});
for (const k of ["amount", "amount_paise", "plan", "duration_days"]) {
  assert.equal(k in buyerPayload, false, `payload must not carry ${k}`);
}

const ownerPayload = buildCCAvenueCheckoutPayload({ kind: "owner", code: "owner-super" });
assert.deepEqual(ownerPayload, {
  kind: "owner",
  code: "RESTAMP_OWNER_SUPER",
  return_url: "restamp://payments/cca-avenue/result",
  group_ids: [],
});

const dealerPayload = buildCCAvenueCheckoutPayload({
  kind: "dealer",
  groupIds: [12, "34", 12],
  durationDays: 60,
});
assert.deepEqual(dealerPayload, {
  kind: "agent",
  code: "RESTAMP_AGENT_PIN_60",
  return_url: "restamp://payments/cca-avenue/result",
  group_ids: [12, 34],
});
assert.ok(dealerPayload.group_ids.every((g) => typeof g === "number"));
assert.throws(
  () => buildCCAvenueCheckoutPayload({ kind: "dealer", groupIds: [], durationDays: 30 }),
  /PIN group/i
);
assert.throws(
  () => buildCCAvenueCheckoutPayload({ kind: "dealer", groupIds: ["PIN_560001"], durationDays: 30 }),
  /Invalid PIN group/i
);
assert.throws(
  () => buildCCAvenueCheckoutPayload({ kind: "dealer", groupIds: [1], durationDays: 45 }),
  /duration/i
);

// 2. Auto-POST HTML generation & escaping (no working key)
const html = buildCCAvenueAutoPostHtml({
  transaction_url: "https://test.ccavenue.com/transaction/transaction.do?command=initiateTransaction",
  access_code: 'AVTEST"123',
  enc_request: "deadbeef0123456789",
});
assert.match(html, /method="post"/i);
assert.match(html, /name="encRequest" value="deadbeef0123456789"/);
assert.match(html, /name="access_code" value="AVTEST&quot;123"/);
assert.doesNotMatch(html, /working_key|WORKING_KEY/i);

// 3. Return URL detection, WebView navigation decisions & deep link parsing
assert.equal(isCCAvenueReturnUrl("restamp://payments/cca-avenue/result?ref=abc"), true);
assert.equal(isCCAvenueReturnUrl("https://restamp.in/payments/cca-avenue/result?ref=abc"), true);
assert.equal(isCCAvenueReturnUrl("https://www.restamp.in/payments/cca-avenue/result?ref=abc"), true);
assert.equal(isCCAvenueReturnUrl("https://evil.example/payments/cca-avenue/result?ref=abc"), false);
assert.equal(isCCAvenueReturnUrl("https://restamp.in.evil.example/payments/cca-avenue/result"), false);
assert.equal(isCCAvenueReturnUrl("https://secure.ccavenue.com/transaction/transaction.do"), false);

assert.deepEqual(
  classifyCheckoutNavigation("restamp://payments/cca-avenue/result?ref=R1&status=SUCCESS"),
  { action: "result", ref: "R1", orderId: null }
);
assert.deepEqual(
  classifyCheckoutNavigation("https://www.restamp.in/payments/cca-avenue/result?ref=R2&result=pending"),
  { action: "result", ref: "R2", orderId: null }
);
for (const url of [
  "https://test.ccavenue.com/transaction/transaction.do?command=initiateTransaction",
  "https://secure.ccavenue.com/transaction/transaction.do",
  "https://netbanking.hdfcbank.com/netbanking/merchant",
  "http://acs.somebank.co.in/3ds",
  "about:blank",
]) {
  assert.deepEqual(classifyCheckoutNavigation(url), { action: "load" }, url);
}
assert.deepEqual(classifyCheckoutNavigation("upi://pay?pa=merchant@hdfc&am=1.00"), {
  action: "external",
  url: "upi://pay?pa=merchant@hdfc&am=1.00",
  fallbackUrl: null,
});
for (const scheme of ["gpay", "phonepe", "paytmmp", "tez"]) {
  assert.equal(classifyCheckoutNavigation(`${scheme}://upi/pay?pa=m@x`).action, "external", scheme);
}
assert.deepEqual(
  classifyCheckoutNavigation(
    "intent://pay?pa=merchant@hdfc&am=1.00#Intent;scheme=upi;package=com.phonepe.app;S.browser_fallback_url=https%3A%2F%2Fsecure.ccavenue.com%2Ffallback;end"
  ),
  { action: "external", url: "upi://pay?pa=merchant@hdfc&am=1.00", fallbackUrl: "https://secure.ccavenue.com/fallback" }
);
assert.deepEqual(parseAndroidIntentUrl("intent://x#Intent;scheme=upi;S.browser_fallback_url=javascript%3Aalert(1);end"), {
  url: "upi://x",
  fallbackUrl: null,
});
assert.deepEqual(classifyCheckoutNavigation("intent://garbage"), { action: "block" });
assert.deepEqual(classifyCheckoutNavigation("javascript:alert(1)"), { action: "block" });
assert.deepEqual(classifyCheckoutNavigation("file:///etc/hosts"), { action: "block" });
assert.deepEqual(classifyCheckoutNavigation(""), { action: "block" });

// Status polling backoff: 2s, 4s, 8s... stops within ~60s
assert.deepEqual([0, 1, 2, 3].map(nextCCAvenuePollDelayMs), [2000, 4000, 8000, 8000]);
let total = 0;
let attempts = 0;
for (let d = nextCCAvenuePollDelayMs(0); d != null; d = nextCCAvenuePollDelayMs(++attempts)) total += d;
assert.ok(total <= 60000 && total >= 40000, `poll budget ${total}`);
assert.equal(inferCCAvenueKindFromPlanCode("RESTAMP_AGENT_PIN_30"), "dealer");
assert.equal(inferCCAvenueKindFromPlanCode("RESTAMP_BUYER_PLUS"), "buyer");
assert.equal(inferCCAvenueKindFromPlanCode("RESTAMP_OWNER_SUPER"), "owner");
assert.equal(inferCCAvenueKindFromPlanCode(""), null);

const parsedDeepLink = parseCCAvenueDeepLink(
  "restamp://payments/cca-avenue/result?ref=opaque_jwt_123&status=SUCCESS&amount=1"
);
assert.deepEqual(parsedDeepLink, { ref: "opaque_jwt_123", orderId: null });
assert.equal("status" in parsedDeepLink, false);
assert.equal("amount" in parsedDeepLink, false);

// 4. App-closed & reopened recovery persistence
await clearPendingCCAvenueCheckout();
await savePendingCCAvenueCheckout({
  order_id: "ORD_CCAV_999",
  payment_id: 42,
  role: "dealer",
  kind: "dealer",
  plan: "RESTAMP_AGENT_PIN_30",
  groupIds: [101],
  durationDays: 30,
});
const restored = await loadPendingCCAvenueCheckout();
assert.equal(restored?.order_id, "ORD_CCAV_999");
assert.equal(restored?.kind, "dealer");
assert.deepEqual(restored?.groupIds, [101]);
await clearPendingCCAvenueCheckout();
assert.equal(await loadPendingCCAvenueCheckout(), null);

// 5. Dependency, app configuration & navigation deep linking
const pkgJson = JSON.parse(read("package.json"));
assert.ok(pkgJson?.dependencies?.["react-native-webview"], "react-native-webview must be installed");

const appJson = JSON.parse(read("app.json"));
assert.equal(appJson?.expo?.scheme, "restamp");

const navSrc = read("src/shared/navigation/AppNavigator.js");
assert.match(navSrc, /prefixes:\s*\["restamp:\/\/"\]/);
assert.match(navSrc, /CCAvenueResult:\s*"payments\/cca-avenue\/result"/);
assert.match(navSrc, /name="CCAvenueCheckout"/);
assert.match(navSrc, /name="CCAvenueResult"/);

// 6. Native WebView POST form checkout & return interception (no Working Key)
const checkoutSrc = read("src/features/owner/screens/CCAvenueCheckoutScreen.js");
assert.match(checkoutSrc, /from ["']react-native-webview["']/);
assert.match(checkoutSrc, /<WebView/);
assert.match(checkoutSrc, /source=\{\{\s*html:\s*autoPostHtml,\s*baseUrl:\s*CHECKOUT_BASE_URL\s*\}\}/);
assert.match(checkoutSrc, /const CHECKOUT_BASE_URL = "https:\/\/www\.restamp\.in";/);
assert.doesNotMatch(checkoutSrc, /baseUrl:\s*checkout\.transaction_url/);
assert.match(checkoutSrc, /onShouldStartLoadWithRequest=\{handleShouldStartLoad\}/);
assert.match(checkoutSrc, /onNavigationStateChange=\{handleNavigationStateChange\}/);
assert.match(checkoutSrc, /classifyCheckoutNavigation/);
assert.match(checkoutSrc, /originWhitelist=\{\["\*"\]\}/);
assert.match(checkoutSrc, /thirdPartyCookiesEnabled/);
assert.match(checkoutSrc, /sharedCookiesEnabled/);
assert.match(checkoutSrc, /setSupportMultipleWindows=\{false\}/);
assert.match(checkoutSrc, /onHttpError=/);
assert.match(checkoutSrc, /Linking\.openURL/);
assert.match(checkoutSrc, /"Cancel payment\?"/);
assert.match(checkoutSrc, /hardwareBackPress/);
assert.match(checkoutSrc, /addListener\("beforeRemove"/);
assert.match(checkoutSrc, /cancelled: true/);
assert.match(checkoutSrc, /checkout\?\.plan\?\.name/);
assert.match(checkoutSrc, /submitWebCCAvenueForm/);
assert.match(checkoutSrc, /buildCCAvenueAutoPostHtml/);
assert.doesNotMatch(checkoutSrc, /working_key|WORKING_KEY|CCAVENUE_WORKING_KEY/);

// 7. Result screen handles SUCCESS, FAILED, CANCELLED, ABORTED, pending refresh, AppState resume,
//    stale response protection, Android hardware back, loop-free Back to Plans, 401, network retry, app reopen
const resultSrc = read("src/features/owner/screens/CCAvenueResultScreen.js");
assert.match(resultSrc, /fetchCCAvenuePaymentStatus/);
assert.match(resultSrc, /classifyCCAvenueStatus/);
assert.match(resultSrc, /resolveCCAvenueExitNavigation/);
assert.match(resultSrc, /AppState\.addEventListener/);
assert.match(resultSrc, /BackHandler\.addEventListener\("hardwareBackPress"/);
assert.match(resultSrc, /StackActions\.pop/);
assert.match(resultSrc, /requestSeqRef/);
assert.match(resultSrc, /err\?\.status === 400 && ref && orderId/);
assert.match(resultSrc, /err\?\.status === 401/);
assert.match(resultSrc, /statusInfo\.phase === "success"/);
assert.match(resultSrc, /statusInfo\.phase === "failed"/);
assert.match(resultSrc, /phase === "pending"/);
assert.match(resultSrc, /Payment Cancelled/);
assert.match(resultSrc, /Payment Failed/);
assert.match(resultSrc, /your plan has not been activated/i);
assert.match(resultSrc, /Refresh Status/);
assert.match(resultSrc, /Retry Verification/);
assert.match(resultSrc, /Back to Plans/);
assert.match(resultSrc, /auth\?\.refreshMe/);
assert.match(resultSrc, /refreshPlans/);
assert.match(resultSrc, /reloadPlanAndCoverage/);
assert.match(resultSrc, /loadPendingCCAvenueCheckout/);
assert.match(resultSrc, /refreshBuyerPurchaseState/);
assert.match(resultSrc, /fetchDealerPlan/);
assert.match(resultSrc, /nextCCAvenuePollDelayMs/);
assert.match(resultSrc, /inferCCAvenueKindFromPlanCode/);
assert.match(resultSrc, /OwnerPaymentSuccess/);
assert.doesNotMatch(resultSrc, /navigation\.navigate\(["']OwnerPlans["']\)/);
assert.doesNotMatch(resultSrc, /working_key|WORKING_KEY|CCAVENUE_WORKING_KEY/);
const successSrc = read("src/features/owner/screens/OwnerPaymentSuccessScreen.js");
assert.match(successSrc, /BackHandler\.addEventListener\("hardwareBackPress"/);

// 7b. Backend status classification: SUCCESS vs CANCELLED / ABORTED / FAILED vs INITIATED / PENDING / AWAITED
assert.deepEqual(
  classifyCCAvenueStatus({ status: "SUCCESS", gateway_status: "SUCCESS", activated: true }),
  {
    phase: "success",
    terminal: true,
    isSuccess: true,
    isCancelled: false,
    isPending: false,
    normalizedStatus: "SUCCESS",
    gatewayStatus: "SUCCESS",
  }
);
for (const cancelledStatus of ["CANCELLED", "CANCELED", "ABORTED", "AUTO-CANCELLED"]) {
  const res = classifyCCAvenueStatus({ status: cancelledStatus, activated: false });
  assert.equal(res.phase, "failed", cancelledStatus);
  assert.equal(res.terminal, true, cancelledStatus);
  assert.equal(res.isCancelled, true, cancelledStatus);
  assert.equal(res.isSuccess, false, cancelledStatus);
}
for (const gw of ["CANCELLED", "ABORTED"]) {
  const res = classifyCCAvenueStatus({ status: "FAILED", gateway_status: gw, activated: false });
  assert.equal(res.phase, "failed", gw);
  assert.equal(res.isCancelled, true, gw);
  assert.equal(res.gatewayStatus, gw, gw);
}
assert.deepEqual(
  classifyCCAvenueStatus({ status: "FAILED", gateway_status: "FAILED", activated: false }, { userCancelled: true }),
  {
    phase: "failed",
    terminal: true,
    isSuccess: false,
    isCancelled: true,
    isPending: false,
    normalizedStatus: "FAILED",
    gatewayStatus: "FAILED",
  }
);
assert.deepEqual(
  classifyCCAvenueStatus({ status: "FAILED", activated: false }, { userCancelled: false }),
  {
    phase: "failed",
    terminal: true,
    isSuccess: false,
    isCancelled: false,
    isPending: false,
    normalizedStatus: "FAILED",
    gatewayStatus: "FAILED",
  }
);
for (const pendingStatus of ["INITIATED", "PENDING", "AWAITED"]) {
  const res = classifyCCAvenueStatus({ status: "INITIATED", gateway_status: pendingStatus, activated: false });
  assert.equal(res.phase, "pending", pendingStatus);
  assert.equal(res.terminal, false, pendingStatus);
  assert.equal(res.isSuccess, false, pendingStatus);
  assert.equal(res.gatewayStatus, pendingStatus, pendingStatus);
}
// Redirect/client flags never grant success; even unknown payload stays non-success
assert.equal(classifyCCAvenueStatus({ status: "UNKNOWN_GATEWAY_STATE", activated: true }).isSuccess, false);

// Controlled cancellation poll backoff stops quickly (~14s) and returns null
assert.deepEqual(
  [0, 1, 2, 3].map((i) => nextCCAvenuePollDelayMs(i, { cancelled: true })),
  [2000, 4000, 8000, null]
);

// 7c. Navigation stack cleanup (eliminates Back to Plans <-> Payment Status loop)
// Confirm Plan -> CCAvenueCheckout (replaced by CCAvenueResult) -> Back to Plans
assert.deepEqual(
  resolveCCAvenueExitNavigation({
    routes: [
      { name: "MainTabs" },
      { name: "RolePlans", params: { lockedTab: "owner" } },
      { name: "OwnerPlanConfirm" },
      { name: "CCAvenueResult" },
    ],
  }),
  { type: "POP", count: 2, targetRoute: "RolePlans" }
);
assert.deepEqual(
  resolveCCAvenueExitNavigation({
    routes: [
      { name: "MainTabs", state: { index: 4, routes: [{ name: "Home" }, { name: "Search" }, { name: "Activity" }, { name: "Profile" }, { name: "Menu" }] } },
      { name: "OwnerPlanConfirm" },
      { name: "CCAvenueResult" },
    ],
  }),
  { type: "POP", count: 2, targetRoute: "MainTabs" }
);
assert.deepEqual(
  resolveCCAvenueExitNavigation(
    {
      routes: [
        { name: "OwnerNavigator" },
        { name: "CCAvenueResult" },
      ],
    },
    { kind: "owner" }
  ),
  {
    type: "RESET",
    index: 1,
    routes: [
      { name: "OwnerNavigator" },
      { name: "RolePlans", params: { lockedTab: "owner" } },
    ],
  }
);
assert.deepEqual(
  resolveCCAvenueExitNavigation(
    { routes: [{ name: "CCAvenueResult" }] },
    { kind: "dealer" }
  ),
  {
    type: "RESET",
    index: 0,
    routes: [{ name: "RolePlans", params: { lockedTab: "dealer" } }],
  }
);
assert.deepEqual(
  resolveCCAvenueExitNavigation(
    {
      routes: [
        { name: "RolePlans" },
        { name: "OwnerPlanConfirm" },
        { name: "CCAvenueResult" },
      ],
    },
    { kind: "owner", forRetryPayment: true }
  ),
  { type: "GO_BACK" }
);
assert.deepEqual(
  resolveCCAvenueExitNavigation(
    { routes: [{ name: "CCAvenueResult" }] },
    { kind: "owner", forRetryPayment: true }
  ),
  {
    type: "RESET",
    index: 0,
    routes: [{ name: "RolePlans", params: { lockedTab: "owner" } }],
  }
);

// 7d. Stale transaction prevention when starting a new plan checkout after cancel or plan change
{
  const now = 1_700_000_000_000;
  const pendingOwnerSuper = {
    order_id: "RST_OLD_1",
    kind: "owner",
    plan: "RESTAMP_OWNER_SUPER",
    groupIds: [],
    savedAt: now - 30_000,
  };
  assert.equal(
    shouldOfferPendingCheckoutResume(pendingOwnerSuper, { kind: "owner", code: "owner-super" }, now),
    true
  );
  // Picking another plan must NOT resurface the old transaction
  assert.equal(
    shouldOfferPendingCheckoutResume(pendingOwnerSuper, { kind: "owner", code: "owner-silver" }, now),
    false
  );
  assert.equal(
    shouldOfferPendingCheckoutResume(pendingOwnerSuper, { kind: "dealer", groupIds: [12], durationDays: 30 }, now),
    false
  );
  // Different Dealer PIN groups or durations start a fresh order
  const pendingDealer = {
    order_id: "RST_DEALER_1",
    kind: "dealer",
    plan: "RESTAMP_AGENT_PIN_30",
    groupIds: [10, 20],
    durationDays: 30,
    savedAt: now - 30_000,
  };
  assert.equal(
    shouldOfferPendingCheckoutResume(pendingDealer, { kind: "dealer", groupIds: [20, 10], durationDays: 30 }, now),
    true
  );
  assert.equal(
    shouldOfferPendingCheckoutResume(pendingDealer, { kind: "dealer", groupIds: [10, 30], durationDays: 30 }, now),
    false
  );
  assert.equal(
    shouldOfferPendingCheckoutResume(pendingDealer, { kind: "dealer", groupIds: [10, 20], durationDays: 60 }, now),
    false
  );
}

// 8. OwnerPlanConfirmScreen launches CCAvenue directly (no Payment Method screen) across Buyer, Owner, Dealer PIN
assert.equal(fs.existsSync(path.join(root, "src/features/owner/screens/OwnerPaymentScreen.js")), false, "OwnerPaymentScreen must be removed");
assert.equal(fs.existsSync(path.join(root, "src/features/dealerArea/screens/DealerAreaPaymentScreen.js")), false, "DealerAreaPaymentScreen must be removed");
assert.doesNotMatch(navSrc, /name="OwnerPayment"/);

const confirmPaySrc = read("src/features/owner/screens/OwnerPlanConfirmScreen.js");
assert.match(confirmPaySrc, /prepareDirectCCAvenueCheckoutParams/);
assert.match(confirmPaySrc, /shouldOfferPendingCheckoutResume/);
assert.match(confirmPaySrc, /if \(isSubmitting \|\| payInFlightRef\.current\) return;/);
assert.match(confirmPaySrc, /createCCAvenueCheckout\(/);
assert.match(confirmPaySrc, /savePendingCCAvenueCheckout\(/);
assert.match(confirmPaySrc, /navigation\.navigate\("CCAvenueCheckout"/);
assert.doesNotMatch(confirmPaySrc, /navigation\.navigate\(["']OwnerPayment["']/);
assert.doesNotMatch(confirmPaySrc, /cardCvv|cardExpiry|cardNumber|Add Payment Method/);
assert.doesNotMatch(confirmPaySrc, /Promo Code|Promo-code|handleApplyCoupon|couponCode|couponApplied/);
assert.match(confirmPaySrc, /Proceed to Payment/);
assert.match(confirmPaySrc, /Payment in progress/);
assert.match(confirmPaySrc, /checkoutRequest,/);

// DealerAreaPlanConfirmScreen launches CCAvenue directly (never redirects back to RolePlans) and has zero promo codes
const dealerConfirmSrc = read("src/features/dealerArea/screens/DealerAreaPlanConfirmScreen.js");
assert.match(dealerConfirmSrc, /prepareDirectCCAvenueCheckoutParams/);
assert.match(dealerConfirmSrc, /createCCAvenueCheckout\(/);
assert.match(dealerConfirmSrc, /navigation\.navigate\("CCAvenueCheckout"/);
assert.doesNotMatch(dealerConfirmSrc, /navigation\.navigate\(["']RolePlans["']/);
assert.doesNotMatch(dealerConfirmSrc, /navigation\.navigate\(["']AgentPayment["']/);
assert.doesNotMatch(dealerConfirmSrc, /Promo Code|Promo-code|handleApplyCoupon|couponCode|couponApplied/);

// Direct checkout param preparation validates plans cleanly and relies on backend amount
{
  const ownerPrep = prepareDirectCCAvenueCheckoutParams({
    plan: { id: "owner-super", name: "Super Plan", validity: "45 Days", listingLimit: 3 },
    totalAmount: 999,
    formattedAmount: "₹999",
  });
  assert.equal(ownerPrep.kind, "owner");
  assert.equal(ownerPrep.checkoutRequest.code, "owner-super");
  assert.equal(
    ownerPrep.buildPendingMeta({ order_id: "ORD_O1", amount_paise: 99900 }).formattedAmount,
    "₹999"
  );

  const buyerPrep = prepareDirectCCAvenueCheckoutParams({
    plan: { id: "RESTAMP_BUYER_PLUS", code: "RESTAMP_BUYER_PLUS", kind: "buyer", name: "Buyer Plus", credits: 25 },
    totalAmount: 1499,
    formattedAmount: "₹1,499",
  });
  assert.equal(buyerPrep.kind, "buyer");
  assert.equal(buyerPrep.checkoutRequest.code, "RESTAMP_BUYER_PLUS");

  const dealerPrep = prepareDirectCCAvenueCheckoutParams({
    plan: { kind: "dealer", code: "RESTAMP_AGENT_PIN_60", name: "Dealer PIN Pack", groupIds: [7, 8], durationDays: 60 },
    totalAmount: 598,
    formattedAmount: "₹598",
  });
  assert.equal(dealerPrep.kind, "dealer");
  assert.deepEqual(dealerPrep.checkoutRequest.groupIds, [7, 8]);
  assert.equal(dealerPrep.checkoutRequest.durationDays, 60);
  assert.equal(
    dealerPrep.buildPendingStorageRecord({ order_id: "ORD_D1", payment_id: 99 }).order_id,
    "ORD_D1"
  );

  // Dealer Area / Locality confirmation payload also prepares valid CCAvenue checkout params
  const dealerAreaPrep = prepareDirectCCAvenueCheckoutParams({
    plan: { id: "agent-pro", kind: "dealer", name: "Dealer Pro Plan", locationLimit: 10 },
    localities: ["Adyar", "Velachery"],
    totalAmount: 6999,
    formattedAmount: "₹6,999",
  });
  assert.equal(dealerAreaPrep.kind, "dealer");
  assert.equal(dealerAreaPrep.checkoutRequest.code, "agent-pro");
  assert.deepEqual(dealerAreaPrep.checkoutRequest.localities, ["Adyar", "Velachery"]);
  assert.deepEqual(
    buildCCAvenueCheckoutPayload(dealerAreaPrep.checkoutRequest),
    {
      kind: "agent",
      code: "agent-pro",
      return_url: CCAVENUE_DEEP_LINK_URL,
      group_ids: [],
      localities: ["Adyar", "Velachery"],
    }
  );

  assert.throws(
    () => prepareDirectCCAvenueCheckoutParams({ plan: { kind: "dealer", groupIds: [], durationDays: 30 } }),
    /PIN code/i
  );
  assert.throws(
    () => prepareDirectCCAvenueCheckoutParams({ plan: { id: "owner-super" }, totalAmount: -1 }),
    /Invalid order total/i
  );
}

// Also verify CCAvenueCheckoutScreen only intercepts back when focused
assert.match(checkoutSrc, /navigation\?\.isFocused/);

// 9. BuyerPlansScreen -> OwnerPlanConfirm direct checkout flow preserved
const buyerPlansSrc = read("src/features/buyer/screens/BuyerPlansScreen.js");
assert.match(buyerPlansSrc, /kind:\s*"buyer"/);
assert.match(buyerPlansSrc, /OwnerPlanConfirm/);

// 10. createCCAvenueCheckout sends flat string headers + Authorization + Idempotency-Key (never nested { auth, headers })
{
  const prevFetch = globalThis.fetch;
  const prevBase = process.env.EXPO_PUBLIC_API_BASE_URL;
  process.env.EXPO_PUBLIC_API_BASE_URL = "https://api.restamp.in";
  setAuthToken("test_jwt_token_123");
  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url, init };
    for (const [k, v] of Object.entries(init?.headers || {})) {
      assert.equal(typeof v, "string", `Header ${k} must be a string, got ${typeof v}`);
    }
    assert.equal("auth" in (init?.headers || {}), false, "headers must not contain boolean auth");
    assert.equal("headers" in (init?.headers || {}), false, "headers must not contain nested headers object");
    return new Response(
      JSON.stringify({
        payment_id: 42,
        provider: "cca_avenue",
        transaction_url: "https://secure.ccavenue.com/transaction/transaction.do?command=initiateTransaction",
        access_code: "AVTEST123",
        enc_request: "deadbeef",
        order_id: "RST_42_TEST",
        amount_paise: 99900,
        currency: "INR",
        plan: { code: "RESTAMP_OWNER_SUPER", name: "Owner Super" },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };
  try {
    const res = await createCCAvenueCheckout({
      kind: "owner",
      code: "owner-super",
      idempotencyKey: "idem-key-1",
    });
    assert.equal(res.order_id, "RST_42_TEST");
    assert.equal(captured.url, "https://api.restamp.in/payments/cca-avenue/checkout");
    assert.equal(captured.init.method, "POST");
    assert.equal(captured.init.headers.Authorization, "Bearer test_jwt_token_123");
    assert.equal(captured.init.headers["Idempotency-Key"], "idem-key-1");
    assert.ok(captured.init.headers["X-Request-Id"]?.startsWith("ccav_"));
  } finally {
    globalThis.fetch = prevFetch;
    setAuthToken(null);
    if (prevBase === undefined) delete process.env.EXPO_PUBLIC_API_BASE_URL;
    else process.env.EXPO_PUBLIC_API_BASE_URL = prevBase;
  }
}

// 11. Incomplete gateway payload throws ApiError("gateway", 502) and formats cleanly
{
  const prevFetch = globalThis.fetch;
  const prevBase = process.env.EXPO_PUBLIC_API_BASE_URL;
  process.env.EXPO_PUBLIC_API_BASE_URL = "https://api.restamp.in";
  setAuthToken("test_jwt_token_123");
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ payment_id: 43, order_id: "RST_43", transaction_url: "" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  try {
    await assert.rejects(
      () => createCCAvenueCheckout({ kind: "buyer", code: "RESTAMP_BUYER_PLUS" }),
      (err) => err instanceof ApiError && err.kind === "gateway" && err.status === 502
    );
  } finally {
    globalThis.fetch = prevFetch;
    setAuthToken(null);
    if (prevBase === undefined) delete process.env.EXPO_PUBLIC_API_BASE_URL;
    else process.env.EXPO_PUBLIC_API_BASE_URL = prevBase;
  }
}

// 12. Error formatter distinguishes offline, auth, validation, server, and gateway errors
assert.match(formatCCAvenueCheckoutError(new ApiError("offline", 0)), /Unable to connect to Restamp server/);
assert.match(formatCCAvenueCheckoutError(new ApiError("timeout", 0)), /Unable to connect to Restamp server/);
assert.equal(formatCCAvenueCheckoutError(new ApiError("login", 401)), "Please log in again.");
assert.equal(
  formatCCAvenueCheckoutError(new ApiError("validation", 422, "Invalid PIN group")),
  "Invalid PIN group"
);
assert.equal(
  formatCCAvenueCheckoutError(new ApiError("validation", 400)),
  "Checkout request could not be processed."
);
assert.equal(
  formatCCAvenueCheckoutError(new ApiError("retry", 500)),
  "Payment initiation failed. Please try again."
);
assert.equal(
  formatCCAvenueCheckoutError(new ApiError("gateway", 502)),
  "Unable to open payment gateway. Please try again."
);

// 13. Live-contract fetchCCAvenuePaymentStatus + pending recovery + cancel -> new order flow
{
  const prevFetch = globalThis.fetch;
  const prevBase = process.env.EXPO_PUBLIC_API_BASE_URL;
  process.env.EXPO_PUBLIC_API_BASE_URL = "https://api.restamp.in";
  setAuthToken("test_jwt_token_123");
  try {
    // Scenario B: Cancelled / Aborted immediately transitions terminal & clears pending
    await savePendingCCAvenueCheckout({
      order_id: "RST_CANCEL_1",
      payment_id: 101,
      role: "owner",
      kind: "owner",
      plan: "RESTAMP_OWNER_SUPER",
    });
    globalThis.fetch = async (url) => {
      assert.match(url, /^https:\/\/api\.restamp\.in\/payments\/cca-avenue\/status\?/);
      return new Response(
        JSON.stringify({
          payment_id: 101,
          order_id: "RST_CANCEL_1",
          status: "CANCELLED",
          activated: false,
          amount_paise: 99900,
          currency: "INR",
          plan_code: "RESTAMP_OWNER_SUPER",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };
    const cancelStatus = await fetchCCAvenuePaymentStatus({ orderId: "RST_CANCEL_1" });
    const cancelInfo = classifyCCAvenueStatus(cancelStatus);
    assert.equal(cancelInfo.phase, "failed");
    assert.equal(cancelInfo.isCancelled, true);
    assert.equal(cancelInfo.terminal, true);
    await clearPendingCCAvenueCheckout();
    assert.equal(await loadPendingCCAvenueCheckout(), null);

    // Scenario F & J: New checkout starts cleanly with new order ID & succeeds only for new plan
    globalThis.fetch = async (url) => {
      if (url.endsWith("/payments/cca-avenue/checkout")) {
        return new Response(
          JSON.stringify({
            payment_id: 102,
            provider: "cca_avenue",
            transaction_url: "https://secure.ccavenue.com/transaction/transaction.do?command=initiateTransaction",
            access_code: "AVTEST123",
            enc_request: "beef02",
            order_id: "RST_NEW_2",
            amount_paise: 29900,
            currency: "INR",
            plan: { code: "RESTAMP_AGENT_PIN_60", name: "Dealer 60 Days" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          payment_id: 102,
          order_id: "RST_NEW_2",
          status: "SUCCESS",
          activated: true,
          transaction_id: "CCA_TXN_2",
          amount_paise: 29900,
          currency: "INR",
          plan_code: "RESTAMP_AGENT_PIN_60",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };
    const nextCheckout = await createCCAvenueCheckout({
      kind: "dealer",
      groupIds: [5],
      durationDays: 60,
    });
    assert.equal(nextCheckout.order_id, "RST_NEW_2");
    assert.notEqual(nextCheckout.order_id, "RST_CANCEL_1");
    await savePendingCCAvenueCheckout({
      order_id: nextCheckout.order_id,
      payment_id: nextCheckout.payment_id,
      role: "dealer",
      kind: "dealer",
      plan: nextCheckout.plan.code,
      groupIds: [5],
      durationDays: 60,
    });
    const successStatus = await fetchCCAvenuePaymentStatus({ orderId: "RST_NEW_2" });
    const successInfo = classifyCCAvenueStatus(successStatus);
    assert.equal(successInfo.phase, "success");
    assert.equal(successInfo.isSuccess, true);
    assert.equal(inferCCAvenueKindFromPlanCode(successStatus.plan_code), "dealer");
    await clearPendingCCAvenueCheckout();

    // Scenario I: Network error throws ApiError("offline") cleanly without modifying state
    globalThis.fetch = async () => {
      throw new TypeError("Network request failed");
    };
    await assert.rejects(
      () => fetchCCAvenuePaymentStatus({ orderId: "RST_NEW_2" }),
      (err) => err instanceof ApiError && err.kind === "offline"
    );
  } finally {
    globalThis.fetch = prevFetch;
    setAuthToken(null);
    if (prevBase === undefined) delete process.env.EXPO_PUBLIC_API_BASE_URL;
    else process.env.EXPO_PUBLIC_API_BASE_URL = prevBase;
    await clearPendingCCAvenueCheckout();
  }
}

console.log("ccavenue-android.test.mjs: all assertions passed");
