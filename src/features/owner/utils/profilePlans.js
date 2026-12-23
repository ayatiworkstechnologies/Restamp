/**
 * Pure subscription ownership, expiry, PIN summary, and cross-selling helpers
 * for Profile -> My Plan (Owner & Dealer modes).
 *
 * Intentionally React-Native-free so regression tests can import and verify
 * every scenario directly in Node.
 */
import { DEALER_ENABLED } from "../../../shared/constants/features.js";
import {
  buildDashboardPurchasedSummary,
  formatDealerSubscriptionDate,
} from "../../dealer/data/dealerPlans.js";

export const CROSS_SELL_COPY = {
  exploreOwner: {
    title: "Unlock more with an Owner Plan!",
    subtitle: "List your properties and connect with genuine buyers. Explore an Owner Plan today.",
    cta: "Explore Owner Plan →",
    targetRoute: "RolePlans",
    targetParams: { lockedTab: "owner" },
  },
  exploreDealer: {
    title: "Grow your business with a Dealer Plan!",
    subtitle: "Unlock more property coverage and expand your reach across Chennai.",
    cta: "Explore Dealer Plan →",
    targetRoute: "RolePlans",
    targetParams: { lockedTab: "dealer" },
  },
};

export function isIsoExpired(isoDate, nowMs = Date.now()) {
  if (!isoDate) return false;
  const ts = Date.parse(String(isoDate));
  if (!Number.isFinite(ts)) return false;
  return ts <= nowMs;
}

/**
 * Filter /broker/purchased-locations strictly by active status and unexpired
 * `expires_at` timestamp so expired PINs never count toward active coverage.
 */
export function filterActivePurchasedLocations(purchasedData, nowMs = Date.now()) {
  const rawActive = Array.isArray(purchasedData?.active) ? purchasedData.active : [];
  const rawExpired = Array.isArray(purchasedData?.expired) ? purchasedData.expired : [];
  const stillActive = [];
  const expired = [...rawExpired];

  for (const item of rawActive) {
    if (!item) continue;
    const status = String(item.status || "ACTIVE").toUpperCase();
    if (status !== "ACTIVE" || isIsoExpired(item.expires_at, nowMs)) {
      expired.push(item);
    } else {
      stillActive.push(item);
    }
  }

  return {
    active: stillActive,
    expired,
    activeCount: stillActive.length,
    expiredCount: expired.length,
  };
}

function nearestExpiryDateLabel(activeLocations, fallbackExpiryDate = null) {
  let minTs = Infinity;
  let minIso = null;
  for (const loc of activeLocations || []) {
    const iso = loc?.expires_at;
    if (!iso) continue;
    const ts = Date.parse(String(iso));
    if (Number.isFinite(ts) && ts < minTs) {
      minTs = ts;
      minIso = iso;
    }
  }
  if (minIso) return formatDealerSubscriptionDate(minIso);
  return fallbackExpiryDate || "—";
}

function inferDealerPlanTitle(dealerSubscription, activeLocations, expiredLocations) {
  const explicit = dealerSubscription?.planName || dealerSubscription?.name;
  if (explicit) return explicit;
  const sample = (activeLocations && activeLocations[0]) || (expiredLocations && expiredLocations[0]);
  const days = Number(sample?.duration_days || 0);
  if (days === 30 || days === 60) {
    return `Dealer ${days}-Day PIN Plan`;
  }
  return "Dealer PIN Plan";
}

export function resolveOwnerPlanState({
  subscription = null,
  ownerStatus = "ready",
  nowMs = Date.now(),
} = {}) {
  const isPurchased = Boolean(subscription && subscription.hasPurchased);
  const rawStatus = String(subscription?.status || "").toUpperCase();
  const expiredByDate = isIsoExpired(subscription?.endDateIso || subscription?.end_date, nowMs);
  const isActive = Boolean(
    ownerStatus !== "error" &&
      isPurchased &&
      subscription?.active &&
      rawStatus !== "EXPIRED" &&
      rawStatus !== "CANCELLED" &&
      rawStatus !== "SUSPENDED" &&
      !expiredByDate
  );
  const isExpired = Boolean(isPurchased && !isActive);

  return {
    status: ownerStatus,
    hasPlan: isPurchased,
    isActive,
    isExpired,
    planTitle: isPurchased ? subscription.planName || subscription.name || "Owner Plan" : "No active plan",
    badgeText: !isPurchased ? "No plan" : isActive ? "Active" : "Expired",
    expiryDateLabel: subscription?.expiryDate || (subscription?.end_date ? formatDealerSubscriptionDate(subscription.end_date) : "—"),
    plan: subscription,
  };
}

export function resolveDealerPlanState({
  dealerSubscription = null,
  purchasedData = null,
  dealerStatus = "ready",
  purchasedStatus = "ready",
  nowMs = Date.now(),
} = {}) {
  const locState = filterActivePurchasedLocations(purchasedData, nowMs);
  const hasPurchasedPayload = purchasedStatus === "ready" && purchasedData != null;
  const planExpiredByDate = isIsoExpired(
    dealerSubscription?.endDateIso || dealerSubscription?.valid_until || dealerSubscription?.end_date,
    nowMs
  );
  const planRawStatus = String(dealerSubscription?.status || "").toUpperCase();
  const hasUnexpiredPlanSub = Boolean(
    dealerSubscription &&
      dealerSubscription.hasPurchased !== false &&
      dealerSubscription.active &&
      planRawStatus !== "EXPIRED" &&
      planRawStatus !== "CANCELLED" &&
      planRawStatus !== "SUSPENDED" &&
      !planExpiredByDate
  );

  let isActive = false;
  if (hasPurchasedPayload) {
    if (locState.activeCount > 0) {
      isActive = true;
    } else if (hasUnexpiredPlanSub && dealerSubscription?.isTrial) {
      isActive = true;
    } else {
      isActive = false;
    }
  } else if (dealerStatus === "ready") {
    isActive = hasUnexpiredPlanSub;
  }

  const hasPurchasedEver = Boolean(
    locState.activeCount > 0 ||
      locState.expiredCount > 0 ||
      dealerSubscription?.hasPurchased
  );
  const isExpired = Boolean(!isActive && hasPurchasedEver);

  const summary = buildDashboardPurchasedSummary({
    active_count: locState.activeCount,
    expired_count: locState.expiredCount,
    active: locState.active,
    expired: locState.expired,
  });

  // Fallback to /broker/plan pincodes only when no per-PIN records were loaded and plan is active
  const fallbackPincodes =
    !hasPurchasedPayload && isActive && Array.isArray(dealerSubscription?.pincodes)
      ? dealerSubscription.pincodes.map((label, idx) => ({
          group_id: `sub-${idx}`,
          display_name: String(label || ""),
        }))
      : [];

  const resolvedPreview =
    summary.previewLocations.length > 0
      ? summary.previewLocations
      : fallbackPincodes.slice(0, 5);
  const resolvedActiveCount =
    summary.activeCount > 0
      ? summary.activeCount
      : !hasPurchasedPayload && isActive
        ? fallbackPincodes.length
        : 0;
  const resolvedSummary = {
    ...summary,
    activeCount: resolvedActiveCount,
    isEmpty: resolvedActiveCount === 0,
    previewLocations: resolvedPreview,
    hasMore: resolvedActiveCount > 5,
    countLabel: `${resolvedActiveCount} ${resolvedActiveCount === 1 ? "Location" : "Locations"}`,
  };

  const planTitle =
    isActive || isExpired
      ? inferDealerPlanTitle(dealerSubscription, locState.active, locState.expired)
      : "No active plan";

  const expiryDateLabel = isActive
    ? nearestExpiryDateLabel(locState.active, dealerSubscription?.expiryDate)
    : isExpired
      ? dealerSubscription?.expiryDate ||
        (locState.expired[0]?.expires_at
          ? formatDealerSubscriptionDate(locState.expired[0].expires_at)
          : "—")
      : "—";

  return {
    status:
      purchasedStatus === "loading" || dealerStatus === "loading"
        ? "loading"
        : purchasedStatus === "error" || dealerStatus === "error"
          ? "error"
          : "ready",
    hasPlan: hasPurchasedEver,
    isActive,
    isExpired,
    isTrial: Boolean(dealerSubscription?.isTrial && isActive),
    planTitle,
    badgeText: !hasPurchasedEver && !isActive ? "No plan" : isActive ? "Active" : "Expired",
    expiryDateLabel,
    summary: resolvedSummary,
    expiredCount: locState.expiredCount,
  };
}

/**
 * Resolve Profile -> My Plan display & cross-selling state from verified
 * backend subscription data.
 *
 * Cross-selling rules:
 * - Loading or API error: NEVER show cross-selling (prevents flicker or false claims).
 * - Dealer-only (active Dealer, no active Owner): show Owner Plan suggestion.
 * - Owner-only (active Owner, no active Dealer): show Dealer Plan suggestion.
 * - Both active: show neither suggestion.
 * - Neither active: show neither suggestion.
 */
export function resolveProfilePlansAndCrossSell({
  subscription = null,
  dealerSubscription = null,
  purchasedData = null,
  ownerStatus = "ready",
  dealerStatus = "ready",
  purchasedStatus = "ready",
  isDealerMode = false,
  nowMs = Date.now(),
} = {}) {
  const isLoading =
    ownerStatus === "loading" || dealerStatus === "loading" || purchasedStatus === "loading";
  const hasError =
    ownerStatus === "error" || dealerStatus === "error" || purchasedStatus === "error";

  const owner = resolveOwnerPlanState({ subscription, ownerStatus, nowMs });
  const dealer = resolveDealerPlanState({
    dealerSubscription,
    purchasedData,
    dealerStatus,
    purchasedStatus,
    nowMs,
  });

  const canEvaluateCrossSell = !isLoading && !hasError;
  const showExploreOwner = Boolean(canEvaluateCrossSell && dealer.isActive && !owner.isActive);
  const showExploreDealer = Boolean(DEALER_ENABLED && canEvaluateCrossSell && owner.isActive && !dealer.isActive);

  let cardOrder = [];
  if (!DEALER_ENABLED) {
    cardOrder = ["owner"];
  } else if (owner.isActive && dealer.isActive) {
    cardOrder = isDealerMode ? ["dealer", "owner"] : ["owner", "dealer"];
  } else if (dealer.isActive) {
    cardOrder = ["dealer"];
  } else if (owner.isActive) {
    cardOrder = ["owner"];
  } else {
    cardOrder = [isDealerMode ? "dealer" : "owner"];
  }

  return {
    isLoading,
    hasError,
    owner,
    dealer,
    hasActiveOwner: owner.isActive,
    hasActiveDealer: dealer.isActive,
    hasBothPlans: owner.isActive && dealer.isActive,
    hasNeitherPlan: !owner.isActive && !dealer.isActive,
    showExploreOwner,
    showExploreDealer,
    cardOrder,
  };
}
