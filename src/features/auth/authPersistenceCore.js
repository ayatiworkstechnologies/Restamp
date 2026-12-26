/**
 * Pure persistence & token lifecycle helpers for RESTAMP auth (no React Native
 * imports so plain Node test suites can exercise every path directly).
 *
 * Security & storage rules:
 * - Access token, optional refresh token, and compact session metadata are
 *   stored under separate keys so role/profile updates never overwrite tokens.
 * - Tokens are NEVER stored in plain AsyncStorage (native uses Expo SecureStore).
 * - Client-side JWT expiry decoding (`decodeJwtExpiryMs`) is strictly an
 *   optimization hint to refresh proactively when a refresh token exists;
 *   authentication & expiry enforcement always belong to the backend.
 */

export const AUTH_STORAGE_KEYS = {
  ACCESS_TOKEN: "restamp.auth.access_token",
  REFRESH_TOKEN: "restamp.auth.refresh_token",
  SESSION_META: "restamp.auth.session_meta",
  ROLE_VISITS: "restamp.auth.role_visits_v1",
};

export const DEFAULT_EXPIRY_SKEW_MS = 60 * 1000;

/**
 * Decode a JWT's `exp` claim in milliseconds as a local timing hint.
 * Returns null for opaque, missing, or malformed tokens.
 */
export function decodeJwtExpiryMs(token) {
  if (typeof token !== "string" || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const pad = normalized.length % 4;
    const padded = pad ? normalized + "=".repeat(4 - pad) : normalized;
    const decoded = typeof atob === "function" ? atob(padded) : null;
    if (!decoded) return null;
    const payload = JSON.parse(decoded);
    const exp = payload && Number(payload.exp);
    return Number.isFinite(exp) && exp > 0 ? exp * 1000 : null;
  } catch {
    return null;
  }
}

export function isTokenExpiringSoon(expiresAtMs, nowMs = Date.now(), skewMs = DEFAULT_EXPIRY_SKEW_MS) {
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= 0) return false;
  return nowMs + Math.max(0, skewMs) >= expiresAtMs;
}

function compactUserForStorage(user) {
  if (!user || typeof user !== "object") return null;
  const caps =
    user.capabilities && typeof user.capabilities === "object"
      ? {
          poster_type: user.capabilities.poster_type ?? null,
          owner: !!user.capabilities.owner,
          dealer: !!user.capabilities.dealer,
          poster_plan_status: user.capabilities.poster_plan_status ?? null,
          active_mode: user.capabilities.active_mode ?? null,
          available_roles: Array.isArray(user.capabilities.available_roles)
            ? user.capabilities.available_roles
            : [],
          switchable_roles: Array.isArray(user.capabilities.switchable_roles)
            ? user.capabilities.switchable_roles
            : [],
          pending_role: user.capabilities.pending_role ?? null,
        }
      : null;
  return {
    id: user.id ?? null,
    display_name: user.display_name ?? "",
    role: user.role ?? null,
    pending_role: user.pending_role ?? null,
    available_roles: Array.isArray(user.available_roles) ? user.available_roles : [],
    providers: Array.isArray(user.providers) ? user.providers : [],
    is_admin: !!user.is_admin,
    phone: user.phone ?? "",
    countryCode: user.countryCode ?? "",
    firstName: user.firstName ?? "",
    lastName: user.lastName ?? "",
    name: user.name ?? "",
    isProfileComplete: !!user.isProfileComplete,
    email: user.email ?? null,
    email_verified: !!user.email_verified,
    verified: !!user.verified,
    capabilities: caps,
  };
}

function computeExpiresAtMs(accessToken, expiresInSeconds, nowMs = Date.now()) {
  const sec = Number(expiresInSeconds);
  if (Number.isFinite(sec) && sec > 0) {
    return nowMs + sec * 1000;
  }
  return decodeJwtExpiryMs(accessToken);
}

/**
 * Build serialized persistent session operations around a pluggable async
 * key-value storage adapter (`{ getItem, setItem, removeItem }`).
 */
export function createAuthPersistence(getAdapter) {
  let queue = Promise.resolve();
  const enqueue = (task) => {
    const next = queue.then(task, task);
    queue = next.catch(() => {});
    return next;
  };

  async function safeGet(adapter, key) {
    try {
      const val = await adapter.getItem(key);
      return typeof val === "string" && val.length > 0 ? val : null;
    } catch {
      return null;
    }
  }

  async function safeSet(adapter, key, value) {
    await adapter.setItem(key, String(value));
  }

  async function safeRemove(adapter, key) {
    try {
      await adapter.removeItem(key);
    } catch {
      // ignore missing/locked entries during cleanup
    }
  }

  function saveSession({ accessToken, refreshToken, expiresIn, user, local, nowMs = Date.now() }) {
    return enqueue(async () => {
      if (typeof accessToken !== "string" || !accessToken) {
        throw new Error("Cannot persist session without accessToken");
      }
      const adapter = await getAdapter();
      const meta = {
        version: 1,
        userId: user?.id ?? null,
        role: user?.role ?? null,
        capabilities: user?.capabilities ?? null,
        user: compactUserForStorage(user),
        local: local
          ? {
              phone: local.phone || "",
              countryCode: local.countryCode || "",
            }
          : null,
        expiresAtMs: computeExpiresAtMs(accessToken, expiresIn, nowMs),
        updatedAtMs: nowMs,
      };
      await safeSet(adapter, AUTH_STORAGE_KEYS.ACCESS_TOKEN, accessToken);
      if (typeof refreshToken === "string" && refreshToken.length > 0) {
        await safeSet(adapter, AUTH_STORAGE_KEYS.REFRESH_TOKEN, refreshToken);
      } else {
        await safeRemove(adapter, AUTH_STORAGE_KEYS.REFRESH_TOKEN);
      }
      await safeSet(adapter, AUTH_STORAGE_KEYS.SESSION_META, JSON.stringify(meta));
      return meta;
    });
  }

  function updateTokens({ accessToken, refreshToken, expiresIn, role, nowMs = Date.now() }) {
    return enqueue(async () => {
      if (typeof accessToken !== "string" || !accessToken) return null;
      const adapter = await getAdapter();
      await safeSet(adapter, AUTH_STORAGE_KEYS.ACCESS_TOKEN, accessToken);
      if (typeof refreshToken === "string" && refreshToken.length > 0) {
        await safeSet(adapter, AUTH_STORAGE_KEYS.REFRESH_TOKEN, refreshToken);
      }
      const rawMeta = await safeGet(adapter, AUTH_STORAGE_KEYS.SESSION_META);
      let parsed = null;
      if (rawMeta) {
        try {
          parsed = JSON.parse(rawMeta);
        } catch {
          parsed = null;
        }
      }
      const nextRole = role !== undefined ? role : parsed?.role ?? null;
      const nextMeta = {
        ...(parsed && typeof parsed === "object" ? parsed : { version: 1 }),
        role: nextRole,
        user: parsed?.user
          ? { ...parsed.user, ...(role !== undefined ? { role } : {}) }
          : parsed?.user ?? null,
        expiresAtMs: computeExpiresAtMs(accessToken, expiresIn, nowMs),
        updatedAtMs: nowMs,
      };
      await safeSet(adapter, AUTH_STORAGE_KEYS.SESSION_META, JSON.stringify(nextMeta));
      return nextMeta;
    });
  }

  function updateSessionMeta({ user, role, capabilities, local, nowMs = Date.now() } = {}) {
    return enqueue(async () => {
      const adapter = await getAdapter();
      const [accessToken, rawMeta] = await Promise.all([
        safeGet(adapter, AUTH_STORAGE_KEYS.ACCESS_TOKEN),
        safeGet(adapter, AUTH_STORAGE_KEYS.SESSION_META),
      ]);
      // Never create or resurrect metadata after logout cleared tokens.
      if (!accessToken) return null;

      let prev = null;
      if (rawMeta) {
        try {
          prev = JSON.parse(rawMeta);
        } catch {
          prev = null;
        }
      }
      const base = prev && typeof prev === "object" ? prev : { version: 1 };
      const compact = user ? compactUserForStorage(user) : base.user || null;
      const nextRole =
        role !== undefined
          ? role
          : compact && compact.role !== undefined
            ? compact.role
            : base.role ?? null;
      const nextCaps =
        capabilities !== undefined
          ? capabilities
          : compact && compact.capabilities !== undefined
            ? compact.capabilities
            : base.capabilities ?? null;

      const nextMeta = {
        ...base,
        version: 1,
        userId: compact?.id ?? base.userId ?? null,
        role: nextRole,
        capabilities: nextCaps,
        user: compact
          ? {
              ...compact,
              role: nextRole,
              capabilities: nextCaps,
            }
          : null,
        local: local !== undefined ? local : base.local ?? null,
        updatedAtMs: nowMs,
      };
      await safeSet(adapter, AUTH_STORAGE_KEYS.SESSION_META, JSON.stringify(nextMeta));
      return nextMeta;
    });
  }

  function loadSession() {
    return enqueue(async () => {
      const adapter = await getAdapter();
      const [accessToken, refreshToken, rawMeta] = await Promise.all([
        safeGet(adapter, AUTH_STORAGE_KEYS.ACCESS_TOKEN),
        safeGet(adapter, AUTH_STORAGE_KEYS.REFRESH_TOKEN),
        safeGet(adapter, AUTH_STORAGE_KEYS.SESSION_META),
      ]);
      if (!accessToken && !refreshToken) {
        if (rawMeta) await safeRemove(adapter, AUTH_STORAGE_KEYS.SESSION_META);
        return null;
      }
      let meta = null;
      if (rawMeta) {
        try {
          const parsed = JSON.parse(rawMeta);
          if (parsed && typeof parsed === "object") meta = parsed;
        } catch {
          meta = null;
        }
      }
      const expiresAtMs =
        meta && Number.isFinite(Number(meta.expiresAtMs))
          ? Number(meta.expiresAtMs)
          : decodeJwtExpiryMs(accessToken);
      return {
        accessToken,
        refreshToken,
        meta,
        expiresAtMs,
      };
    });
  }

  function clearSession() {
    return enqueue(async () => {
      const adapter = await getAdapter();
      await Promise.allSettled([
        safeRemove(adapter, AUTH_STORAGE_KEYS.ACCESS_TOKEN),
        safeRemove(adapter, AUTH_STORAGE_KEYS.REFRESH_TOKEN),
        safeRemove(adapter, AUTH_STORAGE_KEYS.SESSION_META),
      ]);
    });
  }

  async function readAllRoleVisits(adapter) {
    const raw = await safeGet(adapter, AUTH_STORAGE_KEYS.ROLE_VISITS);
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function loadRoleVisits(userId) {
    return enqueue(async () => {
      if (userId == null) return {};
      const adapter = await getAdapter();
      const all = await readAllRoleVisits(adapter);
      const entry = all[String(userId)];
      return entry && typeof entry === "object" ? { ...entry } : {};
    });
  }

  function markRoleVisited(userId, role) {
    return enqueue(async () => {
      if (userId == null || !role) return {};
      const norm = String(role).trim().toUpperCase();
      const key = norm === "DEALER" || norm === "AGENT" ? "BROKER" : norm;
      if (key !== "BUYER" && key !== "OWNER" && key !== "BROKER") return {};
      const adapter = await getAdapter();
      const all = await readAllRoleVisits(adapter);
      const uid = String(userId);
      const cur = all[uid] && typeof all[uid] === "object" ? all[uid] : {};
      if (cur[key] === true) return { ...cur };
      const nextUserVisits = { ...cur, [key]: true };
      all[uid] = nextUserVisits;
      await safeSet(adapter, AUTH_STORAGE_KEYS.ROLE_VISITS, JSON.stringify(all));
      return nextUserVisits;
    });
  }

  function mergeRoleVisits(userId, visitsMap) {
    return enqueue(async () => {
      if (userId == null || !visitsMap || typeof visitsMap !== "object") return {};
      const adapter = await getAdapter();
      const all = await readAllRoleVisits(adapter);
      const uid = String(userId);
      const cur = all[uid] && typeof all[uid] === "object" ? all[uid] : {};
      let changed = false;
      const next = { ...cur };
      for (const [k, v] of Object.entries(visitsMap)) {
        if (v === true && (k === "BUYER" || k === "OWNER" || k === "BROKER") && next[k] !== true) {
          next[k] = true;
          changed = true;
        }
      }
      if (changed) {
        all[uid] = next;
        await safeSet(adapter, AUTH_STORAGE_KEYS.ROLE_VISITS, JSON.stringify(all));
      }
      return next;
    });
  }

  return {
    saveSession,
    updateTokens,
    updateSessionMeta,
    loadSession,
    clearSession,
    loadRoleVisits,
    markRoleVisited,
    mergeRoleVisits,
  };
}
