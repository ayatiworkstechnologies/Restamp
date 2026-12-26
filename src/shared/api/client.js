/**
 * Authoritative RESTAMP shared HTTP client.
 *
 * All base URL configuration comes from the centralized config module
 * (`src/config/api.js`), which reads exclusively from `EXPO_PUBLIC_API_BASE_URL`.
 */
import {
  API_BASE_URL,
  API_CONFIG,
  assertApiBaseUrl,
  buildApiUrl,
  isLocalHostUrl,
  isPrivateLanHost,
  isPrivateLanUrl,
  isProductionSafeUrl,
  parseHttpUrl,
  resolveApiBaseUrl,
  resolveApiConfig,
  resolveMediaUrl,
  trimTrailingSlashes,
  validateApiConfig,
} from "../../config/api.js";

export {
  API_BASE_URL,
  API_CONFIG,
  assertApiBaseUrl,
  buildApiUrl,
  isLocalHostUrl,
  isPrivateLanHost,
  isPrivateLanUrl,
  isProductionSafeUrl,
  parseHttpUrl,
  resolveApiBaseUrl,
  resolveApiConfig,
  resolveMediaUrl,
  trimTrailingSlashes,
  validateApiConfig,
};

export class ApiError extends Error {
  constructor(kind, status, detail, message) {
    super(message ?? (detail || kind));
    this.kind = kind;
    this.status = status;
    /**
     * Backend-supplied error reason when the response error body was a
     * JSON object carrying a `detail` string (e.g. "GOOGLE_UNKNOWN", the
     * restricted test-login 404 for a phone with no account). Kept
     * SEPARATE from `message`, which stays the generic request-failure
     * text the UI already branches on; undefined for timeout, offline,
     * and non-JSON error bodies. Never contains credentials.
     */
    this.detail = detail;
  }
}

/**
 * Bounded request timeout (25s). Without it a slow/unreachable backend
 * (e.g. a cold hosted instance) hangs `await fetch` indefinitely, leaving
 * login and other flows stuck on a spinner with no recovery. Timeouts map
 * to kind "timeout" (status 0) — recoverable and retryable, never confused
 * with auth/validation failures. Caller-provided AbortSignals keep working:
 * only our own timer maps to "timeout"; a caller abort rethrows untouched.
 */
export const REQUEST_TIMEOUT_MS = 25000;
export const UPLOAD_TIMEOUT_MS = 90000;

// Test-only override for the timeout above (plain-node suites cannot wait
// 25s). Production code never calls this.
let requestTimeoutMs = REQUEST_TIMEOUT_MS;
export function __setRequestTimeoutMs(ms) {
  requestTimeoutMs = ms;
}

function fetchWithTimeout(url, options = {}) {
  if (typeof AbortController === "undefined") {
    return fetch(url, options);
  }
  const { signal: callerSignal, timeoutMs, ...rest } = options;
  const effectiveTimeout =
    typeof timeoutMs === "number" && timeoutMs > 0
      ? Math.min(timeoutMs, requestTimeoutMs === REQUEST_TIMEOUT_MS ? timeoutMs : requestTimeoutMs)
      : requestTimeoutMs;
  const controller = new AbortController();
  let timedOut = false;
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      const early = new Error("The operation was aborted.");
      early.name = "AbortError";
      return Promise.reject(early);
    }
    callerSignal.addEventListener("abort", onCallerAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, effectiveTimeout);
  const done = () => {
    clearTimeout(timer);
    if (callerSignal) callerSignal.removeEventListener("abort", onCallerAbort);
  };
  return fetch(url, { ...rest, signal: controller.signal }).then(
    (response) => {
      done();
      return response;
    },
    (error) => {
      done();
      if (timedOut) {
        throw new ApiError(
          "timeout",
          0,
          "The request timed out. Please check your connection and try again."
        );
      }
      throw error;
    }
  );
}

function toNetworkError(e, url) {
  // Our own timeout already carries the right shape; a caller abort is
  // rethrown untouched so cancellation is never misclassified; anything
  // else is an unreachable-backend failure as before.
  if (e instanceof ApiError) return e;
  if (e && e.name === "AbortError") throw e;
  const causeMessage = e?.message || String(e);
  // The body could not be encoded, so no request was ever sent: a client
  // problem, not a connection problem (and retrying cannot help).
  const notSent = /Unsupported FormData/i.test(causeMessage);
  if (typeof __DEV__ !== "undefined" && __DEV__) {
    console.warn("[API] Request failed without a response", {
      url: String(url || "").split("?")[0],
      sent: !notSent,
      name: e?.name || "Error",
      cause: causeMessage,
    });
  }
  const err = notSent
    ? new ApiError("config", 0, "The file could not be prepared for upload on this device.")
    : new ApiError(
        "offline",
        0,
        "No connection. Make sure the backend is running and reachable."
      );
  err.causeMessage = causeMessage;
  throw err;
}

function mapStatus(status) {
  if (status === 401) return "login";
  if (status === 403) return "denied";
  if (status === 404) return "missing";
  if (status === 400 || status === 413 || status === 422) return "validation";
  return "retry";
}

// ---- One automatic retry for read-only GET requests -------------------------
// The production API host sleeps when idle; its first request after a sleep can
// time out or fail to connect, and the user then saw "check your connection"
// although the server was fine a few seconds later. GETs are idempotent, so a
// single retry after a short pause is safe. Only timeout / offline / 5xx are
// retried — 4xx (auth, validation, missing) is final and surfaces at once.
let getRetryDelayMs = 2000;
export function __setGetRetryDelayMs(ms) {
  getRetryDelayMs = ms;
}
function isTransientError(e) {
  if (!(e instanceof ApiError)) return false;
  return e.kind === "timeout" || e.kind === "offline" || (e.status >= 500 && e.status < 600);
}
async function withGetRetry(run) {
  try {
    return await run();
  } catch (e) {
    if (!isTransientError(e)) throw e;
    await new Promise((r) => setTimeout(r, getRetryDelayMs));
    return run();
  }
}

function resolveEndpointUrl(path, params) {
  try {
    return buildApiUrl(path, params);
  } catch (e) {
    throw new ApiError(
      "config",
      0,
      e?.message,
      e?.message || "EXPO_PUBLIC_API_BASE_URL is not configured."
    );
  }
}

export async function apiGet(path, params = {}) {
  return withGetRetry(() => apiGetOnce(path, params));
}

async function apiGetOnce(path, params = {}) {
  const url = resolveEndpointUrl(path, params);
  let response;
  try {
    response = await fetchWithTimeout(url, { headers: { Accept: "application/json" } });
  } catch (e) {
    throw toNetworkError(e, url);
  }
  if (response.ok) return response.json();
  throw new ApiError(
    mapStatus(response.status),
    response.status,
    `Request failed (${response.status}).`,
  );
}

/**
 * Honest, user-facing text for a failed load. Only a genuine connectivity
 * failure (offline) mentions the connection; a timeout, a server error and
 * an auth problem each say what actually happened. `what` is e.g. "properties".
 */
export function describeLoadError(e, what = "data") {
  const kind = e && e.kind;
  const status = e && e.status;
  if (kind === "config") return (e && e.message) || "Backend API URL is not configured.";
  if (kind === "offline") return `Couldn't load ${what}. Check your connection and try again.`;
  if (kind === "timeout") return `The server is taking too long to respond. It may be waking up — try again in a moment.`;
  if (kind === "login") return `Your session has expired. Please log in again.`;
  if (status >= 500) return `The server had a problem loading ${what} (HTTP ${status}). Please try again.`;
  if (status) return `Couldn't load ${what} (HTTP ${status}). Please try again.`;
  return `Couldn't load ${what}. Please try again.`;
}

export function isApiError(e, kind) {
  return e instanceof ApiError && (kind === undefined || e.kind === kind);
}

/** Check connectivity to the live backend /health endpoint */
export async function checkBackendHealth() {
  try {
    const data = await apiGet("/health");
    return { ok: true, status: data?.status || "ok", url: API_BASE_URL };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || "Unreachable",
      url: API_BASE_URL,
    };
  }
}

// --- Optional auth (Phase 5) -------------------------------------------------
// In-memory Bearer token holder. No login UI exists yet, so this stays empty in
// the app until an auth flow sets it; all saved-API calls then authenticate.
// (Persistent storage + login screens belong to the auth phase, not this one.)
let _authTokenProvider = null;
let _authTokenCurrent = null;

export function setAuthTokenProvider(fn) {
  _authTokenProvider = fn;
}

export function setAuthToken(token) {
  _authTokenCurrent = token || null;
  _authTokenProvider = token ? async () => token : null;
}

/** Sync read for UI gating (may lag the provider by one set; never used for auth decisions). */
export function getAuthTokenSync() {
  return _authTokenCurrent;
}

async function authHeaders() {
  if (!_authTokenProvider)
    return _authTokenCurrent
      ? { Authorization: `Bearer ${_authTokenCurrent}` }
      : {};
  try {
    const token = await _authTokenProvider();
    _authTokenCurrent = token || null;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

// Called once when an authenticated request is refused with 401 and cannot be
// refreshed: the stored session token has expired or was revoked. AuthContext
// registers it to end the stale session (including clearing persistent storage)
// so the app shows the real logged-out state instead of failing on every
// protected request.
let _onUnauthorized = null;
export function setUnauthorizedHandler(fn) {
  _onUnauthorized = typeof fn === "function" ? fn : null;
}

// Optional single-flight refresh handler registered by AuthContext. When an
// authenticated request returns 401, concurrent requests share one refresh
// attempt and replay once if a new access token is issued.
let _refreshSessionHandler = null;
let _refreshInFlight = null;
export function setRefreshSessionHandler(fn) {
  _refreshSessionHandler = typeof fn === "function" ? fn : null;
  if (!_refreshSessionHandler) _refreshInFlight = null;
}

function runSharedRefresh() {
  if (!_refreshSessionHandler) {
    return Promise.resolve({ ok: false, reason: "no_refresh_token" });
  }
  if (_refreshInFlight) return _refreshInFlight;
  const p = Promise.resolve()
    .then(() => _refreshSessionHandler())
    .catch((error) => {
      const transient =
        !!error &&
        (error.kind === "offline" ||
          error.kind === "timeout" ||
          (error.status >= 500 && error.status < 600));
      return {
        ok: false,
        reason: transient ? "transient" : "error",
        transient,
        error,
      };
    })
    .finally(() => {
      if (_refreshInFlight === p) _refreshInFlight = null;
    });
  _refreshInFlight = p;
  return p;
}

function isCredentialAuthEndpoint(url) {
  return /\/auth\/((?:email\/)?otp\/|google($|\?)|refresh($|\?)|logout($|\?)|delete-account\/confirm($|\?))/.test(
    String(url || "")
  );
}

async function authedFetch(url, options = {}) {
  const { _retriedAfterRefresh = false, isMultipart = false, timeoutMs, ...fetchOptions } = options;
  const hasExplicitAuth = Boolean(fetchOptions.headers && fetchOptions.headers.Authorization);
  const defaultHeaders = isMultipart
    ? { Accept: "application/json" }
    : { Accept: "application/json", "Content-Type": "application/json" };
  const rawHeaders = {
    ...defaultHeaders,
    ...(await authHeaders()),
    ...(fetchOptions.headers || {}),
  };
  const headers = {};
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (value === undefined || value === null) continue;
    if (typeof value === "object") {
      throw new ApiError(
        "config",
        0,
        `Invalid header "${key}" for ${url}.`,
        `Invalid request header "${key}".`
      );
    }
    headers[key] = String(value);
  }
  let response;
  try {
    response = await fetchWithTimeout(url, { ...fetchOptions, timeoutMs, headers });
  } catch (e) {
    throw toNetworkError(e, url);
  }
  if (response.ok) {
    if (response.status === 204) return null;
    return response.json();
  }
  // Login / OTP / refresh / logout endpoints (or callers passing an explicit
  // Authorization snapshot, such as post-logout push deactivation) handle 401
  // locally instead of triggering auto-refresh or clearing the new session.
  if (
    response.status === 401 &&
    headers.Authorization &&
    !hasExplicitAuth &&
    !isCredentialAuthEndpoint(url)
  ) {
    if (!_retriedAfterRefresh && _refreshSessionHandler) {
      const refreshResult = await runSharedRefresh();
      if (refreshResult && refreshResult.ok && refreshResult.accessToken) {
        const nextHeaders = { ...(fetchOptions.headers || {}) };
        delete nextHeaders.Authorization;
        return authedFetch(url, {
          ...fetchOptions,
          isMultipart,
          timeoutMs,
          headers: nextHeaders,
          _retriedAfterRefresh: true,
        });
      }
      if (refreshResult && refreshResult.transient && refreshResult.error) {
        throw refreshResult.error;
      }
    }
    if (_onUnauthorized) {
      try {
        _onUnauthorized();
      } catch {
        // the handler must never mask the original error
      }
    }
  }
  throw await toHttpError(response);
}

/**
 * Non-OK response -> ApiError. The `message` stays the generic
 * request-failure text (the UI keeps branching on its own fixed strings),
 * while the backend's own `detail` field — when the error body is a JSON
 * object carrying one — is attached as `ApiError.detail` for flows that
 * need the server's reason (e.g. GOOGLE_UNKNOWN, the restricted test-login
 * 404 for a phone with no account). The raw body is never logged; only
 * this structured field propagates to the caller.
 */
async function toHttpError(response) {
  let serverDetail;
  let serverData;
  try {
    const body = await response.json();
    serverDetail =
      body && typeof body.detail === "string" ? body.detail : undefined;
    // Structured reasons (e.g. 402 BUYER_PLAN_REQUIRED) ride on `.data` so
    // `.detail` stays a display-safe string for existing callers.
    if (body && body.detail && typeof body.detail === "object" && !Array.isArray(body.detail)) {
      serverData = body.detail;
    }
  } catch {
    // Non-JSON (or empty) error body (e.g. Nginx 413/502/504 HTML response).
  }
  if (!serverDetail && response.status === 413) {
    serverDetail = "Photo exceeds the server upload size limit.";
  }
  const err = new ApiError(
    mapStatus(response.status),
    response.status,
    serverDetail,
    `Request failed (${response.status}).`,
  );
  const retryAfterRaw = response?.headers?.get?.("retry-after");
  if (retryAfterRaw !== null && retryAfterRaw !== undefined && retryAfterRaw !== "") {
    const parsed = Number(retryAfterRaw);
    if (Number.isFinite(parsed) && parsed > 0) {
      err.retryAfter = Math.ceil(parsed);
    }
  }
  if (serverData) err.data = serverData;
  return err;
}

export async function apiPost(path, body, extraHeaders) {
  return authedFetch(resolveEndpointUrl(path), {
    method: "POST",
    headers: extraHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function apiUploadAuth(path, formData, extraHeaders, timeoutMs = UPLOAD_TIMEOUT_MS) {
  return authedFetch(resolveEndpointUrl(path), {
    method: "POST",
    isMultipart: true,
    timeoutMs,
    headers: extraHeaders,
    body: formData,
  });
}

export async function apiDelete(path, extraHeaders) {
  return authedFetch(resolveEndpointUrl(path), {
    method: "DELETE",
    headers: extraHeaders,
  });
}

export async function apiPutAuth(path, body) {
  return authedFetch(resolveEndpointUrl(path), {
    method: "PUT",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function apiPatchAuth(path, body) {
  return authedFetch(resolveEndpointUrl(path), {
    method: "PATCH",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function apiGetAuth(path, params = {}) {
  const url = resolveEndpointUrl(path, params);
  return withGetRetry(() => authedFetch(url, { method: "GET" }));
}
