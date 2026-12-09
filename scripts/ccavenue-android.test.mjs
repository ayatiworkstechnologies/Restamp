import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CCAVENUE_DEEP_LINK_URL,
  buildCCAvenueAutoPostHtml,
  buildCCAvenueCheckoutPayload,
  clearPendingCCAvenueCheckout,
  isCCAvenueReturnUrl,
  loadPendingCCAvenueCheckout,
  parseCCAvenueDeepLink,
  resolveCCAvenuePlanCode,
  savePendingCCAvenueCheckout,
} from "../src/shared/api/ccaAvenue.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

// 1. Checkout payload construction for Buyer, Owner, and Dealer PIN (never sends amount)
assert.equal(resolveCCAvenuePlanCode({ kind: "owner", code: "owner-super" }), "RESTAMP_OWNER_SUPER");
assert.equal(resolveCCAvenuePlanCode({ kind: "buyer", code: "BUYER_10" }), "BUYER_10");
assert.equal(resolveCCAvenuePlanCode({ kind: "dealer" }), "RESTAMP_AGENT_PIN");

const buyerPayload = buildCCAvenueCheckoutPayload({
  kind: "buyer",
  code: "BUYER_10",
  returnUrl: CCAVENUE_DEEP_LINK_URL,
});
assert.deepEqual(buyerPayload, {
  plan: "BUYER_10",
  return_url: "restamp://payments/cca-avenue/result",
});
assert.equal("amount" in buyerPayload, false);
assert.equal("amount_paise" in buyerPayload, false);

const ownerPayload = buildCCAvenueCheckoutPayload({
  kind: "owner",
  code: "owner-super",
});
assert.deepEqual(ownerPayload, {
  plan: "RESTAMP_OWNER_SUPER",
  return_url: "restamp://payments/cca-avenue/result",
});

const dealerPayload = buildCCAvenueCheckoutPayload({
  kind: "dealer",
  groupIds: ["PIN_560001", "PIN_560002"],
  durationDays: 60,
});
assert.deepEqual(dealerPayload, {
  plan: "RESTAMP_AGENT_PIN",
  return_url: "restamp://payments/cca-avenue/result",
  group_ids: ["PIN_560001", "PIN_560002"],
  duration_days: 60,
});
assert.throws(
  () => buildCCAvenueCheckoutPayload({ kind: "dealer", groupIds: [], durationDays: 30 }),
  /PIN group/i
);
assert.throws(
  () => buildCCAvenueCheckoutPayload({ kind: "dealer", groupIds: ["PIN_560001"], durationDays: 0 }),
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

// 3. Return URL detection & deep link parsing (ignores forged status/amount query params)
assert.equal(isCCAvenueReturnUrl("restamp://payments/cca-avenue/result?ref=abc"), true);
assert.equal(isCCAvenueReturnUrl("https://restamp.in/payments/cca-avenue/result?ref=abc"), true);
assert.equal(isCCAvenueReturnUrl("https://secure.ccavenue.com/transaction/transaction.do"), false);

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
  plan: "RESTAMP_AGENT_PIN",
  groupIds: ["PIN_560001"],
  durationDays: 30,
});
const restored = await loadPendingCCAvenueCheckout();
assert.equal(restored?.order_id, "ORD_CCAV_999");
assert.equal(restored?.kind, "dealer");
assert.deepEqual(restored?.groupIds, ["PIN_560001"]);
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
assert.match(checkoutSrc, /source=\{\{\s*html:\s*autoPostHtml,\s*baseUrl:\s*checkout\.transaction_url\s*\}\}/);
assert.match(checkoutSrc, /onShouldStartLoadWithRequest=\{handleShouldStartLoad\}/);
assert.match(checkoutSrc, /onNavigationStateChange=\{handleNavigationStateChange\}/);
assert.match(checkoutSrc, /isCCAvenueReturnUrl/);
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
assert.match(ownerPaySrc, /onSecondary=\{handleCCAvenuePay\}/);
assert.match(ownerPaySrc, /openRazorpayCheckout/);

// 9. BuyerPlansScreen -> OwnerPlanConfirm -> OwnerPayment flow preserved
const buyerPlansSrc = read("src/features/buyer/screens/BuyerPlansScreen.js");
assert.match(buyerPlansSrc, /kind:\s*"buyer"/);
assert.match(buyerPlansSrc, /OwnerPlanConfirm/);

console.log("ccavenue-android.test.mjs: all assertions passed");
