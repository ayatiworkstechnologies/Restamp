/**
 * RESTAMP Dealer plans — sold PER PIN-CODE GROUP (30-day & 60-day options; PIN
 * groups from GET /locations/agent-groups, all localities grouped under each PIN).
 *
 * Live pricing is ALWAYS fetched from the backend (`GET /broker/pricing`).
 * This module deliberately holds NO hardcoded ₹200 / ₹300 live pricing constants.
 */

export const MAX_DEALER_PINCODES = 50;
export const DEFAULT_TOP_DEALER_PINS = 10;

export const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN")}`;

export const inrFromPaise = (paise) => {
  const rupees = Number(paise || 0) / 100;
  return `₹${rupees.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
};

export const DEALER_PLAN_DURATIONS = [
  {
    id: "RESTAMP_AGENT_PIN_30",
    code: "RESTAMP_AGENT_PIN_30",
    kind: "dealer",
    name: "Dealer 30 Days",
    days: 30,
    validity: "30 Days",
    tabLabel: "30 Days",
    listingLimit: 0,
    features: ["Sales Hub access in chosen PIN codes", "Owner numbers in your PINs", "Unlimited Leads"],
  },
  {
    id: "RESTAMP_AGENT_PIN_60",
    code: "RESTAMP_AGENT_PIN_60",
    kind: "dealer",
    name: "Dealer 60 Days",
    days: 60,
    validity: "60 Days",
    tabLabel: "60 Days",
    listingLimit: 0,
    features: ["Sales Hub access in chosen PIN codes", "Owner numbers in your PINs", "Unlimited Leads"],
  },
];

// Kept exported for legacy catalogue lookups (OwnerContext / OwnerProfileScreen);
// intentionally carries NO hardcoded live rupee price.
export const DEALER_PLANS_LIST = DEALER_PLAN_DURATIONS;

/** Canonical display string for a PIN group: "<localities> - <pincode>". */
export function groupDisplayName(group) {
  if (!group) return "";
  if (typeof group.display_name === "string" && group.display_name.trim()) {
    return group.display_name.trim();
  }
  const locs = Array.isArray(group.localities) ? group.localities.filter(Boolean) : [];
  const label = locs.length ? locs.join(", ") : group.primary_name || group.primary || "";
  return group.pincode ? `${label} - ${group.pincode}` : label;
}

/**
 * Case-insensitive alphabetical sort across the full dataset by `display_name`.
 * Uses `en` locale collation (`sensitivity: "base"`) so e.g. "Alandur, Butt Road..."
 * sorts before "Alandur North, ...", with deterministic lowercase fallback.
 */
export function sortDealerPinGroups(items) {
  const list = Array.isArray(items) ? [...items] : [];
  return list.sort((a, b) => {
    const da = groupDisplayName(a);
    const db = groupDisplayName(b);
    const cmp = da.localeCompare(db, "en", { sensitivity: "base" });
    if (cmp !== 0) return cmp;
    return da.toLowerCase().localeCompare(db.toLowerCase());
  });
}

/** Search across ALL backend PIN groups (`display_name`, `primary_name`, `pincode`,
 * and every locality inside `localities`), returning alphabetically sorted results.
 * When `previewLimit` is a positive number and search is empty, returns that slice;
 * otherwise returns all matching groups.
 */
export function filterAndPreviewDealerPinGroups(items, query = "", { previewLimit = null } = {}) {
  const sorted = sortDealerPinGroups(items);
  const q = String(query || "").trim().toLowerCase();
  if (!q) {
    return typeof previewLimit === "number" && previewLimit > 0
      ? sorted.slice(0, previewLimit)
      : sorted;
  }
  return filterGroupsByQuery(sorted, q);
}

function filterGroupsByQuery(list, q) {
  const key = q.replace(/[^a-z0-9]/g, "");
  return list.filter((g) => {
    const dn = groupDisplayName(g).toLowerCase();
    const pn = String(g.primary_name || g.primary || "").toLowerCase();
    const pin = String(g.pincode || "").toLowerCase();
    const localities = Array.isArray(g.localities) ? g.localities : [];
    if (pin.includes(q) || pn.includes(q) || dn.includes(q)) return true;
    return localities.some((loc) => {
      const low = String(loc || "").toLowerCase();
      return low.includes(q) || (key && low.replace(/[^a-z0-9]/g, "").includes(key));
    });
  });
}

function groupLocalityCount(group) {
  if (typeof group?.locality_count === "number" && Number.isFinite(group.locality_count)) {
    return group.locality_count;
  }
  return Array.isArray(group?.localities) ? group.localities.filter(Boolean).length : 0;
}

/**
 * Rank PIN groups by highest locality_count descending, then PIN code ascending.
 */
export function sortDealerPinGroupsByLocalityCount(items) {
  const list = Array.isArray(items) ? [...items] : [];
  return list.sort((a, b) => {
    const diff = groupLocalityCount(b) - groupLocalityCount(a);
    if (diff !== 0) return diff;
    const pinCmp = String(a?.pincode || "").localeCompare(String(b?.pincode || ""), "en", { numeric: true });
    if (pinCmp !== 0) return pinCmp;
    return groupDisplayName(a).localeCompare(groupDisplayName(b), "en", { sensitivity: "base" });
  });
}

/**
 * Show only the top `topLimit` (default 10) PIN groups ranked by locality count
 * when search is empty, while searching across the complete dataset when `query` is entered.
 */
export function rankAndFilterDealerPinGroups(items, query = "", { topLimit = DEFAULT_TOP_DEALER_PINS } = {}) {
  const ranked = sortDealerPinGroupsByLocalityCount(items);
  const q = String(query || "").trim().toLowerCase();
  if (!q) {
    return typeof topLimit === "number" && topLimit > 0 ? ranked.slice(0, topLimit) : ranked;
  }
  return filterGroupsByQuery(ranked, q);
}

/** Extract a 6-digit PIN code from a location object or label string. */
export function extractDealerPincode(item) {
  if (!item) return "";
  if (typeof item === "object") {
    const rawPin = String(item.pincode || (Array.isArray(item.pincodes) && item.pincodes[0]) || "").trim();
    if (/^\d{6}$/.test(rawPin)) return rawPin;
    const label = String(item.display_name || item.location || item.name || "");
    const m = /\b(\d{6})\b/.exec(label);
    return m ? m[1] : rawPin;
  }
  const m = /\b(\d{6})\b/.exec(String(item));
  return m ? m[1] : "";
}

/** Toggle a backend group ID cleanly without duplicates, bounded by MAX_DEALER_PINCODES. */
export function toggleDealerPinGroupId(selectedIds, groupId, maxCount = MAX_DEALER_PINCODES) {
  const list = Array.isArray(selectedIds) ? selectedIds : [];
  if (groupId == null) return list;
  const exists = list.includes(groupId);
  if (exists) return list.filter((id) => id !== groupId);
  if (list.length >= maxCount) return list;
  return [...list, groupId];
}

/** False when the PIN group already belongs to an active dealer subscription. */
export function isDealerPinGroupSelectable(group) {
  if (!group) return false;
  if (group.selectable === false) return false;
  if (group.is_active_subscription === true) return false;
  if (String(group.subscription_status || "").toUpperCase() === "ACTIVE") return false;
  return true;
}

/** Return selectable group IDs matching `rawPincode` (6 digits), or []. */
export function findMatchingDealerPinGroupIds(groups, rawPincode) {
  const digits = String(rawPincode || "").replace(/\D/g, "");
  if (digits.length !== 6) return [];
  return (Array.isArray(groups) ? groups : [])
    .filter(
      (g) =>
        isDealerPinGroupSelectable(g) &&
        g.id != null &&
        extractDealerPincode(g) === digits
    )
    .map((g) => g.id);
}

/** Format an ISO subscription timestamp cleanly as e.g. "04 Dec 2026". */
export function formatDealerSubscriptionDate(iso) {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  try {
    return dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  } catch {
    return dt.toISOString().slice(0, 10);
  }
}

/** Human-readable remaining validity text derived strictly from backend values. */
export function formatRemainingValidityLabel(remainingDays, remainingHours = null) {
  if (typeof remainingDays !== "number" || !Number.isFinite(remainingDays) || remainingDays <= 0) {
    return "Expired";
  }
  if (remainingDays === 1 && typeof remainingHours === "number" && remainingHours > 0 && remainingHours < 24) {
    return `${remainingHours} hr${remainingHours === 1 ? "" : "s"} left`;
  }
  return `${remainingDays} day${remainingDays === 1 ? "" : "s"} left`;
}

/** Shape dashboard card state: active count, first 5 active locations, and `more...` flag. */
export function buildDashboardPurchasedSummary(data) {
  const active = Array.isArray(data?.active) ? data.active : [];
  const expired = Array.isArray(data?.expired) ? data.expired : [];
  const activeCount = typeof data?.active_count === "number" ? data.active_count : active.length;
  const expiredCount = typeof data?.expired_count === "number" ? data.expired_count : expired.length;
  return {
    activeCount,
    expiredCount,
    isEmpty: activeCount === 0,
    previewLocations: active.slice(0, 5),
    hasMore: activeCount > 5,
    countLabel: `${activeCount} ${activeCount === 1 ? "Location" : "Locations"}`,
  };
}

/**
 * Compute display total in paise: selected_pin_count * price_per_pin_paise.
 * Returns null if `pricePerPinPaise` is unavailable (e.g. pricing failed to load).
 */
export function calculateDealerPinTotalPaise(pricePerPinPaise, selectedPinCount) {
  if (typeof pricePerPinPaise !== "number" || !Number.isFinite(pricePerPinPaise) || pricePerPinPaise <= 0) {
    return null;
  }
  const count = Math.max(0, Number(selectedPinCount || 0));
  return count * pricePerPinPaise;
}

/**
 * Pure presentation state for the sticky Dealer payment bar.
 * Hidden whenever zero locations are selected so no space is reserved.
 */
export function getDealerPaymentSummary({
  selectedCount = 0,
  pricePerPinPaise = null,
  validity = "30 Days",
  pricingLoading = false,
  pricingError = null,
} = {}) {
  const count = Math.max(0, Number(selectedCount || 0));
  const visible = count > 0;
  const totalPaise = visible ? calculateDealerPinTotalPaise(pricePerPinPaise, count) : null;
  const canCheckout =
    visible &&
    !pricingLoading &&
    !pricingError &&
    pricePerPinPaise != null &&
    totalPaise != null;
  const unitLabel = pricePerPinPaise != null ? inrFromPaise(pricePerPinPaise) : "—";
  const totalLabel = totalPaise != null ? inrFromPaise(totalPaise) : "—";
  return {
    visible,
    selectedCount: count,
    totalPaise,
    canCheckout,
    unitLabel,
    totalLabel,
    summaryLine: `${count} area${count === 1 ? "" : "s"} × ${unitLabel} · ${validity}`,
    payButtonLabel: `Pay ${totalPaise != null ? totalLabel : inrFromPaise(0)}`,
  };
}

/** Backward-compatible rupee helper used only when a rate is explicitly passed. */
export const dealerTotal = (plan, count) => {
  const rate = typeof plan?.ratePerPincode === "number" ? plan.ratePerPincode : 0;
  return rate > 0 ? rate * Math.max(0, count) : 0;
};

/**
 * Format the Dealer Dashboard "Available Properties" metric value cleanly
 * from authoritative backend count + fetch status. Never renders errors as "00".
 */
export function formatAvailablePropertiesMetric(count, status = "ready") {
  if (status === "error") return "—";
  if (status === "loading" && (count == null || !Number.isFinite(Number(count)))) return "…";
  if (typeof count === "number" && Number.isFinite(count) && count >= 0) {
    return String(Math.trunc(count)).padStart(2, "0");
  }
  if (status === "idle") return "00";
  return "—";
}
