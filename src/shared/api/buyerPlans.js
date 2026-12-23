/**
 * RESTAMP buyer plans — non-gateway plan activation & contact credit balance.
 *
 * Uses the same server-side manual/bypass activation endpoint as Owner plans
 * (`POST /subscriptions/bypass`, with per-checkout `idempotency_key` to prevent
 * duplicate credit grants), and never invokes Razorpay or external payment gateways.
 */
import { apiGetAuth } from "./client.js";
import { withBuyerMode } from "../../features/buyer/api/buyerMode.js";
import { fetchContactCredits } from "./contact.js";
import { activatePlan, fetchPublicPlansStrict } from "./subscriptions.js";

export const BUYER_PLANS_ROUTE = "BuyerPlans";

export function isBuyerPlanRequired(e) {
  // An agent-area refusal is also a 402, but it needs an AGENT plan, never
  // the buyer plans (shared/api/dealerAreaPlans.js: isAgentAreaRequired).
  if (!e || e.status !== 402) return false;
  const code = e.data && e.data.code;
  return !code || code === "BUYER_PLAN_REQUIRED";
}

export async function fetchBuyerPlans() {
  const items = await fetchPublicPlansStrict("BUYER");
  return items.map((p) => {
    const rawLimit = p?.lead_limit;
    const leadLimit = rawLimit == null || Number(rawLimit) < 0 ? null : Number(rawLimit);
    const pricePaise = Number(p?.price_paise || 0);
    return {
      code: p.code,
      name: p.name,
      price_paise: pricePaise,
      mrp_paise: p?.mrp_paise ?? null,
      duration_days: p?.duration_days ?? null,
      lead_limit: leadLimit,
      credits: leadLimit,
      leads_label:
        p?.description ||
        (leadLimit == null ? "Unlimited leads" : `Up to ${leadLimit} leads`),
      features: Array.isArray(p?.features) ? p.features : [],
      recommended: Boolean(p?.recommended),
      badge: p?.badge || null,
      is_free: pricePaise === 0 || Boolean(p?.is_free),
    };
  });
}

export async function fetchMyBuyerPlan() {
  return withBuyerMode(() => apiGetAuth("/buyer/plan"));
}

/**
 * Activate a paid Buyer plan via the backend non-gateway activation endpoint,
 * allocating the configured credits to the authenticated user.
 */
export async function subscribeBuyerPlan(code, idempotencyKey = null) {
  const activated = await activatePlan(code, "BUYER", idempotencyKey);
  const credits = await fetchContactCredits().catch(() => null);
  return { activated, credits };
}

/** Fetch live Buyer contact credit balance + plan summary after purchase. */
export async function refreshBuyerPurchaseState() {
  const [credits, plan] = await Promise.all([
    fetchContactCredits().catch(() => null),
    fetchMyBuyerPlan().catch(() => null),
  ]);
  return { credits, plan };
}

export function formatPlanPrice(paise) {
  if (!paise) return "Free";
  return `₹${(paise / 100).toLocaleString("en-IN")}`;
}
