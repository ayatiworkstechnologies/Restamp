/**
 * Secure session storage adapter for RESTAMP mobile auth.
 *
 * Uses Expo SecureStore (iOS Keychain / Android Keystore EncryptedSharedPreferences)
 * on native devices. On web (where SecureStore is unavailable), falls back to
 * browser sessionStorage — never ordinary AsyncStorage.
 */
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import {
  AUTH_STORAGE_KEYS,
  createAuthPersistence,
  decodeJwtExpiryMs,
  isTokenExpiringSoon,
} from "./authPersistenceCore.js";

const memoryFallback = new Map();
let testAdapterOverride = null;

export function __setAuthStorageAdapterForTests(adapter) {
  testAdapterOverride = adapter || null;
}

const memoryAdapter = {
  async getItem(key) {
    return memoryFallback.has(key) ? memoryFallback.get(key) : null;
  },
  async setItem(key, value) {
    memoryFallback.set(key, String(value));
  },
  async removeItem(key) {
    memoryFallback.delete(key);
  },
};

function getWebSessionStorageAdapter() {
  if (typeof sessionStorage === "undefined") return null;
  return {
    async getItem(key) {
      return sessionStorage.getItem(key);
    },
    async setItem(key, value) {
      sessionStorage.setItem(key, String(value));
    },
    async removeItem(key) {
      sessionStorage.removeItem(key);
    },
  };
}

const secureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

const nativeSecureStoreAdapter = {
  async getItem(key) {
    return SecureStore.getItemAsync(key, secureStoreOptions);
  },
  async setItem(key, value) {
    return SecureStore.setItemAsync(key, String(value), secureStoreOptions);
  },
  async removeItem(key) {
    return SecureStore.deleteItemAsync(key, secureStoreOptions);
  },
};

async function resolveStorageAdapter() {
  if (testAdapterOverride) return testAdapterOverride;
  if (Platform.OS !== "web") {
    try {
      if (await SecureStore.isAvailableAsync()) {
        return nativeSecureStoreAdapter;
      }
    } catch {
      // fall through cleanly if native availability check rejects
    }
  }
  const webAdapter = getWebSessionStorageAdapter();
  if (webAdapter) return webAdapter;
  return memoryAdapter;
}

const persistence = createAuthPersistence(resolveStorageAdapter);

export const saveAuthSession = persistence.saveSession;
export const updateAuthTokens = persistence.updateTokens;
export const updateAuthSessionMeta = persistence.updateSessionMeta;
export const loadAuthSession = persistence.loadSession;
export const clearAuthSession = persistence.clearSession;
export const loadRoleVisits = persistence.loadRoleVisits;
export const markRoleVisited = persistence.markRoleVisited;
export const mergeRoleVisits = persistence.mergeRoleVisits;

export { AUTH_STORAGE_KEYS, decodeJwtExpiryMs, isTokenExpiringSoon };
