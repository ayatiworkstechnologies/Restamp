import { ApiError, apiGetAuth, apiPost } from "./client.js";

const OWNER_CODES = {
  "owner-super": "RESTAMP_OWNER_SUPER",
  "owner-premium": "RESTAMP_OWNER_PREMIUM",
  "owner-elite": "RESTAMP_OWNER_ELITE",
  "owner-special": "RESTAMP_OWNER_SPECIAL",
  "owner-business": "RESTAMP_OWNER_BUSINESS",
  "owner-unlimited-business": "RESTAMP_OWNER_UNLIMITED_BUSINESS",
};

export const CCAVENUE_DEEP_LINK_URL = "restamp://payments/cca-avenue/result";
const PENDING_CHECKOUT_KEY = "restamp_ccavenue_pending_checkout_v1";
const MAX_PENDING_AGE_MS = 24 * 60 * 60 * 1000;

let memoryPendingCheckout = null;

function isReactNativeRuntime() {
  return typeof navigator !== "undefined" && navigator.product === "ReactNative";
}

function isWebBrowserRuntime() {
  return typeof window !== "undefined" && typeof document !== "undefined" && !isReactNativeRuntime();
}

async function getSecureStore() {
  if (!isReactNativeRuntime()) return null;
  try {
    return await import("expo-secure-store");
  } catch {
    return null;
  }
}

export function getCCAvenueReturnUrl() {
  if (isWebBrowserRuntime() && window.location?.origin) {
    return `${window.location.origin}/payments/cca-avenue/result`;
  }
  return CCAVENUE_DEEP_LINK_URL;
}

const DEALER_PLAN_CODES = {
  30: "RESTAMP_AGENT_PIN_30",
  60: "RESTAMP_AGENT_PIN_60",
};

/**
 * Map the app's plan kind to the backend CheckoutIn.kind.
 * "dealer" is the app's name for the backend "agent" (BROKER) plans.
 * @param {string} kind
 * @returns {"owner"|"buyer"|"agent"}
 */
export function resolveCCAvenueKind(kind) {
  const raw = String(kind || "").trim().toLowerCase();
  if (raw === "dealer" || raw === "agent") return "agent";
  if (raw === "buyer") return "buyer";
  if (raw === "owner") return "owner";
  throw new Error("Unsupported plan type for CCAvenue checkout");
}

/**
 * Backend plan code for the selected plan. Dealer PIN plans are chosen by
 * duration (the backend prices them from the selected PIN groups).
 */
export function resolveCCAvenuePlanCode({ kind, code, plan, durationDays } = {}) {
  if (resolveCCAvenueKind(kind) === "agent") {
    const days = Number(durationDays);
    if (days) {
      const dealerCode = DEALER_PLAN_CODES[days];
      if (!dealerCode) {
        throw new Error("Invalid Dealer PIN duration");
      }
      return dealerCode;
    }
    const rawAgentCode = String(code || plan || "").trim();
    if (rawAgentCode) return rawAgentCode;
    throw new Error("Invalid Dealer PIN duration");
  }
  const raw = String(code || plan || "").trim();
  if (!raw) {
    throw new Error("Missing plan code for CCAvenue checkout");
  }
  return OWNER_CODES[raw] || raw;
}

/**
 * Body for POST /payments/cca-avenue/checkout (backend CCAvenueCheckoutIn):
 * { kind, code, return_url, group_ids: number[] }. Never carries an amount:
 * the server prices every plan.
 */
export function buildCCAvenueCheckoutPayload({
  kind,
  code,
  plan,
  groupIds = [],
  localities = [],
  durationDays,
  returnUrl,
} = {}) {
  const backendKind = resolveCCAvenueKind(kind);
  const cleanLocalities = Array.isArray(localities)
    ? localities.map((l) => String(l || "").trim()).filter(Boolean)
    : [];
  const hasLocalities = cleanLocalities.length > 0;
  const effectiveDuration =
    backendKind === "agent" && durationDays == null && !hasLocalities
      ? undefined
      : durationDays;

  const payload = {
    kind: backendKind,
    code: resolveCCAvenuePlanCode({ kind, code, plan, durationDays: effectiveDuration }),
    return_url: String(returnUrl || getCCAvenueReturnUrl()).trim(),
    group_ids: [],
  };

  if (backendKind === "agent") {
    const ids = (Array.isArray(groupIds) ? groupIds : []).map((g) => Number(g));
    if (ids.length === 0 && !hasLocalities) {
      throw new Error("Please select at least one PIN group before checkout");
    }
    if (ids.some((id) => !Number.isInteger(id) || id <= 0)) {
      throw new Error("Invalid PIN group selection");
    }
    if (ids.length > 0) {
      payload.group_ids = Array.from(new Set(ids));
    } else if (cleanLocalities.length > 0) {
      payload.localities = Array.from(new Set(cleanLocalities));
    }
  }

  return payload;
}

function createCorrelationId() {
  return `ccav_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function formatCCAvenueCheckoutError(err) {
  const kind = err?.kind;
  const status = Number(err?.status || 0);
  const detail =
    typeof err?.detail === "string" && err.detail.trim()
      ? err.detail.trim()
      : typeof err?.data?.message === "string" && err.data.message.trim()
        ? err.data.message.trim()
        : null;

  if (kind === "offline" || kind === "timeout") {
    return "Unable to connect to Restamp server. Please check your internet connection and try again.";
  }
  if (status === 401 || kind === "login") {
    return "Please log in again.";
  }
  if (kind === "gateway") {
    return "Unable to open payment gateway. Please try again.";
  }
  if (status === 400 || status === 422 || status === 403 || status === 404 || kind === "validation" || kind === "denied" || kind === "missing") {
    return detail || "Checkout request could not be processed.";
  }
  if (status >= 500 || kind === "retry") {
    return "Payment initiation failed. Please try again.";
  }
  if (kind === "config") {
    return "Checkout request could not be processed.";
  }
  return detail || err?.message || "Payment initiation failed. Please try again.";
}

export async function createCCAvenueCheckout({
  kind,
  code,
  plan,
  localities,
  groupIds,
  durationDays,
  returnUrl,
  idempotencyKey,
} = {}) {
  const endpoint = "/payments/cca-avenue/checkout";
  const correlationId = createCorrelationId();
  const payload = buildCCAvenueCheckoutPayload({
    kind,
    code,
    plan,
    localities,
    groupIds,
    durationDays,
    returnUrl,
  });
  const extraHeaders = {
    "X-Request-Id": correlationId,
    ...(idempotencyKey ? { "Idempotency-Key": String(idempotencyKey) } : {}),
  };

  let checkout;
  try {
    checkout = await apiPost(endpoint, payload, extraHeaders);
  } catch (err) {
    console.warn("[CCAvenueCheckout] request_failed", {
      endpoint,
      correlationId,
      status: Number(err?.status || 0),
      category: err?.kind || "unknown",
      validation: "request_error",
    });
    throw err;
  }

  const hasTransactionUrl = Boolean(String(checkout?.transaction_url || "").trim());
  const hasAccessCode = Boolean(String(checkout?.access_code || "").trim());
  const hasEncRequest = Boolean(String(checkout?.enc_request || "").trim());
  if (!hasTransactionUrl || !hasAccessCode || !hasEncRequest) {
    console.warn("[CCAvenueCheckout] invalid_gateway_response", {
      endpoint,
      correlationId,
      status: 200,
      category: "gateway",
      validation: "missing_gateway_fields",
      hasTransactionUrl,
      hasAccessCode,
      hasEncRequest,
    });
    throw new ApiError(
      "gateway",
      502,
      "Unable to open payment gateway.",
      "Unable to open payment gateway."
    );
  }

  console.info("[CCAvenueCheckout] ok", {
    endpoint,
    correlationId,
    status: 200,
    category: "ok",
    validation: "valid",
    orderId: checkout?.order_id || null,
  });
  return checkout;
}

export async function fetchCCAvenuePaymentStatus({ ref, orderId } = {}) {
  const params = new URLSearchParams();
  if (ref) params.set("ref", String(ref));
  if (orderId) params.set("order_id", String(orderId));
  const query = params.toString();
  if (!query) {
    throw new Error("Missing payment reference or order ID");
  }
  return apiGetAuth(`/payments/cca-avenue/status?${query}`);
}

export function escapeHtmlAttr(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function buildCCAvenueAutoPostHtml(checkout) {
  const transactionUrl = String(checkout?.transaction_url || "").trim();
  const accessCode = String(checkout?.access_code || "").trim();
  const encRequest = String(checkout?.enc_request || "").trim();

  if (!transactionUrl || !accessCode || !encRequest) {
    throw new Error("Incomplete CCAvenue checkout payload");
  }

  const safeUrl = escapeHtmlAttr(transactionUrl);
  const safeAccessCode = escapeHtmlAttr(accessCode);
  const safeEncRequest = escapeHtmlAttr(encRequest);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Redirecting to CCAvenue...</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #f8fafc; color: #0f172a; }
    .box { text-align: center; padding: 24px; max-width: 320px; }
    .btn { margin-top: 16px; padding: 10px 18px; border: 0; border-radius: 8px; background: #0f172a; color: #fff; font-weight: 600; cursor: pointer; }
  </style>
</head>
<body>
  <div class="box">
    <p>Redirecting securely to CCAvenue...</p>
    <form id="ccavenue_checkout_form" method="post" action="${safeUrl}">
      <input type="hidden" name="encRequest" value="${safeEncRequest}" />
      <input type="hidden" name="access_code" value="${safeAccessCode}" />
      <noscript><button class="btn" type="submit">Continue to CCAvenue</button></noscript>
    </form>
  </div>
  <script>document.getElementById("ccavenue_checkout_form").submit();</script>
</body>
</html>`;
}

export function submitWebCCAvenueForm(checkout) {
  if (!isWebBrowserRuntime()) {
    throw new Error("DOM form submission is only supported in web browsers");
  }
  const transactionUrl = String(checkout?.transaction_url || "").trim();
  const accessCode = String(checkout?.access_code || "").trim();
  const encRequest = String(checkout?.enc_request || "").trim();
  if (!transactionUrl || !accessCode || !encRequest) {
    throw new Error("Incomplete CCAvenue checkout payload");
  }

  const form = document.createElement("form");
  form.method = "POST";
  form.action = transactionUrl;
  form.style.display = "none";

  const fields = {
    encRequest,
    access_code: accessCode,
  };
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }

  document.body.appendChild(form);
  form.submit();
}

// Where our backend sends the customer after CCAvenue (allowlisted on the server).
const RESULT_URL_PREFIXES = [
  CCAVENUE_DEEP_LINK_URL,
  "https://restamp.in/payments/cca-avenue/result",
  "https://www.restamp.in/payments/cca-avenue/result",
];

// Payment-app schemes CCAvenue/banks hand off to (UPI intent flow).
const EXTERNAL_APP_SCHEMES = new Set(["upi:", "gpay:", "phonepe:", "paytmmp:", "tez:"]);
const WEBVIEW_SCHEMES = new Set(["http:", "https:", "about:", "data:", "blob:"]);

/** True only for our own result URL (app deep link or restamp.in / www). */
export function isCCAvenueReturnUrl(url) {
  const raw = String(url || "").trim();
  if (!raw) return false;
  return RESULT_URL_PREFIXES.some(
    (prefix) => raw === prefix || raw.startsWith(`${prefix}?`) || raw.startsWith(`${prefix}/`) || raw.startsWith(`${prefix}#`)
  );
}

/**
 * Turn an Android `intent://...#Intent;scheme=upi;package=...;end` URL into
 * the app URL it stands for (`upi://...`) plus its browser fallback, because
 * Linking.openURL cannot launch `intent:` URLs directly.
 * @returns {{ url: string|null, fallbackUrl: string|null }}
 */
export function parseAndroidIntentUrl(url) {
  const raw = String(url || "").trim();
  const match = raw.match(/^intent:\/\/([^#]*)#Intent;(.*)end;?$/i);
  if (!match) return { url: null, fallbackUrl: null };
  const params = {};
  for (const part of match[2].split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) params[part.slice(0, eq)] = part.slice(eq + 1);
  }
  const scheme = String(params.scheme || "").toLowerCase();
  let fallbackUrl = null;
  if (params["S.browser_fallback_url"]) {
    try {
      fallbackUrl = decodeURIComponent(params["S.browser_fallback_url"]);
    } catch {
      fallbackUrl = null;
    }
    if (fallbackUrl && !/^https:\/\//i.test(fallbackUrl)) fallbackUrl = null;
  }
  return {
    url: /^[a-z][a-z0-9+.-]*$/.test(scheme) ? `${scheme}://${match[1]}` : null,
    fallbackUrl,
  };
}

/**
 * Decide what the checkout WebView does with a navigation (pure; unit-tested).
 *  - { action: "result", ref, orderId }  our result URL: stop and show status
 *  - { action: "external", url, fallbackUrl }  UPI / payment app: open via Linking
 *  - { action: "load" }   CCAvenue and bank pages (any http/https): stay in WebView
 *  - { action: "block" }  anything else (javascript:, file:, unknown schemes)
 */
export function classifyCheckoutNavigation(url) {
  const raw = String(url || "").trim();
  if (!raw) return { action: "block" };
  if (isCCAvenueReturnUrl(raw)) {
    return { action: "result", ...parseCCAvenueDeepLink(raw) };
  }
  const schemeMatch = raw.match(/^([a-z][a-z0-9+.-]*):/i);
  const scheme = schemeMatch ? `${schemeMatch[1].toLowerCase()}:` : "";
  if (WEBVIEW_SCHEMES.has(scheme)) return { action: "load" };
  if (scheme === "intent:") {
    const { url: appUrl, fallbackUrl } = parseAndroidIntentUrl(raw);
    if (appUrl || fallbackUrl) return { action: "external", url: appUrl, fallbackUrl };
    return { action: "block" };
  }
  if (EXTERNAL_APP_SCHEMES.has(scheme)) {
    return { action: "external", url: raw, fallbackUrl: null };
  }
  return { action: "block" };
}

/**
 * Backoff for polling GET /payments/cca-avenue/status while INITIATED:
 * 2s, 4s, 8s, then 8s steps, stopping once ~60s have been spent
 * (or ~14s when the user explicitly left/cancelled checkout).
 * @param {number} attempt 0-based poll number
 * @param {object} [options]
 * @returns {number|null} delay in ms, or null when polling should stop
 */
export const CCAVENUE_POLL_BUDGET_MS = 60000;
export const CCAVENUE_CANCEL_POLL_BUDGET_MS = 14000;
export function nextCCAvenuePollDelayMs(attempt, options) {
  const n = Math.max(0, Math.floor(Number(attempt) || 0));
  const cancelled = Boolean(options && typeof options === "object" && options.cancelled);
  const budget = cancelled ? CCAVENUE_CANCEL_POLL_BUDGET_MS : CCAVENUE_POLL_BUDGET_MS;
  const delays = [2000, 4000, 8000];
  let spent = 0;
  for (let i = 0; i <= n; i += 1) {
    const d = delays[i] ?? 8000;
    if (spent + d > budget) return null;
    if (i === n) return d;
    spent += d;
  }
  return null;
}

export const CCAVENUE_SUCCESS_STATUSES = new Set(["SUCCESS", "SUCCESSFUL", "SHIPPED"]);
export const CCAVENUE_CANCELLED_STATUSES = new Set([
  "CANCELLED",
  "CANCELED",
  "ABORTED",
  "AUTO-CANCELLED",
  "AUTO_CANCELLED",
  "USER_CANCELLED",
]);
export const CCAVENUE_FAILED_STATUSES = new Set([
  "FAILED",
  "FAILURE",
  "DECLINED",
  "UNSUCCESSFUL",
  "INVALID",
  "FRAUD",
  "REJECTED",
  "EXPIRED",
  "TIMEOUT",
  "TIMED_OUT",
  "REFUNDED",
  "CHARGEBACK",
  "AUTO-REVERSED",
  "SYSTEM REFUND",
]);

/**
 * Normalize backend CCAvenue status payload into a safe client state.
 * Never activates on redirect/client params alone: only backend SUCCESS
 * yields phase="success". Supports FAILED, CANCELLED, ABORTED, etc.
 */
export function classifyCCAvenueStatus(statusPayload, { userCancelled = false } = {}) {
  const rawCandidate =
    statusPayload?.status ??
    statusPayload?.gateway_status ??
    statusPayload?.order_status ??
    statusPayload?.payment_status ??
    "";
  const normalizedStatus = String(rawCandidate).trim().toUpperCase().replace(/\s+/g, " ");
  const gatewayDetail = String(
    statusPayload?.gateway_status ?? statusPayload?.order_status ?? ""
  )
    .trim()
    .toUpperCase()
    .replace(/\s+/g, " ");
  const resolvedGatewayStatus = gatewayDetail || normalizedStatus || "INITIATED";

  if (CCAVENUE_SUCCESS_STATUSES.has(normalizedStatus)) {
    return {
      phase: "success",
      terminal: true,
      isSuccess: true,
      isCancelled: false,
      isPending: false,
      normalizedStatus,
      gatewayStatus: "SUCCESS",
    };
  }

  const isGatewayCancel =
    CCAVENUE_CANCELLED_STATUSES.has(normalizedStatus) ||
    CCAVENUE_CANCELLED_STATUSES.has(gatewayDetail);

  if (isGatewayCancel || CCAVENUE_FAILED_STATUSES.has(normalizedStatus)) {
    return {
      phase: "failed",
      terminal: true,
      isSuccess: false,
      isCancelled: Boolean(isGatewayCancel || userCancelled),
      isPending: false,
      normalizedStatus: normalizedStatus || "FAILED",
      gatewayStatus: isGatewayCancel ? (CCAVENUE_CANCELLED_STATUSES.has(gatewayDetail) ? gatewayDetail : normalizedStatus) : "FAILED",
    };
  }

  return {
    phase: "pending",
    terminal: false,
    isSuccess: false,
    isCancelled: Boolean(userCancelled),
    isPending: true,
    normalizedStatus: normalizedStatus || "INITIATED",
    gatewayStatus: resolvedGatewayStatus,
  };
}

/** Plan role from a backend plan code (status payload). */
export function inferCCAvenueKindFromPlanCode(planCode) {
  const code = String(planCode || "").toUpperCase();
  if (code.startsWith("RESTAMP_AGENT")) return "dealer";
  if (code.startsWith("RESTAMP_BUYER") || code.startsWith("BUYER")) return "buyer";
  if (code.startsWith("RESTAMP_OWNER")) return "owner";
  return null;
}

export function parseCCAvenueDeepLink(url) {
  const raw = String(url || "").trim();
  if (!raw) return { ref: null, orderId: null };
  try {
    const parsed = new URL(raw);
    const ref = parsed.searchParams.get("ref") || null;
    const orderId = parsed.searchParams.get("order_id") || null;
    // Intentionally ignore any status/amount/payment params in the deep link;
    // payment truth comes solely from GET /payments/cca-avenue/status.
    return { ref, orderId };
  } catch {
    return { ref: null, orderId: null };
  }
}

export async function savePendingCCAvenueCheckout(entry) {
  if (!entry || !entry.order_id) return;
  const record = {
    order_id: String(entry.order_id),
    payment_id: entry.payment_id ?? null,
    role: entry.role || "owner",
    kind: entry.kind || "owner",
    plan: entry.plan || null,
    groupIds: Array.isArray(entry.groupIds) ? entry.groupIds : [],
    durationDays: entry.durationDays ?? null,
    savedAt: Date.now(),
  };
  memoryPendingCheckout = record;

  const serialized = JSON.stringify(record);
  const secureStore = await getSecureStore();
  if (secureStore?.setItemAsync) {
    await secureStore.setItemAsync(PENDING_CHECKOUT_KEY, serialized);
    return;
  }
  if (isWebBrowserRuntime() && window.sessionStorage) {
    window.sessionStorage.setItem(PENDING_CHECKOUT_KEY, serialized);
  }
}

export async function loadPendingCCAvenueCheckout() {
  let raw = null;
  const secureStore = await getSecureStore();
  if (secureStore?.getItemAsync) {
    raw = await secureStore.getItemAsync(PENDING_CHECKOUT_KEY);
  } else if (isWebBrowserRuntime() && window.sessionStorage) {
    raw = window.sessionStorage.getItem(PENDING_CHECKOUT_KEY);
  }

  let parsed = memoryPendingCheckout;
  if (raw) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }

  if (!parsed || !parsed.order_id) return null;
  if (parsed.savedAt && Date.now() - Number(parsed.savedAt) > MAX_PENDING_AGE_MS) {
    await clearPendingCCAvenueCheckout();
    return null;
  }
  return parsed;
}

export async function clearPendingCCAvenueCheckout() {
  memoryPendingCheckout = null;
  const secureStore = await getSecureStore();
  if (secureStore?.deleteItemAsync) {
    await secureStore.deleteItemAsync(PENDING_CHECKOUT_KEY);
    return;
  }
  if (isWebBrowserRuntime() && window.sessionStorage) {
    window.sessionStorage.removeItem(PENDING_CHECKOUT_KEY);
  }
}

function normalizeGroupIdList(ids) {
  if (!Array.isArray(ids)) return [];
  return Array.from(
    new Set(ids.map((v) => Number(v)).filter((n) => Number.isFinite(n)))
  ).sort((a, b) => a - b);
}

/**
 * Determine whether a stored pending checkout should pause a new checkout tap
 * for duplicate-payment protection. Never blocks if pending was dismissed or
 * cancelled, or if the user picked a different plan/PIN/duration.
 */
export function shouldOfferPendingCheckoutResume(pending, checkoutRequest, nowMs = Date.now()) {
  if (!pending || !pending.order_id) return false;
  if (pending.cancelled || pending.dismissed) return false;
  if (pending.savedAt && nowMs - Number(pending.savedAt) >= 15 * 60 * 1000) return false;
  if (!checkoutRequest) return true;

  let pendingKind = null;
  let reqKind = null;
  try {
    pendingKind = resolveCCAvenueKind(pending.kind || pending.role);
    reqKind = resolveCCAvenueKind(checkoutRequest.kind);
  } catch {
    return false;
  }
  if (pendingKind !== reqKind) return false;

  try {
    const reqCode = resolveCCAvenuePlanCode(checkoutRequest);
    const pendingCode = pending.plan
      ? resolveCCAvenuePlanCode({
          kind: pending.kind || pending.role,
          code: pending.plan,
          durationDays: pending.durationDays,
        })
      : null;
    if (pendingCode && reqCode && pendingCode !== reqCode) return false;
  } catch {
    return false;
  }

  if (reqKind === "agent") {
    const reqGroups = normalizeGroupIdList(checkoutRequest.groupIds);
    const pendingGroups = normalizeGroupIdList(pending.groupIds);
    if (reqGroups.length !== pendingGroups.length) return false;
    for (let i = 0; i < reqGroups.length; i += 1) {
      if (reqGroups[i] !== pendingGroups[i]) return false;
    }
    if (
      checkoutRequest.durationDays != null &&
      pending.durationDays != null &&
      Number(checkoutRequest.durationDays) !== Number(pending.durationDays)
    ) {
      return false;
    }
  }

  return true;
}

const CCAVENUE_CHECKOUT_FLOW_ROUTES = new Set([
  "OwnerPlanConfirm",
  "AgentPlanConfirm",
  "DealerAreaPlanConfirm",
  "OwnerPayment",
  "OwnerPaymentFailed",
  "OwnerPaymentSuccess",
  "CCAvenueCheckout",
  "CCAvenueResult",
  "OwnerPlans",
  "BuyerPlans",
  "AgentPayment",
  "AgentPaymentSuccess",
]);

/**
 * Build and validate the direct Confirm Plan -> CCAvenue checkout parameters for
 * Buyer, Owner, and Dealer flows, using backend-authoritative pricing.
 */
export function prepareDirectCCAvenueCheckoutParams({
  plan,
  localities = [],
  totalAmount,
  formattedAmount,
  returnUrl,
} = {}) {
  if (!plan || typeof plan !== "object") {
    throw new Error("Please select a valid plan before proceeding to payment.");
  }
  const isDealer = plan?.kind === "dealer" || plan?.kind === "agent";
  const isBuyer = plan?.kind === "buyer";
  const kind = isDealer ? "dealer" : isBuyer ? "buyer" : "owner";

  const groupIds = isDealer && Array.isArray(plan?.groupIds) ? plan.groupIds : [];
  const cleanLocalities = isDealer
    ? (Array.isArray(localities) && localities.length ? localities : Array.isArray(plan?.localities) ? plan.localities : [])
    : [];
  const hasLocalities = cleanLocalities.length > 0;
  const rawDuration = plan?.durationDays ?? (String(plan?.validity || "").includes("60") ? 60 : hasLocalities ? undefined : 30);
  const durationDays = isDealer && rawDuration != null ? Number(rawDuration) : undefined;

  if (isDealer && !groupIds.length && !hasLocalities) {
    throw new Error("Please go back and select at least one PIN code.");
  }
  if (isDealer && groupIds.length > 0 && durationDays !== 30 && durationDays !== 60) {
    throw new Error("Please select a valid Dealer plan duration (30 or 60 days).");
  }

  const rawCode = String(plan?.code || plan?.id || "").trim();
  const code = isDealer
    ? resolveCCAvenuePlanCode({ kind, code: rawCode, durationDays })
    : rawCode;
  if (!code) {
    throw new Error("Missing plan identifier for CCAvenue checkout.");
  }

  if (totalAmount !== undefined) {
    const numTotal = Number(totalAmount);
    if (!Number.isFinite(numTotal) || numTotal < 0) {
      throw new Error("Invalid order total. Please review your selected plan.");
    }
  }

  const checkoutRequest = {
    kind,
    code,
    plan: code,
    groupIds,
    localities: cleanLocalities,
    durationDays,
    returnUrl: returnUrl || getCCAvenueReturnUrl(),
  };

  // Eagerly validate backend CCAvenueCheckoutIn payload rules before hitting the API.
  buildCCAvenueCheckoutPayload(checkoutRequest);

  const formatServerAmount = (checkout) => {
    const paise = Number(checkout?.amount_paise);
    if (Number.isFinite(paise) && paise > 0) {
      return `₹${(paise / 100).toLocaleString("en-IN")}`;
    }
    return formattedAmount || plan?.price || null;
  };

  const buildPendingMeta = (checkout) => ({
    kind,
    planName: plan?.name || checkout?.plan?.name || "Plan",
    planValidity: plan?.validity || (durationDays ? `${durationDays} Days` : "30 Days"),
    listingLimit:
      plan?.listingLimit ||
      plan?.leadsLabel ||
      (isDealer
        ? `${groupIds.length || cleanLocalities.length} ${groupIds.length ? "PIN Group(s)" : "Area(s)"}`
        : "Active Subscription"),
    groupIds,
    durationDays,
    formattedAmount: formatServerAmount(checkout),
  });

  const buildPendingStorageRecord = (checkout) => ({
    order_id: checkout?.order_id,
    payment_id: checkout?.payment_id ?? null,
    role: kind,
    kind,
    plan: checkoutRequest.code || checkout?.plan?.code || null,
    groupIds,
    durationDays,
  });

  return {
    kind,
    checkoutRequest,
    buildPendingMeta,
    buildPendingStorageRecord,
  };
}

/**
 * Plan a loop-free stack exit from CCAvenueResultScreen:
 * - For "Retry Payment": goBack only when OwnerPlanConfirm (or AgentPlanConfirm/legacy payment) sits directly below.
 * - For "Back to Plans", header back, or Android hardware back: pop cleanly back
 *   to the existing RolePlans (or MainTabs Menu tab) route so CCAvenueResult and
 *   OwnerPlanConfirm are completely removed from the stack.
 * - When no Plans route exists beneath (e.g. cold deep link), reset cleanly to
 *   non-checkout base routes + RolePlans (never leaving CCAvenueResult in stack).
 */
export function resolveCCAvenueExitNavigation(
  state,
  { kind = "owner", forRetryPayment = false } = {}
) {
  const routes = Array.isArray(state?.routes) ? state.routes : [];

  if (forRetryPayment && routes.length >= 2) {
    const prevRoute = routes[routes.length - 2];
    if (
      prevRoute?.name === "OwnerPlanConfirm" ||
      prevRoute?.name === "AgentPlanConfirm" ||
      prevRoute?.name === "DealerAreaPlanConfirm" ||
      prevRoute?.name === "OwnerPayment" ||
      prevRoute?.name === "AgentPayment"
    ) {
      return { type: "GO_BACK" };
    }
  }

  for (let i = routes.length - 1; i >= 0; i -= 1) {
    if (routes[i]?.name === "RolePlans") {
      const count = routes.length - 1 - i;
      if (count > 0) {
        return { type: "POP", count, targetRoute: "RolePlans" };
      }
      break;
    }
  }

  for (let i = routes.length - 1; i >= 0; i -= 1) {
    const r = routes[i];
    if (r?.name === "MainTabs") {
      const tabRoutes = r?.state?.routes;
      const tabIdx = r?.state?.index ?? 0;
      const activeTab = Array.isArray(tabRoutes) ? tabRoutes[tabIdx]?.name : null;
      if (activeTab === "Menu") {
        const count = routes.length - 1 - i;
        if (count > 0) {
          return { type: "POP", count, targetRoute: "MainTabs" };
        }
      }
    }
  }

  const baseRoutes = routes
    .filter((r) => r?.name && !CCAVENUE_CHECKOUT_FLOW_ROUTES.has(r.name))
    .map((r) => ({
      name: r.name,
      ...(r.params ? { params: r.params } : {}),
      ...(r.state ? { state: r.state } : {}),
    }));

  const lockedTab = kind === "dealer" ? "dealer" : kind === "buyer" ? "buyer" : "owner";
  const nextRoutes = [...baseRoutes, { name: "RolePlans", params: { lockedTab } }];
  return {
    type: "RESET",
    index: nextRoutes.length - 1,
    routes: nextRoutes,
  };
}
