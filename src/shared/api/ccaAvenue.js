import { apiGetAuth, apiPost } from "./client.js";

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

export function resolveCCAvenuePlanCode({ kind, code, plan }) {
  if (kind === "dealer") {
    return "RESTAMP_AGENT_PIN";
  }
  const raw = String(code || plan || "").trim();
  if (!raw) {
    throw new Error("Missing plan code for CCAvenue checkout");
  }
  if (OWNER_CODES[raw]) {
    return OWNER_CODES[raw];
  }
  return raw;
}

export function buildCCAvenueCheckoutPayload({
  kind,
  code,
  plan,
  groupIds = [],
  durationDays,
  returnUrl,
} = {}) {
  const resolvedPlan = resolveCCAvenuePlanCode({ kind, code, plan });
  const payload = {
    plan: resolvedPlan,
    return_url: String(returnUrl || getCCAvenueReturnUrl()).trim(),
  };

  if (kind === "dealer") {
    const cleanGroupIds = Array.isArray(groupIds)
      ? groupIds.map((g) => String(g || "").trim()).filter(Boolean)
      : [];
    if (cleanGroupIds.length === 0) {
      throw new Error("Please select at least one PIN group before checkout");
    }
    const parsedDuration = Number(durationDays);
    if (!Number.isFinite(parsedDuration) || parsedDuration <= 0) {
      throw new Error("Invalid Dealer PIN duration");
    }
    payload.group_ids = cleanGroupIds;
    payload.duration_days = Math.floor(parsedDuration);
  }

  return payload;
}

export async function createCCAvenueCheckout({
  kind,
  code,
  plan,
  groupIds,
  durationDays,
  returnUrl,
  idempotencyKey,
} = {}) {
  const payload = buildCCAvenueCheckoutPayload({
    kind,
    code,
    plan,
    groupIds,
    durationDays,
    returnUrl,
  });
  const headers = idempotencyKey ? { "Idempotency-Key": String(idempotencyKey) } : undefined;
  return apiPost("/payments/cca-avenue/checkout", payload, {
    auth: true,
    ...(headers ? { headers } : {}),
  });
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

export function isCCAvenueReturnUrl(url) {
  const raw = String(url || "").trim();
  if (!raw) return false;
  if (raw.startsWith(CCAVENUE_DEEP_LINK_URL)) return true;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "restamp:" && parsed.hostname === "payments" && parsed.pathname === "/cca-avenue/result") {
      return true;
    }
    if (parsed.pathname === "/payments/cca-avenue/result") {
      return true;
    }
  } catch {
    return false;
  }
  return false;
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
