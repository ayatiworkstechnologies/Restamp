/**
 * RESTAMP buyer plans — non-gateway plan activation & contact credit balance.
 *
 * Uses the same server-side manual/bypass activation endpoint as Owner plans
 * (`POST /subscriptions/bypass`, with per-checkout `idempotency_key` to prevent
 * duplicate credit grants), and never invokes Razorpay or external payment gateways.
 */
import { apiGet, apiGetAuth } from "./client.js";
import { withBuyerMode } from "../../features/buyer/api/buyerMode.js";
import { fetchContactCredits } from "./contact.js";
import { activatePlan } from "./subscriptions.js";

export const BUYER_PLANS_ROUTE = "BuyerPlans";

export function isBuyerPlanRequired(e) {
  // An agent-area refusal is also a 402, but it needs an AGENT plan, never
  // the buyer plans (shared/api/dealerAreaPlans.js: isAgentAreaRequired).
  if (!e || e.status !== 402) return false;
  const code = e.data && e.data.code;
  return !code || code === "BUYER_PLAN_REQUIRED";
}

export async function fetchBuyerPlans() {
  const data = await apiGet("/buyer/plans");
  return Array.isArray(data?.items) ? data.items : [];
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
