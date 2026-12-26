// CCAvenue-only Dealer PIN purchase & bypass/Razorpay rejection checks.
// Run with: node scripts/dealer-pin-bypass.test.mjs
process.env.EXPO_PUBLIC_API_BASE_URL ??= "https://api.example.invalid";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const tmp = mkdtempSync(join(tmpdir(), "dealer-pin-ccavenue-test-"));
cpSync(SRC, join(tmp, "src"), { recursive: true });
writeFileSync(join(tmp, "package.json"), '{"type":"module"}');
const load = (rel) => import(pathToFileURL(join(tmp, "src", rel)).href);

const payments = await load("shared/api/payments.js");
const ownerPlans = await load("shared/api/ownerPlans.js");
const subscriptions = await load("shared/api/subscriptions.js");
const ccaAvenue = await load("shared/api/ccaAvenue.js");
const client = await load("shared/api/client.js");
client.__setGetRetryDelayMs?.(0);
client.setAuthToken("jwt-dealer-ccavenue-test");

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log(`ok - ${name}`);
  else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}
const res = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
  headers: { get: () => "application/json" },
});

const calls = [];
let verifyOutcome = "CANCELLED";
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  calls.push({ url: u, method: init.method || "GET", body: init.body ? JSON.parse(init.body) : null });
  if (u.endsWith("/payments/config")) {
    return res(200, { provider: "ccavenue", razorpay_key_id: null, bypass_enabled: false, demo_mode: false });
  }
  if (u.endsWith("/payments/cca-avenue/checkout")) {
    return res(200, {
      payment_id: 91,
      order_id: "ORD_DEALER_91",
      provider: "cca_avenue",
      transaction_url: "https://secure.ccavenue.com/transaction/transaction.do?command=initiateTransaction",
      access_code: "AVTEST",
      enc_request: "enc_payload",
      amount_paise: 40000,
      plan: { kind: "agent", code: "RESTAMP_AGENT_PIN_30", name: "Dealer PIN Plan", price_paise: 40000, duration_days: 30 },
    });
  }
  if (u.includes("/payments/cca-avenue/status")) {
    return res(200, {
      payment_id: 91,
      order_id: "ORD_DEALER_91",
      status: verifyOutcome,
      activated: false,
      manual_review: false,
      amount_paise: 40000,
    });
  }
  if (u.endsWith("/subscriptions/bypass/dealer-pins") || u.endsWith("/subscriptions/bypass") || u.endsWith("/payments/checkout")) {
    return res(410, { detail: "Retired" });
  }
  return res(404, { detail: "Not found" });
};

// 1. Payload helper still validates duration and group_ids locally without carrying price
const body = payments.buildDealerPinBypassPayload({ groupIds: [12, "11", 12, -3, "x"], durationDays: 60, idempotencyKey: "ck_1" });
check("B1 payload: ids, duration, key only (no amount)",
  JSON.stringify(body) === JSON.stringify({ group_ids: [12, 11], duration_days: 60, idempotency_key: "ck_1" }), body);

let threw = null;
try { payments.buildDealerPinBypassPayload({ groupIds: [1], durationDays: 45 }); } catch (e) { threw = e.message; }
check("B2 invalid duration rejected locally", /30 or 60/.test(threw || ""), threw);

threw = null;
try { payments.buildDealerPinBypassPayload({ groupIds: [], durationDays: 30 }); } catch (e) { threw = e.message; }
check("B3 empty selection rejected locally", /at least one/i.test(threw || ""), threw);

// 2. Bypass and Razorpay functions are permanently disabled and never hit bypass/checkout endpoints
check("B4 isPaymentBypassEnabled is permanently false", (await payments.isPaymentBypassEnabled()) === false);

calls.length = 0;
let bypassErr = null;
try { await ownerPlans.purchaseDealerPinsBypass({ groupIds: [11, 12], durationDays: 30, idempotencyKey: "ck_2" }); } catch (e) { bypassErr = e; }
check("B5 purchaseDealerPinsBypass rejects", bypassErr instanceof Error && /removed|ccavenue/i.test(bypassErr.message), bypassErr?.message);

let planErr = null;
try { await subscriptions.activatePlan("OWNER_PRO", "OWNER", "ck_3"); } catch (e) { planErr = e; }
check("B6 activatePlan rejects", planErr instanceof Error && /removed|ccavenue/i.test(planErr.message), planErr?.message);

const razorpaySrc = readFileSync(join(SRC, "shared", "api", "razorpay.js"), "utf8");
check("B7 openRazorpayCheckout rejects with PAYMENT_GATEWAY_RETIRED",
  /export async function openRazorpayCheckout[\s\S]*?PAYMENT_GATEWAY_RETIRED/.test(razorpaySrc));

check("B8 no bypass or Razorpay endpoint called",
  !calls.some((c) => c.url.includes("/subscriptions/bypass") || c.url.endsWith("/payments/checkout")));

// 3. CCAvenue Dealer PIN checkout works and cancelled/failed verification never reports activation
calls.length = 0;
const checkout = await ccaAvenue.createCCAvenueCheckout({
  kind: "agent",
  code: "RESTAMP_AGENT_PIN_30",
  groupIds: [11, 12],
  durationDays: 30,
  idempotencyKey: "ck_cca_1",
  returnUrl: "https://api.restamp.in/payments/cca-avenue/callback",
});
check("C1 Dealer PIN checkout uses /payments/cca-avenue/checkout",
  checkout?.provider === "cca_avenue" && checkout?.payment_id === 91 &&
  calls.some((c) => c.url.endsWith("/payments/cca-avenue/checkout")));

verifyOutcome = "CANCELLED";
const cancelled = await ccaAvenue.fetchCCAvenuePaymentStatus({ orderId: "ORD_DEALER_91" });
check("C2 CANCELLED payment does not activate", cancelled.activated === false && cancelled.status === "CANCELLED");

verifyOutcome = "FAILED";
const failed = await ccaAvenue.fetchCCAvenuePaymentStatus({ orderId: "ORD_DEALER_91" });
check("C3 FAILED payment does not activate", failed.activated === false && failed.status === "FAILED");

// 4. Static wiring on OwnerPlanConfirmScreen & DealerAreaPlanConfirmScreen (direct CCAvenue checkout) and CCAvenueResultScreen
const confirmScreen = readFileSync(join(SRC, "features", "owner", "screens", "OwnerPlanConfirmScreen.js"), "utf8");
const dealerConfirmScreen = readFileSync(join(SRC, "features", "dealerArea", "screens", "DealerAreaPlanConfirmScreen.js"), "utf8");
const resultScreen = readFileSync(join(SRC, "features", "owner", "screens", "CCAvenueResultScreen.js"), "utf8");

check("W1 OwnerPlanConfirmScreen launches CCAvenue directly on Proceed to Payment (no promo codes)", /primaryLabel=\{[\s\S]*?"Proceed to Payment"[\s\S]*?\}/.test(confirmScreen) && /onPrimary=\{handleProceedToPayment\}/.test(confirmScreen) && /createCCAvenueCheckout\(/.test(confirmScreen) && /navigation\.navigate\("CCAvenueCheckout"/.test(confirmScreen) && !/Promo Code|Promo-code|handleApplyCoupon/.test(confirmScreen));
check("W2 OwnerPlanConfirmScreen double-submission guarded", /if \(isSubmitting \|\| payInFlightRef\.current\) return;/.test(confirmScreen));
check("W3 Intermediate Payment Method screens removed & DealerAreaPlanConfirmScreen launches CCAvenue directly", !existsSync(join(SRC, "features", "owner", "screens", "OwnerPaymentScreen.js")) && !existsSync(join(SRC, "features", "dealerArea", "screens", "DealerAreaPaymentScreen.js")) && /createCCAvenueCheckout\(/.test(dealerConfirmScreen) && /navigation\.navigate\("CCAvenueCheckout"/.test(dealerConfirmScreen) && !/navigation\.navigate\(["']RolePlans["']/.test(dealerConfirmScreen) && !/Promo Code|Promo-code|handleApplyCoupon/.test(dealerConfirmScreen));
check("W4 CCAvenueResultScreen gates activation on verified SUCCESS status", /fetchCCAvenuePaymentStatus/.test(resultScreen) && /classifyCCAvenueStatus/.test(resultScreen) && /statusInfo\.phase === "success"/.test(resultScreen) && /statusInfo\.phase === "failed"/.test(resultScreen));

if (failures) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nall dealer CCAvenue-only checks passed");
