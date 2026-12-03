/**
 * Centralized RESTAMP Mobile API Configuration.
 *
 * Single source of truth for the RESTAMP backend base URL, configured
 * exclusively through `EXPO_PUBLIC_API_BASE_URL` in `.env` / `.env.local`
 * (or build-time EAS/shell environment variables).
 *
 * Environment switching behavior:
 * - Expo Web (`expo start --web` / `expo export -p web`), Android, and iOS
 *   inline `process.env.EXPO_PUBLIC_API_BASE_URL` at Metro bundle time.
 * - Changing `EXPO_PUBLIC_API_BASE_URL` requires restarting Metro with cache
 *   clear (`npx expo start -c`) or creating a new native/EAS build.
 * - Never store secrets, private API keys, or DB credentials in `EXPO_PUBLIC_*`.
 */

export function trimTrailingSlashes(url) {
  return String(url || "").trim().replace(/\/+$/, "");
}

function stripIpv6Brackets(host) {
  return String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
}

export function parseHttpUrl(raw) {
  const cleaned = trimTrailingSlashes(raw);
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname) return null;
    return {
      href: trimTrailingSlashes(parsed.toString()),
      protocol: parsed.protocol,
      hostname: stripIpv6Brackets(parsed.hostname),
      port: parsed.port || "",
    };
  } catch {
    return null;
  }
}

/** True for loopback hosts only (fails closed on malformed URLs). */
export function isLocalHostUrl(url) {
  const parsed = parseHttpUrl(url);
  if (!parsed) return false;
  const host = parsed.hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

/** True for RFC1918 / link-local / mDNS private LAN hosts. */
export function isPrivateLanHost(hostname) {
  const host = stripIpv6Brackets(hostname);
  if (!host) return false;
  if (host.endsWith(".local")) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
  if (m172) {
    const second = Number(m172[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

export function isPrivateLanUrl(url) {
  const parsed = parseHttpUrl(url);
  return parsed ? isPrivateLanHost(parsed.hostname) : false;
}

/** True only for public https:// origins safe for release/production bundles. */
export function isProductionSafeUrl(url) {
  const parsed = parseHttpUrl(url);
  if (!parsed) return false;
  if (parsed.protocol !== "https:") return false;
  if (isLocalHostUrl(url) || isPrivateLanHost(parsed.hostname)) return false;
  return true;
}

function readIsDev() {
  if (typeof __DEV__ !== "undefined") return !!__DEV__;
  // Fail toward production when __DEV__ is absent (release / SSR / node checks).
  return false;
}

/**
 * Resolve and validate the single canonical backend API configuration from
 * EXPO_PUBLIC_API_BASE_URL without hardcoded backend domains or silent overrides.
 */
export function resolveApiConfig({
  envUrl,
  isDev = readIsDev(),
  appEnv = _envAppEnv,
} = {}) {
  const normAppEnv = String(appEnv || "").trim().toLowerCase();
  const isPreview = !isDev && normAppEnv === "preview";
  const isProduction = !isDev && !isPreview;
  const rawEnv = trimTrailingSlashes(envUrl);
  if (!rawEnv) {
    const msg =
      "[RESTAMP] EXPO_PUBLIC_API_BASE_URL is not configured. Set EXPO_PUBLIC_API_BASE_URL in .env and restart Expo.";
    return {
      url: "",
      valid: false,
      source: "missing-env",
      isProduction,
      isPreview,
      error: msg,
      warning: msg,
    };
  }

  const parsedEnv = parseHttpUrl(rawEnv);
  if (!parsedEnv) {
    const msg = `[RESTAMP] Invalid EXPO_PUBLIC_API_BASE_URL "${rawEnv}". Expected http(s)://host[:port].`;
    return {
      url: "",
      valid: false,
      source: "invalid-env",
      isProduction,
      isPreview,
      error: msg,
      warning: msg,
    };
  }

  if (isPreview) {
    const previewSafe =
      isProductionSafeUrl(parsedEnv.href) ||
      isPrivateLanUrl(parsedEnv.href) ||
      isLocalHostUrl(parsedEnv.href);
    if (!previewSafe) {
      const msg = `[RESTAMP] Preview builds require HTTPS or a private LAN/local EXPO_PUBLIC_API_BASE_URL ("${rawEnv}").`;
      return {
        url: "",
        valid: false,
        source: "rejected-unsafe-preview-env",
        isProduction: false,
        isPreview: true,
        error: msg,
        warning: msg,
      };
    }
    return {
      url: parsedEnv.href,
      valid: true,
      source: "env-preview",
      isProduction: false,
      isPreview: true,
      error: null,
      warning: null,
    };
  }

  if (isProduction && !isProductionSafeUrl(parsedEnv.href)) {
    const msg = `[RESTAMP] Production builds forbid non-HTTPS or local/LAN EXPO_PUBLIC_API_BASE_URL ("${rawEnv}").`;
    return {
      url: "",
      valid: false,
      source: "rejected-unsafe-prod-env",
      isProduction: true,
      isPreview: false,
      error: msg,
      warning: msg,
    };
  }

  return {
    url: parsedEnv.href,
    valid: true,
    source: isDev ? "env-dev" : "env-prod",
    isProduction,
    isPreview: false,
    error: null,
    warning: null,
  };
}

export function resolveApiBaseUrl(options = {}) {
  return resolveApiConfig(options).url;
}

export function validateApiConfig(options = {}) {
  const config = resolveApiConfig(options);
  return { valid: config.valid, error: config.error, config };
}

// Static dot-access is required so Expo/Metro inlines EXPO_PUBLIC_* at bundle time.
const _envApiBaseUrl =
  typeof process !== "undefined" && process.env
    ? process.env.EXPO_PUBLIC_API_BASE_URL || ""
    : "";
const _envAppEnv =
  typeof process !== "undefined" && process.env
    ? process.env.EXPO_PUBLIC_APP_ENV || ""
    : "";

export const API_CONFIG = resolveApiConfig({
  envUrl: _envApiBaseUrl,
  isDev: readIsDev(),
  appEnv: _envAppEnv,
});

export const API_BASE_URL = API_CONFIG.url;

if (!API_CONFIG.valid && API_CONFIG.error) {
  console.error(API_CONFIG.error);
}

/**
 * Ensure a canonical, valid API base URL is configured before sending requests.
 */
export function assertApiBaseUrl(baseUrl = API_BASE_URL) {
  const explicit = trimTrailingSlashes(baseUrl);
  if (explicit && parseHttpUrl(explicit)) {
    return explicit;
  }
  const msg =
    API_CONFIG.error ||
    "[RESTAMP] EXPO_PUBLIC_API_BASE_URL is not configured. Set EXPO_PUBLIC_API_BASE_URL in .env and restart Expo.";
  throw new Error(msg);
}

/**
 * Construct a normalized backend endpoint URL without duplicate or missing slashes.
 */
export function buildApiUrl(path = "", params = {}, baseUrl = API_BASE_URL) {
  const cleanBase = assertApiBaseUrl(baseUrl);
  const rawPath = String(path || "").trim();
  const normalizedPath = rawPath ? `/${rawPath.replace(/^\/+/, "")}` : "";
  const qs = Object.entries(params || {})
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  return `${cleanBase}${normalizedPath}${qs ? `?${qs}` : ""}`;
}

/**
 * Resolve backend media/photo URLs cleanly: full http(s) URLs stay intact
 * (excluding test placeholders), while relative backend paths resolve via API_BASE_URL.
 */
export function resolveMediaUrl(rawUrl, baseUrl = API_BASE_URL) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes("seed.local")) return null;
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
  if (trimmed.startsWith("/")) {
    return buildApiUrl(trimmed, {}, baseUrl);
  }
  return null;
}
