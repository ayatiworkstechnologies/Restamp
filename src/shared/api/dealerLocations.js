/**
 * Agent locations — the Agent Location Master (backend workbook), one option
 * per PIN code. The website uses the same endpoint, so both show the same
 * options; admin additions appear on the next load (no app release).
 *
 *   GET /locations/agent-groups?q=&state=&district=
 *     -> { items: [{ id, pincode, primary_name, state, district, localities[],
 *                    locality_count, display_name }], version, districts, states }
 *
 * The backend returns ONLY PIN codes of districts Admin has made live
 * (state -> district coverage). There is no local location catalogue.
 *
 * Selection values are labels "<primary> - <pincode>" — the same text the
 * backend reports for covered groups in GET /broker/plan `localities`, so
 * covered and selected items compare directly. toPlanChoice() converts them
 * to the stable group ids the server stores (older locality names are
 * passed through as names for compatibility).
 */
import { apiGet, apiGetAuth, getAuthTokenSync } from "./client.js";

const CACHE_MS = 60 * 1000;
let cache = { at: 0, items: null };

export const groupLabel = (g) => `${g.primary_name} - ${g.pincode}`;

/** All published agent location groups (cached briefly). Rejects on failure. */
export async function fetchAgentLocationGroups({ force = false, includeStatus = false } = {}) {
  const canUseAuthStatus = includeStatus && !!getAuthTokenSync();
  if (!force && !canUseAuthStatus && cache.items && Date.now() - cache.at < CACHE_MS) return cache.items;
  const data = canUseAuthStatus
    ? await apiGetAuth("/locations/agent-groups", { include_status: "true" })
    : await apiGet("/locations/agent-groups");
  const items = Array.isArray(data?.items) ? data.items : [];
  if (!canUseAuthStatus) {
    cache = { at: Date.now(), items };
  }
  return items;
}

/** Search across PIN code, primary name and every associated locality,
 *  optionally limited to one state (organisation filter only). */
export function filterAgentGroups(items, query, state) {
  const q = String(query || "").trim().toLowerCase();
  const key = q.replace(/[^a-z0-9]/g, "");
  const s = state ? String(state).trim().toLowerCase() : null;
  return items.filter((g) => {
    if (s && String(g.state || "").trim().toLowerCase() !== s) return false;
    if (!q) return true;
    if (g.pincode.includes(q) || g.primary_name.toLowerCase().includes(q)) return true;
    return (g.localities || []).some((n) => {
      const low = n.toLowerCase();
      return low.includes(q) || (key && low.replace(/[^a-z0-9]/g, "").includes(key));
    });
  });
}

/**
 * Split selected labels into { group_ids, localities } for the plan APIs:
 * labels of known groups become their stable ids; anything else (an older
 * app's locality name) stays a name.
 */
export async function toPlanChoice(labels) {
  const list = Array.isArray(labels) ? labels : [];
  let items = [];
  try {
    items = await fetchAgentLocationGroups();
  } catch {
    items = [];
  }
  const byLabel = new Map(items.filter((g) => g.id != null).map((g) => [groupLabel(g), g.id]));
  const group_ids = [];
  const localities = [];
  for (const l of list) {
    if (byLabel.has(l)) group_ids.push(byLabel.get(l));
    else localities.push(l);
  }
  return { group_ids, localities };
}
