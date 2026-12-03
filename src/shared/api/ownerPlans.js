/**
 * Owner (seller) and Dealer plans against the current backend.
 *
 * Owner and Dealer are MUTUALLY EXCLUSIVE account types on the backend
 * (users.poster_type; a second type is refused with 409 POSTER_TYPE_CONFLICT).
 *
 * Owner:
 *   GET  /subscriptions/me  -> subscriptions.OWNER.subscription
 *   POST /subscriptions/bypass { plan_code: RESTAMP_OWNER_* } (mode OWNER)
 *
 * Dealer (a BROKER plan with areas, priced per PIN code by admin config):
 *   GET  /broker/plan                -> { has_plan, plan_code, valid_until, localities[], ... }
 *   GET  /broker/pricing             -> { currency: "INR", items: [{ duration_days, price_per_pin_paise, ... }] }
 *   GET  /locations/agent-groups     -> areas a dealer can choose: the Agent
 *                                       Location Master, one per PIN code
 *   POST /subscriptions/bypass/dealer-pins -> TEMPORARY bypass purchase (when
 *                                       /payments/config says bypass_enabled)
 *   POST /payments/checkout          -> Razorpay order for RESTAMP_AGENT_PIN_30 / RESTAMP_AGENT_PIN_60
 *   POST /payments/verify            -> Verify signature & activate server subscription
 */
import { apiGetAuth } from "./client.js";
import { fetchAgentLocationGroups } from "./dealerLocations.js";
import { activatePlan, fetchMySubscriptions, fetchCapabilities } from "./subscriptions.js";
import { fetchAgentPlan } from "./dealerAreaPlans.js";
import {
  createDealerPinCheckout,
  verifyRazorpayPayment,
  fetchAgentPinPricing,
  subscribeDealerPinTestPlan,
  isDealerTestPurchaseEnabled,
  isPaymentBypassEnabled,
  purchaseDealerPinsBypass,
} from "./payments.js";

export {
  fetchCapabilities,
  fetchAgentPinPricing,
  createDealerPinCheckout,
  verifyRazorpayPayment,
  subscribeDealerPinTestPlan,
  isDealerTestPurchaseEnabled,
  isPaymentBypassEnabled,
  purchaseDealerPinsBypass,
};

// App card id -> backend plan code (scripts/seed_plans.py).
const OWNER_CODES = {
  "owner-super": "RESTAMP_OWNER_SUPER",
  "owner-premium": "RESTAMP_OWNER_PREMIUM",
  "owner-elite": "RESTAMP_OWNER_ELITE",
  "owner-special": "RESTAMP_OWNER_SPECIAL",
  "owner-business": "RESTAMP_OWNER_BUSINESS",
  "owner-unlimited-business": "RESTAMP_OWNER_UNLIMITED_BUSINESS",
};
const OWNER_IDS = Object.fromEntries(Object.entries(OWNER_CODES).map(([id, code]) => [code, id]));

const days = (start, end) =>
  start && end ? Math.max(1, Math.round((new Date(end) - new Date(start)) / 86400000)) : null;

/**
 * Convert an active subscription entry from /subscriptions/me -> Owner plan object, or null.
 */
export function parseOwnerPlanFromSubscriptions(me) {
  const ownerEntry = me?.subscriptions?.OWNER;
  const sub = ownerEntry?.subscription;
  if (!sub || sub.status !== "ACTIVE") return null;
  if (sub.end_date) {
    const endTs = Date.parse(String(sub.end_date));
    if (Number.isFinite(endTs) && endTs <= Date.now()) return null;
  }
  const plan = sub.plan || {};
  const limit = plan.listing_limit;
  const usage = ownerEntry?.usage || {};
  const used = typeof usage.listings_used === "number" ? usage.listings_used : 0;
  const resolvedLimit = limit == null || limit < 0 ? null : limit;
  return {
    active: true,
    plan_id: OWNER_IDS[plan.code] || plan.code,
    plan_code: plan.code,
    name: plan.name,
    listing_limit: resolvedLimit,
    listings_used: used,
    listings_remaining:
      typeof usage.listings_remaining === "number"
        ? usage.listings_remaining
        : resolvedLimit == null
        ? null
        : Math.max(0, resolvedLimit - used),
    start_date: sub.start_date,
    end_date: sub.end_date,
    duration_days: plan.duration_days || days(sub.start_date, sub.end_date),
  };
}

/**
 * The caller's active owner plan in the shape the Owner screens use
 * ({ active, plan_id, name, listing_limit, start_date, end_date,
 * duration_days }), or null (none / not logged in / error).
 */
export async function fetchOwnerPlan() {
  const me = await fetchMySubscriptions();
  return parseOwnerPlanFromSubscriptions(me);
}

/** Strict variant that rejects on API failure so callers can distinguish error vs no plan. */
export async function fetchOwnerPlanStrict() {
  const me = await apiGetAuth("/subscriptions/me");
  return {
    ownerPlan: parseOwnerPlanFromSubscriptions(me),
    subscriptionsResponse: me,
  };
}

/** Strict variant of /broker/plan that rejects on API failure. */
export async function fetchBrokerPlanStrict() {
  const data = await apiGetAuth("/broker/plan");
  if (!data || !data.has_plan) return null;
  if (data.valid_until) {
    const endTs = Date.parse(String(data.valid_until));
    if (Number.isFinite(endTs) && endTs <= Date.now()) return null;
  }
  const pricePaise = data.total_price_paise ?? data.price_paise ?? null;
  return {
    active: true,
    plan_id: data.plan_code || data.plan_id,
    plan_code: data.plan_code,
    name: data.plan_name,
    listing_limit: null,
    start_date: data.start_date,
    end_date: data.valid_until,
    duration_days: data.duration_days ?? days(data.start_date, data.valid_until),
    pin_count: typeof data.pin_count === "number" ? data.pin_count : null,
    unit_price_paise: typeof data.unit_price_paise === "number" ? data.unit_price_paise : null,
    total_price_paise: typeof data.total_price_paise === "number" ? data.total_price_paise : null,
    price_paise: typeof pricePaise === "number" ? pricePaise : null,
    transaction_id: data.transaction_id || null,
    localities: data.localities || [],
    pincodes: data.localities || [],
    group_ids: Array.isArray(data.group_ids) ? data.group_ids : [],
    is_trial: !!data.is_trial,
  };
}

/** Activate an owner plan (app id or code). Rejects on failure, including
 *  409 OWNER_PLAN_ACTIVE_WITH_CREDITS while remaining posting credits exist. */
export async function subscribeOwnerPlan(planId, idempotencyKey = null) {
  return activatePlan(OWNER_CODES[planId] || planId, "OWNER", idempotencyKey);
}

/**
 * Shared copy shown when an Owner already holds an active plan with remaining
 * posting credits and taps Choose Plan / attempts a duplicate purchase.
 */
export function formatActiveOwnerPlanMessage(remainingCredits, serverMessage = null) {
  if (typeof remainingCredits === "number" && Number.isFinite(remainingCredits)) {
    return `You already have an active Owner plan with ${remainingCredits} posting credit${
      remainingCredits === 1 ? "" : "s"
    } remaining. You can choose another plan once your current posting allowance is exhausted.`;
  }
  if (remainingCredits === null && !serverMessage) {
    return "You already have an active Owner plan with unlimited posting credits remaining.";
  }
  return (
    serverMessage ||
    "You already have an active Owner plan with posting credits remaining. You can choose another plan once your current posting allowance is exhausted."
  );
}

/**
 * The caller's active dealer plan, or null. A dealer plan is the account's
 * BROKER plan when the account is a Dealer (poster type BROKER).
 * Shape: { active, plan_id, plan_code, name, listing_limit, start_date, end_date,
 * duration_days, pin_count, unit_price_paise, total_price_paise, price_paise,
 * transaction_id, pincodes, localities, group_ids, is_trial }.
 */
export async function fetchDealerPlan() {
  const [st, caps] = await Promise.all([fetchAgentPlan(), fetchCapabilities()]);
  if (!st || !st.has_plan || (caps && !caps.dealer && caps.poster_type && caps.poster_type !== "BROKER")) return null;
  const pricePaise = st.total_price_paise ?? st.price_paise ?? null;
  return {
    active: true,
    plan_id: st.plan_code || st.plan_id,
    plan_code: st.plan_code,
    name: st.plan_name,
    listing_limit: null,
    start_date: st.start_date,
    end_date: st.valid_until,
    duration_days: st.duration_days ?? days(st.start_date, st.valid_until),
    pin_count: typeof st.pin_count === "number" ? st.pin_count : null,
    unit_price_paise: typeof st.unit_price_paise === "number" ? st.unit_price_paise : null,
    total_price_paise: typeof st.total_price_paise === "number" ? st.total_price_paise : null,
    price_paise: typeof pricePaise === "number" ? pricePaise : null,
    transaction_id: st.transaction_id || null,
    localities: st.localities || [],
    pincodes: st.localities || [],
    group_ids: Array.isArray(st.group_ids) ? st.group_ids : [],
    is_trial: !!st.is_trial,
  };
}

/**
 * Areas a dealer can choose — the Agent Location Master, one per PIN code:
 * [{ id, pincode, primary, primary_name, zone, localities, locality_count,
 *    display_name, name, pincodes }]. Rejects on failure.
 */
export async function fetchDealerPincodes() {
  const items = await fetchAgentLocationGroups({ force: true, includeStatus: true });
  return items
    .filter((g) => g && g.id != null)
    .map((g) => {
      const localities = Array.isArray(g.localities) ? g.localities.filter(Boolean) : [];
      const pincode = String(g.pincode || "").trim();
      const primary = g.primary_name || localities[0] || "";
      const displayName =
        (typeof g.display_name === "string" && g.display_name.trim()) ||
        (pincode ? `${localities.length ? localities.join(", ") : primary} - ${pincode}` : primary);
      const isActiveSub = Boolean(g.is_active_subscription || g.subscription_status === "ACTIVE");
      const subStatus = g.subscription_status || (isActiveSub ? "ACTIVE" : "AVAILABLE");
      return {
        id: Number(g.id),
        pincode,
        primary,
        primary_name: primary,
        zone: g.zone || "",
        localities,
        locality_count: typeof g.locality_count === "number" ? g.locality_count : localities.length,
        display_name: displayName,
        name: displayName,
        pincodes: pincode ? [pincode] : [],
        subscription_status: subStatus,
        is_active_subscription: isActiveSub,
        selectable: g.selectable === false || isActiveSub ? false : true,
        purchased_at: g.purchased_at || null,
        expires_at: g.expires_at || null,
        remaining_days: typeof g.remaining_days === "number" ? g.remaining_days : null,
        duration_days: typeof g.duration_days === "number" ? g.duration_days : null,
        blocked_reason: g.blocked_reason || null,
      };
    });
}

/**
 * Authenticated dealer's active and expired per-PIN location subscriptions.
 */
export async function fetchDealerPurchasedLocations() {
  const data = await apiGetAuth("/broker/purchased-locations");
  const active = Array.isArray(data?.active) ? data.active : [];
  const expired = Array.isArray(data?.expired) ? data.expired : [];
  return {
    active_count: typeof data?.active_count === "number" ? data.active_count : active.length,
    expired_count: typeof data?.expired_count === "number" ? data.expired_count : expired.length,
    active,
    expired,
  };
}

/**
 * Authoritative dealer dashboard counts from GET /broker/dashboard.
 * Rejects on API failure so the UI never displays an error as 00.
 */
export async function fetchDealerDashboard() {
  const data = await apiGetAuth("/broker/dashboard");
  const rawCount = data?.available_property_count;
  const availablePropertyCount =
    typeof rawCount === "number" && Number.isFinite(rawCount) && rawCount >= 0
      ? Math.trunc(rawCount)
      : null;
  if (availablePropertyCount === null) {
    throw new Error("Invalid dealer dashboard response");
  }
  return {
    available_property_count: availablePropertyCount,
    covered_location_count:
      typeof data?.covered_location_count === "number" && Number.isFinite(data.covered_location_count)
        ? Math.max(0, Math.trunc(data.covered_location_count))
        : null,
    covered_localities: Array.isArray(data?.covered_localities) ? data.covered_localities : [],
  };
}
