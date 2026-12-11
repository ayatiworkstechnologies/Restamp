import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CCAVENUE_DEEP_LINK_URL,
  buildCCAvenueAutoPostHtml,
  buildCCAvenueCheckoutPayload,
  classifyCheckoutNavigation,
  clearPendingCCAvenueCheckout,
  inferCCAvenueKindFromPlanCode,
  isCCAvenueReturnUrl,
  loadPendingCCAvenueCheckout,
  nextCCAvenuePollDelayMs,
  parseAndroidIntentUrl,
  parseCCAvenueDeepLink,
  resolveCCAvenueKind,
  resolveCCAvenuePlanCode,
  savePendingCCAvenueCheckout,
} from "../src/shared/api/ccaAvenue.js";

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

// 7. Result screen handles SUCCESS, FAILED, pending refresh, expired ref, 401, network retry, app reopen
const resultSrc = read("src/features/owner/screens/CCAvenueResultScreen.js");
assert.match(resultSrc, /fetchCCAvenuePaymentStatus/);
assert.match(resultSrc, /err\?\.status === 400 && ref && orderId/);
assert.match(resultSrc, /err\?\.status === 401/);
assert.match(resultSrc, /gatewayStatus === "SUCCESS"/);
assert.match(resultSrc, /gatewayStatus === "FAILED"/);
assert.match(resultSrc, /phase === "pending"/);
assert.match(resultSrc, /Refresh Status/);
assert.match(resultSrc, /Retry Verification/);
assert.match(resultSrc, /loadPendingCCAvenueCheckout/);
assert.match(resultSrc, /refreshBuyerPurchaseState/);
assert.match(resultSrc, /fetchDealerPlan/);
assert.match(resultSrc, /nextCCAvenuePollDelayMs/);
assert.match(resultSrc, /inferCCAvenueKindFromPlanCode/);
assert.match(resultSrc, /OwnerPaymentSuccess/);
assert.doesNotMatch(resultSrc, /working_key|WORKING_KEY|CCAVENUE_WORKING_KEY/);

// 8. OwnerPaymentScreen integrates Buyer, Owner, and Dealer PIN CCAvenue + duplicate-tap guard while preserving Razorpay
const ownerPaySrc = read("src/features/owner/screens/OwnerPaymentScreen.js");
assert.match(ownerPaySrc, /handleCCAvenuePay/);
assert.match(ownerPaySrc, /if \(isProcessing \|\| payInFlightRef\.current\) return;/);
assert.match(ownerPaySrc, /const kind = isDealer \? "dealer" : isBuyer \? "buyer" : "owner";/);
assert.match(ownerPaySrc, /createCCAvenueCheckout\(/);
assert.match(ownerPaySrc, /savePendingCCAvenueCheckout\(/);
assert.match(ownerPaySrc, /navigation\.navigate\("CCAvenueCheckout"/);
assert.match(ownerPaySrc, /primaryLabel="Pay Now"/);
assert.match(ownerPaySrc, /onPrimary=\{\(\) => handlePay\(true\)\}/);
assert.match(ownerPaySrc, /secondaryLabel="Pay via CCAvenue"/);
assert.match(ownerPaySrc, /onSecondary=\{\(\) => handleCCAvenuePay\(\)\}/);
assert.match(ownerPaySrc, /Payment in progress/);
assert.match(ownerPaySrc, /checkoutRequest,/);
assert.match(ownerPaySrc, /openRazorpayCheckout/);

// 9. BuyerPlansScreen -> OwnerPlanConfirm -> OwnerPayment flow preserved
const buyerPlansSrc = read("src/features/buyer/screens/BuyerPlansScreen.js");
assert.match(buyerPlansSrc, /kind:\s*"buyer"/);
assert.match(buyerPlansSrc, /OwnerPlanConfirm/);

console.log("ccavenue-android.test.mjs: all assertions passed");
