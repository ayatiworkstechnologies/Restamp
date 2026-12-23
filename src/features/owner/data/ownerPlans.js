/**
 * RESTAMP Seller (Owner) plans — single source for the Owner Plans screen and
 * the Menu "Owner Plan" tab.
 *
 * Plan                     Price    Offer    Validity  Posts      RM   Social
 * Super Plan               1,600      999    45 days   3          –    –
 * Premium Plan             2,000    1,799    60 days   5          –    –
 * Elite Plan               3,000    2,499    90 days   20         Yes  Yes
 * Special Plan             4,000    3,499    90 days   50         Yes  Yes
 * Business Plan           70,000   49,999    90 days   250        Yes  Yes
 * Unlimited Business Plan 125,000  99,999   180 days   unlimited  Yes  Yes
 * Location: City Limit for every plan.
 *
 * `listingLimit` is a number (Infinity = unlimited) because the add-property
 * gate compares against it; show it with formatListingLimit().
 */

import { fetchPublicPlansStrict } from "../../../shared/api/subscriptions.js";

const inr = (n) => `₹${n.toLocaleString("en-IN")}`;

export const formatListingLimit = (limit) =>
  Number.isFinite(limit) ? String(limit) : "Unlimited";

/**
 * Map a published backend plan (`GET /subscriptions/plans?role=OWNER`) into
 * the card/checkout shape used by MenuScreen, OwnerPlansScreen, and OwnerPlanConfirm.
 */
export function mapBackendOwnerPlan(p) {
  const priceNumeric = Math.round(Number(p?.price_paise || 0) / 100);
  const isFree = priceNumeric === 0 || Boolean(p?.is_free);
  const mrpNumeric =
    p?.mrp_paise != null ? Math.round(Number(p.mrp_paise) / 100) : null;
  const rawLimit = p?.listing_limit;
  const listingLimit =
    rawLimit == null || Number(rawLimit) < 0 ? Infinity : Number(rawLimit);
  const validity = p?.duration_days
    ? `${p.duration_days} Days`
    : isFree
    ? "No expiry"
    : "Until Deal Closed";
  const posts = formatListingLimit(listingLimit);
  const postsLabel = Number.isFinite(listingLimit)
    ? `${listingLimit} property ${listingLimit === 1 ? "post" : "posts"}`
    : "Unlimited property posts";
  const cycleLabel = isFree
    ? "No payment required"
    : p?.billing_cycle === "monthly"
    ? "Monthly"
    : p?.billing_cycle === "yearly"
    ? "Yearly"
    : "One-time";
  const features = Array.isArray(p?.features) ? p.features : [];
  return {
    id: p.code,
    code: p.code,
    name: p.name,
    isFree,
    titleColor: "#0F172A",
    pricePaise: Number(p?.price_paise || 0),
    price: isFree ? "Free" : inr(priceNumeric),
    originalPrice:
      !isFree && mrpNumeric != null && mrpNumeric > priceNumeric ? inr(mrpNumeric) : null,
    priceNumeric,
    originalPriceNumeric: mrpNumeric,
    paymentType: isFree ? "No payment required" : `${cycleLabel} payment`,
    validity,
    durationDays: p?.duration_days ?? null,
    billingText: isFree ? "No payment required" : `${cycleLabel} payment · ${validity}`,
    priceSub1: isFree ? "No payment required" : `${cycleLabel} payment · ${validity}`,
    priceSub2: postsLabel,
    listingLimit,
    listingLimitLabel: posts,
    isPopular: Boolean(p?.recommended),
    badge: p?.badge || null,
    features,
    buttonText: isFree ? "Activate Free Plan" : "Choose Plan",
  };
}

/** Fetch live published Owner plans from `GET /subscriptions/plans?role=OWNER`. */
export async function loadPublishedOwnerPlans() {
  const items = await fetchPublicPlansStrict("OWNER");
  return items.map(mapBackendOwnerPlan);
}

// Admin DB (GET /subscriptions/plans?role=OWNER) is the single source of truth.
// No hardcoded Owner plans are kept here.
export const OWNER_PLANS_LIST = [];
