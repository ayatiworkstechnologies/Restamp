// Verifies Mobile Owner plan screens fetch live published plans from GET /subscriptions/plans?role=OWNER
// Run with: node scripts/published-owner-plans.test.mjs
process.env.EXPO_PUBLIC_API_BASE_URL ??= "https://api.example.invalid";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const tmp = mkdtempSync(join(tmpdir(), "published-owner-plans-test-"));
cpSync(SRC, join(tmp, "src"), { recursive: true });
writeFileSync(join(tmp, "package.json"), '{"type":"module"}');
const load = (rel) => import(pathToFileURL(join(tmp, "src", rel)).href);

const { loadPublishedOwnerPlans, mapBackendOwnerPlan } = await load("features/owner/data/ownerPlans.js");
const client = await load("shared/api/client.js");
client.__setGetRetryDelayMs?.(0);

// 1. Live fetch reflects initial and updated published prices
let serverPricePaise = 99900;
let shouldFail = false;
globalThis.fetch = async (url) => {
  assert.match(String(url), /\/subscriptions\/plans\?role=OWNER$/);
  if (shouldFail) {
    return {
      ok: false,
      status: 503,
      json: async () => ({ detail: "Service unavailable" }),
      text: async () => '{"detail":"Service unavailable"}',
      headers: { get: () => "application/json" },
    };
  }
  return {
    ok: true,
    status: 200,
    json: async () => ({
      items: [
        {
          id: 7,
          code: "RESTAMP_OWNER_SUPER",
          name: "Super Plan",
          price_paise: serverPricePaise,
          mrp_paise: 199900,
          duration_days: 45,
          billing_cycle: "one_time",
          listing_limit: 3,
          recommended: false,
          features: ["Unlimited Leads", "City Limit Reach"],
        },
      ],
    }),
    text: async () => "{}",
    headers: { get: () => "application/json" },
  };
};

const first = await loadPublishedOwnerPlans();
assert.equal(first.length, 1);
assert.equal(first[0].code, "RESTAMP_OWNER_SUPER");
assert.equal(first[0].priceNumeric, 999);
assert.equal(first[0].price, "₹999");

// Simulate admin publishing a new price
serverPricePaise = 129900;
const refreshed = await loadPublishedOwnerPlans();
assert.equal(refreshed[0].priceNumeric, 1299);
assert.equal(refreshed[0].price, "₹1,299");
assert.equal(refreshed[0].originalPrice, "₹1,999");

// 2. API failure rejects rather than silently returning stale hardcoded prices
shouldFail = true;
await assert.rejects(() => loadPublishedOwnerPlans());

// 3. mapBackendOwnerPlan handles unlimited posts cleanly
const unlim = mapBackendOwnerPlan({
  code: "RESTAMP_OWNER_UNLIMITED",
  name: "Unlimited",
  price_paise: 9999900,
  listing_limit: null,
  duration_days: 180,
  recommended: true,
});
assert.equal(unlim.listingLimit, Infinity);
assert.equal(unlim.listingLimitLabel, "Unlimited");
assert.equal(unlim.isPopular, true);

// 4. MenuScreen, OwnerPlansScreen, and OwnerProfileScreen all use usePublishedOwnerPlans (not OWNER_PLANS_LIST)
for (const rel of [
  "features/buyer/screens/MenuScreen.js",
  "features/owner/screens/OwnerPlansScreen.js",
  "features/owner/screens/OwnerProfileScreen.js",
]) {
  const src = readFileSync(join(SRC, rel), "utf8");
  assert.match(src, /usePublishedOwnerPlans/);
  assert.doesNotMatch(src, /OWNER_PLANS_LIST/);
}

const hookSrc = readFileSync(join(SRC, "features/owner/hooks/usePublishedOwnerPlans.js"), "utf8");
assert.match(hookSrc, /useFocusEffect/);
assert.match(hookSrc, /loadPublishedOwnerPlans/);

console.log("published-owner-plans.test.mjs: all assertions passed");
