// Regression tests for the dual-role (BUYER + OWNER) Restamp mobile architecture:
// - Automatic dual-role registration without role picker
// - Sliding HomeModeTabs (Animated thumb, useRef tap guard, busy a11y, rollback)
// - Server-confirmed role-switch unification (entitledRoles over visitedRoles)
// - Independent Buyer & Owner subscription parsing + honest empty baseline
// - Live Buyer credit emission on contact reveal
// - Owner posting allowance display, refresh after publish, and HTTP 402 handling
// - Server-backed PaymentHistoryScreen (Buyer + Owner + Dealer) & CCAvenue copy
// - Dual-plan display on ProfileScreen, OwnerProfileScreen, ActiveMembershipsScreen
// - Dealer/Broker gating & offline switchable_roles persistence
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stageApiClient } from "./lib/stageRoleDeps.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const readSrc = (rel) => readFileSync(join(SRC, rel), "utf8");

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

// Stage pure modules into tmp dir for runtime verification
const tmp = mkdtempSync(join(tmpdir(), "dual-role-arch-"));
stageApiClient(tmp);
writeFileSync(join(tmp, "features.js"), readSrc("shared/constants/features.js"));
writeFileSync(
  join(tmp, "authPersistenceCore.js"),
  readSrc("features/auth/authPersistenceCore.js")
);
writeFileSync(
  join(tmp, "loginRouting.js"),
  readSrc("features/auth/loginRouting.js").replace(
    /from "[^"]*constants\/features(\.js)?"/g,
    'from "./features.js"'
  )
);
writeFileSync(
  join(tmp, "subscriptions.js"),
  readSrc("shared/api/subscriptions.js").replace(/from "\.\/client\.js"/g, 'from "./client.js"')
);
writeFileSync(
  join(tmp, "dealerLocations.js"),
  "export async function fetchAgentLocationGroups() { return []; }\n"
);
writeFileSync(
  join(tmp, "dealerAreaPlans.js"),
  "export async function fetchAgentPlan() { return null; }\n"
);
writeFileSync(
  join(tmp, "payments.js"),
  readSrc("shared/api/payments.js")
    .replace(/from "\.\/client\.js"/g, 'from "./client.js"')
    .replace(/from "\.\.\/\.\.\/config\/api\.js"/g, 'from "./apiConfig.js"')
);
writeFileSync(
  join(tmp, "apiConfig.js"),
  "export const API_BASE_URL = 'https://api.test';\nexport const API_CONFIG = { valid: true, isProduction: false };\nexport const isLocalHostUrl = () => false;\nexport const isPrivateLanUrl = () => false;\n"
);
writeFileSync(
  join(tmp, "ownerPlans.js"),
  readSrc("shared/api/ownerPlans.js")
    .replace(/from "\.\/client\.js"/g, 'from "./client.js"')
    .replace(/from "\.\/dealerLocations\.js"/g, 'from "./dealerLocations.js"')
    .replace(/from "\.\/subscriptions\.js"/g, 'from "./subscriptions.js"')
    .replace(/from "\.\/dealerAreaPlans\.js"/g, 'from "./dealerAreaPlans.js"')
    .replace(/from "\.\/payments\.js"/g, 'from "./payments.js"')
);
writeFileSync(
  join(tmp, "buyerMode.js"),
  `export async function withBuyerMode(fn) { return fn(); }\n`
);
writeFileSync(
  join(tmp, "contact.js"),
  readSrc("shared/api/contact.js")
    .replace(/from "\.\/client\.js"/g, 'from "./client.js"')
    .replace(/from "\.\.\/\.\.\/features\/buyer\/api\/buyerMode\.js"/g, 'from "./buyerMode.js"')
);

const imp = (f) => import(pathToFileURL(join(tmp, f)).href);
const persistMod = await imp("authPersistenceCore.js");
const routingMod = await imp("loginRouting.js");
const ownerPlansMod = await imp("ownerPlans.js");
const paymentsMod = await imp("payments.js");
const contactMod = await imp("contact.js");
const clientMod = await imp("client.js");

// 1. Offline session persistence retains switchable_roles & pending_role
{
  const store = new Map();
  const adapter = {
    async getItem(k) { return store.has(k) ? store.get(k) : null; },
    async setItem(k, v) { store.set(k, String(v)); },
    async removeItem(k) { store.delete(k); },
  };
  const persistence = persistMod.createAuthPersistence(async () => adapter);
  await persistence.saveSession({
    accessToken: "tok",
    refreshToken: "rt",
    user: {
      id: 7,
      role: "BUYER",
      pending_role: null,
      available_roles: ["BUYER", "OWNER"],
      capabilities: {
        owner: true,
        dealer: false,
        available_roles: ["BUYER", "OWNER"],
        switchable_roles: ["BUYER", "OWNER"],
        pending_role: null,
      },
    },
  });
  const loaded = await persistence.loadSession();
  check(
    "P1 offline compact user preserves switchable_roles and available_roles",
    JSON.stringify(loaded?.meta?.user?.capabilities?.switchable_roles) === '["BUYER","OWNER"]' &&
      JSON.stringify(loaded?.meta?.user?.available_roles) === '["BUYER","OWNER"]'
  );
}

// 2. planRoleSwitchExecution prefers entitledRoles over falsy visitedRoles
{
  const plan = routingMod.planRoleSwitchExecution({
    selectedRole: "OWNER",
    currentRole: "BUYER",
    availableRoles: ["BUYER", "OWNER"],
    visitedRoles: {},
    entitledRoles: ["BUYER", "OWNER"],
  });
  check(
    "R1 entitled Owner with unvisited local cache goes directly to OwnerNavigator Dashboard",
    plan.action === "switch" &&
      plan.resetState.routes[0].name === "OwnerNavigator" &&
      plan.resetState.routes[0].params?.screen === "Dashboard"
  );
}

// 3. Independent BUYER & OWNER parsing from GET /subscriptions/me
{
  const sampleMe = {
    subscriptions: {
      BUYER: {
        subscription: {
          status: "ACTIVE",
          start_date: "2026-01-01T00:00:00Z",
          end_date: "2099-01-01T00:00:00Z",
          plan: { code: "RESTAMP_BUYER_FREE", name: "Free Plan", lead_limit: 3, price_paise: 0, is_free: true },
        },
      },
      OWNER: {
        subscription: {
          status: "ACTIVE",
          start_date: "2026-01-01T00:00:00Z",
          end_date: "2099-01-01T00:00:00Z",
          plan: { code: "RESTAMP_OWNER_FREE", name: "Owner Free", listing_limit: 3, duration_days: 365 },
        },
        usage: { listings_used: 1, listing_limit: 3, listings_remaining: 2 },
      },
    },
  };
  const buyer = ownerPlansMod.parseBuyerPlanFromSubscriptions(sampleMe);
  const owner = ownerPlansMod.parseOwnerPlanFromSubscriptions(sampleMe);
  const usage = ownerPlansMod.parseOwnerUsageFromSubscriptions({
    subscriptions: { OWNER: { subscription: null, usage: { listings_used: 2, listing_limit: 3, listings_remaining: 1 } } },
  });
  check(
    "S1 parseBuyerPlanFromSubscriptions extracts BUYER plan independently",
    buyer?.active === true && buyer.plan_code === "RESTAMP_BUYER_FREE" && buyer.is_free === true
  );
  check(
    "S2 parseOwnerPlanFromSubscriptions extracts OWNER usage independently",
    owner?.plan_code === "RESTAMP_OWNER_FREE" && owner.listings_used === 1 && owner.listings_remaining === 2
  );
  check(
    "S3 parseOwnerUsageFromSubscriptions preserves usage even when subscription is null",
    usage?.listings_used === 2 && usage.listing_limit === 3 && usage.listings_remaining === 1
  );
}

// 4. contact.js emits live credit updates on revealContact
{
  const origFetch = globalThis.fetch;
  clientMod.setAuthToken("buyer-tok");
  let received = null;
  const unsub = contactMod.subscribeContactCredits((p) => { received = p; });
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        phone: "9876543210",
        owner_name: "Asha",
        own_listing: false,
        posted_as: "OWNER",
        free_unlocks_remaining: 2,
        credit_balance: 5,
        unlock_status: "FREE_UNLOCK",
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  try {
    const res = await contactMod.revealContact(101);
    check(
      "C1 revealContact keeps and emits free_unlocks_remaining & credit_balance",
      res?.freeUnlocksRemaining === 2 &&
        res?.creditBalance === 5 &&
        received?.free_unlocks_remaining === 2 &&
        received?.credit_balance === 5
    );
  } finally {
    unsub();
    clientMod.setAuthToken(null);
    globalThis.fetch = origFetch;
  }
}

// 5. payments.js builds role-scoped history/invoice paths cleanly
{
  check(
    "PAY1 buildPaymentInvoiceDownloadPath scopes BUYER and OWNER correctly",
    paymentsMod.buildPaymentInvoiceDownloadPath(42, "buyer") === "/payments/42/invoice/download?role=BUYER" &&
      paymentsMod.buildPaymentInvoiceDownloadPath(42, "owner") === "/payments/42/invoice/download?role=OWNER"
  );
}

// 6. Source wiring checks across updated screens
const loginSrc = readSrc("features/auth/screens/LoginScreen.js");
const authCtxSrc = readSrc("features/auth/context/AuthContext.js");
const homeModeSrc = readSrc("shared/components/HomeModeTabs.js");
const ownerCtxSrc = readSrc("features/owner/context/OwnerContext.js");
const ownerDashSrc = readSrc("features/owner/screens/OwnerDashboardScreen.js");
const addPropSrc = readSrc("features/owner/screens/OwnerAddPropertyScreen.js");
const payHistSrc = readSrc("features/owner/screens/PaymentHistoryScreen.js");
const paySuccSrc = readSrc("features/owner/screens/OwnerPaymentSuccessScreen.js");
const payInvSrc = readSrc("shared/components/PaymentInvoice.js");
const profSrc = readSrc("features/buyer/screens/ProfileScreen.js");
const ownerProfSrc = readSrc("features/owner/screens/OwnerProfileScreen.js");
const activeMemSrc = readSrc("features/buyer/screens/ActiveMembershipsScreen.js");
const menuSrc = readSrc("features/buyer/screens/MenuScreen.js");
const planConfirmSrc = readSrc("features/owner/screens/OwnerPlanConfirmScreen.js");

check(
  "W1 LoginScreen removes registration role picker and dead step 4",
  !loginSrc.includes("What brings you to RESTAMP?") &&
    !loginSrc.includes("needs Owner Plan") &&
    !loginSrc.includes("step === 4")
);
check(
  "W2 AuthContext uses backend owner/dealer capabilities instead of stale has_owner_plan",
  !authCtxSrc.includes("has_owner_plan") &&
    !authCtxSrc.includes("has_dealer_plan") &&
    authCtxSrc.includes("u.capabilities?.owner === true")
);
check(
  "W3 HomeModeTabs retains sliding switch with Animated thumb, useRef guard, busy a11y, entitlement check",
  homeModeSrc.includes("Animated.spring") &&
    homeModeSrc.includes("switchingRef") &&
    homeModeSrc.includes("ActivityIndicator") &&
    homeModeSrc.includes("busy: isBusy") &&
    homeModeSrc.includes("Find a Property") &&
    homeModeSrc.includes("My Properties")
);
check(
  "W4 OwnerContext removes fake active limit-5 fallback and DEALER_PLANS_LIST reference",
  !ownerCtxSrc.includes("DEALER_PLANS_LIST") &&
    !ownerCtxSrc.includes("listingLimit: 5") &&
    ownerCtxSrc.includes("parseBuyerPlanFromSubscriptions") &&
    ownerCtxSrc.includes("subscribeContactCredits")
);
check(
  "W5 OwnerDashboardScreen shows real status, remaining posts, and refreshes on focus",
  !ownerDashSrc.includes("listingLimit ?? 5") &&
    ownerDashSrc.includes("Property Posts") &&
    ownerDashSrc.includes("refreshPlans?.()")
);
check(
  "W6 OwnerAddPropertyScreen handles HTTP 402, refreshes allowance, and removes hardcoded 5",
  !addPropSrc.includes("listingLimit || 5") &&
    addPropSrc.includes("err?.status === 402") &&
    addPropSrc.includes("OWNER_PLAN_LIMIT")
);
check(
  "W7 PaymentHistoryScreen uses backend history/invoice APIs with Buyer/Owner support and no simulated text",
  payHistSrc.includes("fetchPaymentHistory") &&
    payHistSrc.includes("fetchPaymentInvoice") &&
    payHistSrc.includes('"buyer"') &&
    !payHistSrc.includes("Simulated payment")
);
check(
  "W8 OwnerPaymentSuccessScreen and PaymentInvoice remove Razorpay/simulated copy",
  !paySuccSrc.includes("Verified Razorpay payment") &&
    !paySuccSrc.includes("test/manual activation") &&
    !payInvSrc.includes("Simulated payment")
);
check(
  "W9 ProfileScreen, OwnerProfileScreen, and ActiveMembershipsScreen show both Buyer & Owner plans",
  profSrc.includes("Owner Plan:") &&
    profSrc.includes("Buyer Plan:") &&
    profSrc.includes("Buyer Payment History") &&
    ownerProfSrc.includes("BUYER PLAN") &&
    ownerProfSrc.includes("Buyer Payment History") &&
    activeMemSrc.includes("Buyer Plan:")
);
check(
  "W10 MenuScreen honors lockedTab strictly and guards Agent/Dealer routes",
  menuSrc.includes("VERTICAL_TABS.filter((tab) => tab.id === lockedTab)") &&
    menuSrc.includes("if (!DEALER_ENABLED || !AGENT_MODULE_ENABLED) return;") &&
    planConfirmSrc.includes("enterOwnerFlow(navigation, auth")
);

if (failures > 0) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nall dual-role-account-architecture checks passed");
