// Regression tests for Dealer Dashboard "Available Properties" count accuracy & state handling.
// Run with: node scripts/dealer-dashboard-count.test.mjs
process.env.EXPO_PUBLIC_API_BASE_URL ??= "https://api.example.invalid";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const src = (p) => readFileSync(join(SRC, p), "utf8");
const tmp = mkdtempSync(join(tmpdir(), "dealer-dashboard-count-test-"));
cpSync(SRC, join(tmp, "src"), { recursive: true });
writeFileSync(join(tmp, "package.json"), '{"type":"module"}');
const load = (rel) => import(pathToFileURL(join(tmp, "src", rel)).href);

const client = await load("shared/api/client.js");
const ownerPlans = await load("shared/api/ownerPlans.js");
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

// 1. formatAvailablePropertiesMetric formatting and honest loading/error states
check(
  "1. formatAvailablePropertiesMetric formats valid counts with zero padding and never turns errors into 00",
  dealerPlans.formatAvailablePropertiesMetric(0, "ready") === "00" &&
    dealerPlans.formatAvailablePropertiesMetric(6, "ready") === "06" &&
    dealerPlans.formatAvailablePropertiesMetric(14, "ready") === "14" &&
    dealerPlans.formatAvailablePropertiesMetric(125, "ready") === "125" &&
    dealerPlans.formatAvailablePropertiesMetric(null, "loading") === "…" &&
    dealerPlans.formatAvailablePropertiesMetric(6, "loading") === "06" &&
    dealerPlans.formatAvailablePropertiesMetric(0, "error") === "—" &&
    dealerPlans.formatAvailablePropertiesMetric(null, "error") === "—" &&
    dealerPlans.formatAvailablePropertiesMetric(null, "idle") === "00"
);

// 2. fetchDealerDashboard parses authoritative backend count and rejects failures
client.setAuthToken("dealer-token");
{
  global.fetch = async (url) => ({
    ok: true,
    status: 200,
    json: async () => ({
      available_property_count: 14,
      covered_location_count: 6,
      covered_localities: [],
    }),
    text: async () => "",
    headers: { get: () => "application/json" },
  });
  const dash = await ownerPlans.fetchDealerDashboard();
  check(
    "2. fetchDealerDashboard returns exact server available_property_count",
    dash.available_property_count === 14 && dash.covered_location_count === 6,
    dash
  );
}
{
  global.fetch = async () => ({
    ok: false,
    status: 500,
    json: async () => ({ detail: "Server error" }),
    text: async () => '{"detail":"Server error"}',
    headers: { get: () => "application/json" },
  });
  let threw = false;
  try {
    await ownerPlans.fetchDealerDashboard();
  } catch {
    threw = true;
  }
  check("3. fetchDealerDashboard throws on HTTP error instead of returning 00", threw);
}
{
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ covered_location_count: 6 }),
    text: async () => "{}",
    headers: { get: () => "application/json" },
  });
  let threw = false;
  try {
    await ownerPlans.fetchDealerDashboard();
  } catch {
    threw = true;
  }
  check("4. fetchDealerDashboard rejects missing available_property_count instead of returning 0", threw);
}

// 3. Source wiring checks across OwnerDashboardScreen, DealerAreaContext, DealerNavigator
const dashSrc = src("features/owner/screens/OwnerDashboardScreen.js");
const ctxSrc = src("features/dealerArea/context/DealerAreaContext.js");
const navSrc = src("features/dealer/navigation/DealerNavigator.js");

check(
  "5. OwnerDashboardScreen renders authoritative dashboard count via formatAvailablePropertiesMetric (not filtered areaProperties.length)",
  !dashSrc.includes("areaProperties.length") &&
    dashSrc.includes("formatAvailablePropertiesMetric(dashboardAvailableCount, dashboardStatus)") &&
    dashSrc.includes('ensureRole(authRef.current, "BROKER")')
);

check(
  "6. DealerAreaContext fetches GET /broker/dashboard independently of My Ads activePinFilter and preserves error status",
  ctxSrc.includes("fetchDealerDashboard()") &&
    ctxSrc.includes('setDashboardStatus("error")') &&
    ctxSrc.includes('setDashboardStatus("ready")') &&
    ctxSrc.includes("isBrokerActive")
);

check(
  "7. DealerNavigator confirms BROKER role before loading dashboard & coverage",
  navSrc.includes("confirmBrokerRole?.()") &&
    navSrc.includes("reloadPlanAndCoverage?.()") &&
    navSrc.includes("markDashboardError?.()")
);

console.log(failures ? `\n${failures} failure(s)` : "\nall dealer dashboard count checks passed");
process.exit(failures ? 1 : 0);
