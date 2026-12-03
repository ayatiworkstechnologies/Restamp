// Dealer PIN plan purchase through the TEMPORARY payment bypass (no Razorpay).
// Run with: node scripts/dealer-pin-bypass.test.mjs
process.env.EXPO_PUBLIC_API_BASE_URL ??= "https://api.example.invalid";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const tmp = mkdtempSync(join(tmpdir(), "dealer-pin-bypass-test-"));
cpSync(SRC, join(tmp, "src"), { recursive: true });
writeFileSync(join(tmp, "package.json"), '{"type":"module"}');
const load = (rel) => import(pathToFileURL(join(tmp, "src", rel)).href);

const payments = await load("shared/api/payments.js");
const ownerPlans = await load("shared/api/ownerPlans.js");
const client = await load("shared/api/client.js");
client.__setGetRetryDelayMs?.(0);
client.setAuthToken("jwt-dealer-bypass-test");

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log(`ok - ${name}`);
  else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}
const res = (status, body) => ({
  ok: status >= 200 && status < 300, status,
  json: async () => body, text: async () => JSON.stringify(body),
  headers: { get: () => "application/json" },
});

let bypassOn = true;
const calls = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  calls.push({ url: u, method: init.method || "GET", body: init.body ? JSON.parse(init.body) : null });
  if (u.endsWith("/payments/config")) return res(200, { provider: "none", razorpay_key_id: null, bypass_enabled: bypassOn });
  if (u.endsWith("/subscriptions/bypass/dealer-pins")) {
    return res(200, {
      has_plan: true, already_active: false, bypass: true, transaction_id: "BYPASS-9", amount_paise: 40000,
      purchase: { subscription_id: 9, duration_days: 30, pin_count: 2, unit_price_paise: 20000,
        total_price_paise: 40000, group_ids: [11, 12], pincodes: ["600008", "600009"], expires_at: "2027-01-01T00:00:00" },
    });
  }
  if (u.endsWith("/payments/checkout")) return res(503, { detail: "Online payments are not configured" });
  return res(404, { detail: "Not found" });
};

// payload never carries a price; duplicates/invalid ids dropped; key forwarded
const body = payments.buildDealerPinBypassPayload({ groupIds: [12, "11", 12, -3, "x"], durationDays: 60, idempotencyKey: "ck_1" });
check("B1 payload: ids, duration, key only (no amount)",
  JSON.stringify(body) === JSON.stringify({ group_ids: [12, 11], duration_days: 60, idempotency_key: "ck_1" }), body);
let threw = null;
try { payments.buildDealerPinBypassPayload({ groupIds: [1], durationDays: 45 }); } catch (e) { threw = e.message; }
check("B2 invalid duration rejected locally", /30 or 60/.test(threw || ""), threw);
threw = null;
try { payments.buildDealerPinBypassPayload({ groupIds: [], durationDays: 30 }); } catch (e) { threw = e.message; }
check("B3 empty selection rejected locally", /at least one/i.test(threw || ""), threw);

check("B4 backend decides bypass (true)", (await payments.isPaymentBypassEnabled()) === true);
bypassOn = false;
check("B5 backend decides bypass (false)", (await payments.isPaymentBypassEnabled()) === false);
bypassOn = true;

calls.length = 0;
const out = await ownerPlans.purchaseDealerPinsBypass({ groupIds: [11, 12], durationDays: 30, idempotencyKey: "ck_2" });
const sent = calls.find((c) => c.url.endsWith("/subscriptions/bypass/dealer-pins"));
check("B6 bypass endpoint called with POST", sent && sent.method === "POST", sent);
check("B7 never calls /payments/checkout in bypass mode", !calls.some((c) => c.url.endsWith("/payments/checkout")));
check("B8 server totals returned", out.purchase.total_price_paise === 40000 && out.purchase.pin_count === 2);

// static wiring: the screen asks the backend first and only then falls back
const screen = readFileSync(join(SRC, "features", "owner", "screens", "OwnerPaymentScreen.js"), "utf8");
const iBypass = screen.indexOf("if (await isPaymentBypassEnabled())");
const iCheckout = screen.indexOf("await createDealerPinCheckout(");
check("W1 payment screen checks backend bypass before checkout", iBypass > 0 && iCheckout > iBypass);
check("W2 bypass path returns before any checkout call",
  screen.slice(iBypass, iCheckout).includes("purchaseDealerPinsBypass(") &&
  screen.slice(iBypass, screen.indexOf("if (isDealerTestPurchaseEnabled())")).includes("return;"));
check("W3 bypass reuses the per-screen idempotency key", /idempotencyKey: idempotencyKeyRef\.current/.test(screen));
check("W4 double submission guarded", /if \(isProcessing \|\| payInFlightRef\.current\) return;/.test(screen));
check("W5 role switched to BROKER before purchase",
  screen.slice(iBypass, iBypass + 400).includes('await ensureRole(auth, "BROKER")'));

if (failures) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nall dealer bypass checks passed");
