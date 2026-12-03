/**
 * Public Pan-India location metadata endpoints (shared across Owner Add Property
 * and Buyer Discovery).
 */
import { apiGet } from "./client.js";

export async function fetchIndianStates() {
  const data = await apiGet("/locations/states");
  return Array.isArray(data?.items) ? data.items : [];
}

export async function fetchDiscoveryOptions({ state, district, city } = {}) {
  const params = {};
  if (state && String(state).trim()) params.state = String(state).trim();
  if (district && String(district).trim()) params.district = String(district).trim();
  if (city && String(city).trim()) params.city = String(city).trim();
  const data = await apiGet("/locations/discovery-options", params);
  return {
    states: Array.isArray(data?.states) ? data.states : [],
    districts: Array.isArray(data?.districts) ? data.districts : [],
    cities: Array.isArray(data?.cities) ? data.cities : [],
    localities: Array.isArray(data?.localities) ? data.localities : [],
    pincodes: Array.isArray(data?.pincodes) ? data.pincodes : [],
  };
}

/**
 * Hierarchical Add Property autocomplete (backend location chain). Each level
 * is scoped by its parent's database id, so suggestions never cross states or
 * districts. All return [] items on an empty result; errors propagate.
 */
export async function searchIndianStates(q) {
  const params = q && String(q).trim() ? { q: String(q).trim() } : {};
  const data = await apiGet("/locations/states", params);
  return Array.isArray(data?.items) ? data.items : [];
}

export async function searchDistricts(stateId, q) {
  if (!stateId) return [];
  const params = { state_id: stateId };
  if (q && String(q).trim()) params.q = String(q).trim();
  const data = await apiGet("/locations/districts", params);
  return Array.isArray(data?.items) ? data.items : [];
}

export async function searchLocalities(districtId, q) {
  if (!districtId) return [];
  const params = { district_id: districtId };
  if (q && String(q).trim()) params.q = String(q).trim();
  const data = await apiGet("/locations/localities", params);
  return Array.isArray(data?.items) ? data.items : [];
}

export async function searchPincodes({ stateId, districtId, localityId, q } = {}) {
  if (!districtId && !stateId) return [];
  const params = {};
  if (districtId) params.district_id = districtId;
  else params.state_id = stateId;
  if (localityId) params.locality_id = localityId;
  const digits = String(q || "").replace(/[^0-9]/g, "").slice(0, 6);
  if (digits) params.q = digits;
  const data = await apiGet("/locations/pincodes", params);
  return Array.isArray(data?.items) ? data.items : [];
}
