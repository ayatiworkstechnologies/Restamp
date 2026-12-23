/**
 * Authenticated user location API & lightweight local cache (personalization only,
 * never used to restrict property search results).
 */
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { apiDelete, apiGetAuth, apiPutAuth } from "./client.js";

const STORAGE_KEY = "restamp_user_location_v1";
const SKIP_KEY = "restamp_user_location_skipped_v1";

const memoryCache = new Map();

async function storageGet(key) {
  try {
    if (Platform.OS === "web") {
      if (typeof localStorage !== "undefined") return localStorage.getItem(key);
      return memoryCache.get(key) ?? null;
    }
    return await SecureStore.getItemAsync(key);
  } catch {
    return memoryCache.get(key) ?? null;
  }
}

async function storageSet(key, value) {
  try {
    if (Platform.OS === "web") {
      if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
      else memoryCache.set(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch {
    memoryCache.set(key, value);
  }
}

async function storageRemove(key) {
  try {
    if (Platform.OS === "web") {
      if (typeof localStorage !== "undefined") localStorage.removeItem(key);
      memoryCache.delete(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  } catch {
    memoryCache.delete(key);
  }
}

export async function getMyLocation() {
  return apiGetAuth("/users/me/location");
}

export async function saveMyLocation(payload) {
  return apiPutAuth("/users/me/location", {
    country: "India",
    ...payload,
  });
}

export async function deleteMyLocation() {
  return apiDelete("/users/me/location");
}

export async function loadCachedUserLocation(userId) {
  const raw = await storageGet(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed) return null;
    if (userId != null && parsed.user_id != null && Number(parsed.user_id) !== Number(userId)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function saveCachedUserLocation(location) {
  if (!location) {
    await storageRemove(STORAGE_KEY);
    return;
  }
  await storageSet(STORAGE_KEY, JSON.stringify(location));
}

export async function clearCachedUserLocation() {
  await storageRemove(STORAGE_KEY);
}

export async function isLocationOnboardingSkipped(userId) {
  const raw = await storageGet(SKIP_KEY);
  if (!raw) return false;
  return userId != null ? raw === String(userId) : true;
}

export async function markLocationOnboardingSkipped(userId) {
  await storageSet(SKIP_KEY, userId != null ? String(userId) : "1");
}

export async function clearLocationOnboardingSkipped() {
  await storageRemove(SKIP_KEY);
}

export function formatShortUserLocation(loc) {
  if (!loc) return "";
  const parts = [loc.locality, loc.city || loc.district, loc.state].filter(
    (v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx
  );
  if (parts.length > 0) return parts.slice(0, 2).join(", ");
  return loc.formatted_address || loc.postal_code || "";
}
