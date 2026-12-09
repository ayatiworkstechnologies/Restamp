/**
 * District-based Dealer coverage: pure helpers (no React, testable from
 * scripts/dealer-district-coverage.test.mjs). Mirrors the website's
 * src/lib/dealerCoverage.ts so both clients group and filter identically.
 *
 * The backend (GET /locations/agent-groups) returns ONLY PIN codes in
 * districts Admin has made live; unverified/unpublished PINs never arrive.
 * State and district organise and filter; the purchasable unit is the PIN.
 */

const norm = (v) => String(v || "").trim().toLowerCase();
const isAll = (v) => !v || v === "All";

/** Sorted state names present in the catalogue. */
export function stateOptions(items) {
  const list = Array.isArray(items) ? items : [];
  return Array.from(new Set(list.map((g) => g?.state || "").filter(Boolean))).sort();
}

/** Sorted district names, limited to `state` when one is chosen. */
export function districtOptions(items, state) {
  const list = Array.isArray(items) ? items : [];
  const s = isAll(state) ? null : norm(state);
  return Array.from(
    new Set(list.filter((g) => !s || norm(g?.state) === s).map((g) => g?.district || "").filter(Boolean))
  ).sort();
}

/** PIN / locality search plus state and district filters. */
export function filterPins(items, { query = "", state = null, district = null } = {}) {
  const list = Array.isArray(items) ? items : [];
  const q = norm(query);
  const key = q.replace(/[^a-z0-9]/g, "");
  const s = isAll(state) ? null : norm(state);
  const d = isAll(district) ? null : norm(district);
  return list.filter((g) => {
    if (s && norm(g.state) !== s) return false;
    if (d && norm(g.district) !== d) return false;
    if (!q) return true;
    if (String(g.pincode || "").includes(q) || norm(g.primary_name).includes(q) || norm(g.display_name).includes(q)) {
      return true;
    }
    return (g.localities || []).some((n) => {
      const low = String(n).toLowerCase();
      return low.includes(q) || (!!key && low.replace(/[^a-z0-9]/g, "").includes(key));
    });
  });
}

/** [{ state, districts: [{ district, pins: [...] }] }], alphabetical, PINs ascending. */
export function groupPins(items) {
  const tree = new Map();
  for (const g of Array.isArray(items) ? items : []) {
    const s = g.state || "Other";
    const d = g.district || "Other";
    if (!tree.has(s)) tree.set(s, new Map());
    const ds = tree.get(s);
    if (!ds.has(d)) ds.set(d, []);
    ds.get(d).push(g);
  }
  return Array.from(tree.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([state, ds]) => ({
      state,
      districts: Array.from(ds.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([district, pins]) => ({
          district,
          pins: [...pins].sort((a, b) => String(a.pincode).localeCompare(String(b.pincode))),
        })),
    }));
}

/** True when a state or district filter narrows the list (no top-N cap then). */
export function hasLocationFilter({ state, district } = {}) {
  return !isAll(state) || !isAll(district);
}
