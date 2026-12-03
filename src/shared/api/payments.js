/**
 * RESTAMP online payments & configurable PIN pricing API helpers.
 *
 * Endpoints:
 *   GET  /broker/pricing       -> { currency: "INR", items: [{ duration_days, price_per_pin_paise, ... }] }
 *   GET  /payments/config      -> { provider: "razorpay" | "none", razorpay_key_id }
 *   POST /payments/checkout    -> { payment_id, provider, razorpay_key_id, razorpay_order_id, amount_paise, currency, plan }
 *   POST /payments/verify      -> { payment_id, status, activated, transaction_id, amount_paise, manual_review?, ... }
 *
 * Security / authority rules:
 * - Client NEVER sends a payment amount or PIN price.
 * - Agent/Dealer PIN plans send backend `group_ids` + `duration_days` (`RESTAMP_AGENT_PIN_30` | `RESTAMP_AGENT_PIN_60`).
 * - Subscriptions activate ONLY after backend verification (`/payments/verify` or signed webhook),
 *   never from a Razorpay modal callback alone. The only exception is the TEMPORARY
 *   payment bypass, used ONLY when the backend reports `bypass_enabled` (never in
 *   production): `/subscriptions/bypass/dealer-pins`, priced server-side.
 */
import { API_BASE_URL, isLocalHostUrl } from "../../config/api.js";
import { apiGet, apiGetAuth, apiPost } from "./client.js";

export const AGENT_PIN_DURATIONS = [30, 60];

/**
 * True only in local/development app builds or when targeting a loopback
 * backend URL. Non-local production builds NEVER enable test purchases, and the
 * backend independently enforces RESTAMP_ENV=local (HTTP 403 in production/staging).
 */
export function isDealerTestPurchaseEnabled() {
  const isDev = typeof __DEV__ !== "undefined" && !!__DEV__;
  return isDev || isLocalHostUrl(API_BASE_URL);
}

/**
 * Development-only test purchase for Dealer PIN plans (no Razorpay).
 * Calls backend `POST /broker/plans/{code}/subscribe`, which enforces
 * `require_simulated_purchase_allowed()` server-side (403 in production).
 */
export async function subscribeDealerPinTestPlan({ groupIds, durationDays, code } = {}) {
  if (!isDealerTestPurchaseEnabled()) {
    throw new Error("Test purchase is only available in development environments.");
  }
  const payload = buildDealerPinCheckoutPayload({ groupIds, durationDays, code });
  return apiPost(`/broker/plans/${encodeURIComponent(payload.code)}/subscribe`, {
    group_ids: payload.group_ids,
    duration_days: payload.duration_days,
    localities: [],
  });
}

export const agentPinPlanCode = (durationDays) => {
  const days = Number(durationDays);
  if (days === 30) return "RESTAMP_AGENT_PIN_30";
  if (days === 60) return "RESTAMP_AGENT_PIN_60";
  throw new Error("duration_days must be 30 or 60.");
};

/**
 * Fetch admin-configured per-PIN pricing from GET /broker/pricing.
 * Rejects on error or invalid/empty response — callers must NEVER silently
 * fall back to hardcoded prices.
 */
export async function fetchAgentPinPricing() {
  const data = await apiGet("/broker/pricing");
  const rawItems = Array.isArray(data?.items) ? data.items : [];
  const items = rawItems
    .filter((item) => item && (item.duration_days === 30 || item.duration_days === 60) && item.is_active !== false)
    .map((item) => ({
      duration_days: Number(item.duration_days),
      price_per_pin_paise: Number(item.price_per_pin_paise),
      price_per_pin_rupees:
        typeof item.price_per_pin_rupees === "number"
          ? item.price_per_pin_rupees
          : Number(item.price_per_pin_paise) / 100,
      currency: item.currency || data?.currency || "INR",
      is_active: item.is_active !== false,
      version: typeof item.version === "number" ? item.version : 1,
      updated_at: item.updated_at || null,
    }))
    .filter((item) => Number.isFinite(item.price_per_pin_paise) && item.price_per_pin_paise > 0);

  if (!items.some((i) => i.duration_days === 30) || !items.some((i) => i.duration_days === 60)) {
    throw new Error("Dealer PIN pricing is currently unavailable.");
  }

  return {
    currency: data?.currency || "INR",
    items: items.sort((a, b) => a.duration_days - b.duration_days),
  };
}

/** Public Razorpay checkout config (provider + public key id + bypass_enabled). */
export async function fetchPaymentConfig() {
  return apiGetAuth("/payments/config");
}

/**
 * True when the BACKEND says the temporary payment bypass is on
 * (`/payments/config` -> bypass_enabled; never true in production). The app
 * never decides this itself. Rejects when the server cannot be asked, so a
 * purchase never silently falls through to the gateway.
 */
export async function isPaymentBypassEnabled() {
  const cfg = await fetchPaymentConfig();
  return cfg?.bypass_enabled === true;
}

/** Exact body for POST /subscriptions/bypass/dealer-pins (never a price). */
export function buildDealerPinBypassPayload({ groupIds, durationDays, idempotencyKey } = {}) {
  const { group_ids, duration_days } = buildDealerPinCheckoutPayload({ groupIds, durationDays });
  const body = { group_ids, duration_days };
  if (idempotencyKey) body.idempotency_key = String(idempotencyKey).slice(0, 64);
  return body;
}

/**
 * Dealer PIN purchase through the TEMPORARY payment bypass (no Razorpay).
 * The backend prices it from admin PIN pricing, requires the BROKER role,
 * refuses already-active PINs (409) and is idempotent per key. Resolves to
 * the dealer plan status plus `purchase` {pin_count, duration_days,
 * total_price_paise, expires_at, group_ids, pincodes}.
 */
export async function purchaseDealerPinsBypass({ groupIds, durationDays, idempotencyKey } = {}) {
  return apiPost(
    "/subscriptions/bypass/dealer-pins",
    buildDealerPinBypassPayload({ groupIds, durationDays, idempotencyKey })
  );
}

/**
 * Build the exact backend CheckoutIn payload for a Dealer PIN plan.
 * Strictly validates integer backend group IDs and duration_days (30 | 60),
 * and NEVER includes any client-supplied price or amount.
 */
export function buildDealerPinCheckoutPayload({ groupIds, durationDays, code } = {}) {
  const days = Number(durationDays);
  if (days !== 30 && days !== 60) {
    throw new Error("Select a valid duration (30 or 60 days).");
  }
  const cleanIds = Array.from(
    new Set(
      (Array.isArray(groupIds) ? groupIds : [])
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0)
    )
  );
  if (cleanIds.length === 0) {
    throw new Error("Select at least one PIN code area.");
  }
  return {
    kind: "agent",
    code: code || agentPinPlanCode(days),
    duration_days: days,
    group_ids: cleanIds,
    localities: [],
  };
}

/** Build the exact backend CheckoutIn payload for a Buyer plan (server owns price & credits). */
export function buildBuyerPlanCheckoutPayload(code) {
  const cleanCode = String(code || "").trim();
  if (!cleanCode) {
    throw new Error("Select a Buyer plan to continue.");
  }
  return {
    kind: "buyer",
    code: cleanCode,
  };
}

/** Create a server-authoritative Razorpay checkout order for a Buyer plan. */
export async function createBuyerPlanCheckout(code) {
  return apiPost("/payments/checkout", buildBuyerPlanCheckoutPayload(code));
}

/** Create a server-authoritative Razorpay checkout order for Dealer PIN plans. */
export async function createDealerPinCheckout({ groupIds, durationDays, code } = {}) {
  const payload = buildDealerPinCheckoutPayload({ groupIds, durationDays, code });
  return apiPost("/payments/checkout", payload);
}

/** Verify a completed Razorpay payment on the backend (authoritative activation). */
export async function verifyRazorpayPayment({
  razorpay_order_id,
  razorpay_payment_id,
  razorpay_signature,
} = {}) {
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    throw new Error("Incomplete payment verification response.");
  }
  return apiPost("/payments/verify", {
    razorpay_order_id: String(razorpay_order_id),
    razorpay_payment_id: String(razorpay_payment_id),
    razorpay_signature: String(razorpay_signature),
  });
}
