// Dealer plan purchase: pick an option tab (30 days or 60 days, priced by
// backend GET /broker/pricing), pick PIN-code groups (GET /locations/agent-groups),
// see the calculated total in a sticky payment bar, and continue to checkout.
// One PIN-code group = one chargeable unit covering all localities under that PIN.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  Platform,
  StyleSheet,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import COLORS from "../../../shared/constants/colors.js";
import { fetchAgentPinPricing, fetchDealerPincodes } from "../../../shared/api/ownerPlans.js";
import {
  DEALER_PLAN_DURATIONS,
  MAX_DEALER_PINCODES,
  findMatchingDealerPinGroupIds,
  formatDealerSubscriptionDate,
  getDealerPaymentSummary,
  inrFromPaise,
  isDealerPinGroupSelectable,
  rankAndFilterDealerPinGroups,
  sortDealerPinGroups,
  toggleDealerPinGroupId,
} from "../data/dealerPlans.js";

/**
 * Floating checkout card, rendered outside the scrollable content.
 * The parent must be a positioned container that spans only the main content
 * area (e.g. the plans content pane to the right of the role rail): the card
 * is absolutely positioned inside it, so it never extends under the sidebar
 * and its left edge follows the real layout instead of a guessed width.
 * Hidden whenever zero areas are selected so no unnecessary space is reserved.
 */
export function DealerStickyPaymentBar({
  summary,
  onPay,
  bottomInset = 0,
  onLayout,
}) {
  if (!summary || !summary.visible) return null;
  const canCheckout = !!summary.canCheckout;
  // Float above the bottom edge, and above the home indicator where present.
  const floatBottom = FLOAT_MARGIN + Math.max(bottomInset || 0, 0);

  return (
    <View
      testID="dealer-sticky-payment-bar"
      accessibilityRole="summary"
      onLayout={onLayout}
      style={[
        styles.stickyBar,
        Platform.OS === "web" ? styles.stickyBarWeb : null,
        { bottom: floatBottom },
      ]}
    >
      <View style={styles.stickyBarInner}>
        <View style={styles.summaryTextCol}>
          <Text style={styles.summaryLabel} numberOfLines={1} ellipsizeMode="tail">
            {summary.summaryLine}
          </Text>
          <Text style={styles.summaryTotal}>{summary.totalLabel}</Text>
        </View>
        <TouchableOpacity
          testID="dealer-sticky-pay-button"
          style={[styles.payBtn, styles.payBtnInline, !canCheckout && styles.payBtnOff]}
          onPress={onPay}
          disabled={!canCheckout}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={summary.payButtonLabel}
        >
          <Text style={styles.payBtnText}>{summary.payButtonLabel}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

/** Gap between the floating card and the content pane edges. */
export const FLOAT_MARGIN = 12;

export default function DealerPincodePlanPicker({
  isLoggedIn,
  onLogin,
  onContinue,
  initialPincode = null,
  headerContent = null,
  onStickyPaymentChange = null,
  stickyBarHeight = 0,
}) {
  const [durationDays, setDurationDays] = useState(DEALER_PLAN_DURATIONS[0].days);
  const planSpec =
    DEALER_PLAN_DURATIONS.find((p) => p.days === durationDays) || DEALER_PLAN_DURATIONS[0];

  const [catalogue, setCatalogue] = useState([]);
  const [locationsLoading, setLocationsLoading] = useState(true);
  const [locationsError, setLocationsError] = useState(null);

  const [pricingByDuration, setPricingByDuration] = useState({});
  const [pricingLoading, setPricingLoading] = useState(true);
  const [pricingError, setPricingError] = useState(null);

  const [query, setQuery] = useState("");
  const [selectedGroupIds, setSelectedGroupIds] = useState([]);
  const appliedPinRef = useRef(null);

  const loadLocations = useCallback(() => {
    setLocationsLoading(true);
    setLocationsError(null);
    return fetchDealerPincodes()
      .then((items) => setCatalogue(sortDealerPinGroups(items)))
      .catch(() => {
        setCatalogue([]);
        setLocationsError("Could not load PIN codes. Please try again.");
      })
      .finally(() => setLocationsLoading(false));
  }, []);

  const loadPricing = useCallback(() => {
    setPricingLoading(true);
    setPricingError(null);
    return fetchAgentPinPricing()
      .then((res) => {
        const map = {};
        for (const item of res?.items || []) {
          map[item.duration_days] = item;
        }
        setPricingByDuration(map);
      })
      .catch(() => {
        setPricingByDuration({});
        setPricingError("Could not load Dealer pricing. Checkout is disabled until pricing loads.");
      })
      .finally(() => setPricingLoading(false));
  }, []);

  const loadAll = useCallback(() => {
    loadLocations();
    loadPricing();
  }, [loadLocations, loadPricing]);

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  useEffect(() => {
    if (isLoggedIn) loadAll();
  }, [isLoggedIn, loadAll]);

  useEffect(() => {
    if (!initialPincode) {
      appliedPinRef.current = null;
    }
  }, [initialPincode]);

  // Drop any stale or newly active IDs on catalogue refresh and apply initialPincode once.
  useEffect(() => {
    if (!catalogue.length) return;
    const selectableIds = new Set(catalogue.filter(isDealerPinGroupSelectable).map((g) => g.id));
    const shouldApplyInitial =
      Boolean(initialPincode) && appliedPinRef.current !== initialPincode;
    const matched = shouldApplyInitial
      ? findMatchingDealerPinGroupIds(catalogue, initialPincode)
      : [];
    if (shouldApplyInitial && matched.length > 0) {
      appliedPinRef.current = initialPincode;
    }
    setSelectedGroupIds((cur) => {
      const kept = cur.filter((id) => selectableIds.has(id));
      const next = matched.length > 0 ? Array.from(new Set([...kept, ...matched])) : kept;
      return next.length === cur.length && next.every((v, i) => v === cur[i]) ? cur : next;
    });
  }, [catalogue, initialPincode]);

  const visible = useMemo(() => {
    return rankAndFilterDealerPinGroups(catalogue, query, { topLimit: 0 });
  }, [catalogue, query]);

  const activeTier = pricingByDuration[durationDays] || null;
  const pricePerPinPaise =
    !pricingLoading && !pricingError && typeof activeTier?.price_per_pin_paise === "number"
      ? activeTier.price_per_pin_paise
      : null;

  const toggle = (groupId) => {
    const group = catalogue.find((g) => g.id === groupId);
    if (group && !isDealerPinGroupSelectable(group)) return;
    setSelectedGroupIds((cur) => toggleDealerPinGroupId(cur, groupId, MAX_DEALER_PINCODES));
  };

  const summary = useMemo(
    () =>
      getDealerPaymentSummary({
        selectedCount: selectedGroupIds.length,
        pricePerPinPaise,
        validity: planSpec.validity,
        pricingLoading,
        pricingError,
      }),
    [selectedGroupIds.length, pricePerPinPaise, planSpec.validity, pricingLoading, pricingError]
  );

  const { totalPaise, canCheckout } = summary;

  const selectedGroups = useMemo(() => {
    const idSet = new Set(selectedGroupIds);
    return sortDealerPinGroups(catalogue.filter((g) => idSet.has(g.id)));
  }, [catalogue, selectedGroupIds]);

  const handleContinue = useCallback(() => {
    if (!canCheckout) return;
    const totalRupees = totalPaise / 100;
    const rateRupees = pricePerPinPaise / 100;
    onContinue({
      id: planSpec.id,
      code: planSpec.code,
      kind: "dealer",
      name: planSpec.name,
      durationDays: planSpec.days,
      unitPricePaise: pricePerPinPaise,
      ratePerPincode: rateRupees,
      totalPricePaise: totalPaise,
      groupIds: selectedGroups.map((g) => g.id),
      selectedGroups,
      localities: selectedGroups.flatMap((g) => (Array.isArray(g.localities) && g.localities.length ? g.localities : [g.display_name])),
      pincodes: selectedGroups.map((g) => g.pincode).filter(Boolean),
      price: inrFromPaise(totalPaise),
      priceNumeric: totalRupees,
      validity: planSpec.validity,
      listingLimit: 0,
      features: planSpec.features,
    });
  }, [canCheckout, totalPaise, pricePerPinPaise, onContinue, planSpec, selectedGroups]);

  const continueRef = useRef(handleContinue);
  continueRef.current = handleContinue;

  useEffect(() => {
    if (!onStickyPaymentChange) return;
    if (!summary.visible) {
      onStickyPaymentChange(null);
      return;
    }
    onStickyPaymentChange({
      ...summary,
      onPay: () => continueRef.current?.(),
    });
  }, [onStickyPaymentChange, summary]);

  useEffect(() => {
    return () => {
      onStickyPaymentChange?.(null);
    };
  }, [onStickyPaymentChange]);

  const tabSubLabel = (days) => {
    if (pricingLoading) return "Loading…";
    if (pricingError || !pricingByDuration[days]) return "Unavailable";
    return `${inrFromPaise(pricingByDuration[days].price_per_pin_paise)} / PIN`;
  };

  // Reserve bottom padding while the floating card is visible so the last PIN
  // row can always scroll clear above the card (which floats FLOAT_MARGIN up).
  const listBottomPadding = summary.visible
    ? Math.max(stickyBarHeight || 0, 80) + FLOAT_MARGIN + 16
    : 24;

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: listBottomPadding }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {headerContent}

        {/* Option tabs */}
        <View style={styles.tabs} accessibilityRole="tablist">
          {DEALER_PLAN_DURATIONS.map((p) => {
            const on = p.days === durationDays;
            return (
              <TouchableOpacity
                key={p.id}
                style={[styles.tab, on && styles.tabOn]}
                onPress={() => setDurationDays(p.days)}
                activeOpacity={0.85}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.tabTitle, on && styles.tabTitleOn]}>{p.tabLabel}</Text>
                <Text style={[styles.tabSub, on && styles.tabSubOn]}>{tabSubLabel(p.days)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.note}>
          Pick the PIN codes you work in. Each PIN group covers all listed localities for{" "}
          {planSpec.days} days. A paid dealer plan also lets you post your own properties.
        </Text>

        {!!pricingError && (
          <TouchableOpacity onPress={loadPricing}>
            <Text style={styles.error}>{pricingError} Tap to retry.</Text>
          </TouchableOpacity>
        )}

        <TextInput
          style={styles.search}
          placeholder="Search PIN code or locality"
          placeholderTextColor="#94A3B8"
          value={query}
          onChangeText={setQuery}
          keyboardType="default"
          autoCorrect={false}
        />

        {locationsLoading && <ActivityIndicator style={{ marginVertical: 16 }} color={COLORS.primary} />}
        {!!locationsError && (
          <TouchableOpacity onPress={loadLocations}>
            <Text style={styles.error}>{locationsError} Tap to retry.</Text>
          </TouchableOpacity>
        )}
        {!locationsLoading && !locationsError && catalogue.length === 0 && (
          <TouchableOpacity onPress={loadAll} activeOpacity={0.75}>
            <Text style={styles.empty}>No PIN codes available right now. Tap to retry.</Text>
          </TouchableOpacity>
        )}
        {!locationsLoading && !locationsError && catalogue.length > 0 && visible.length === 0 && (
          <Text style={styles.empty}>No matching PIN codes.</Text>
        )}

        <View style={styles.list}>
          {visible.map((row) => {
            const isSelectable = isDealerPinGroupSelectable(row);
            const isAlreadyActive = !isSelectable;
            const isExpiredPrev = isSelectable && String(row.subscription_status || "").toUpperCase() === "EXPIRED";
            const on = isSelectable && selectedGroupIds.includes(row.id);
            const expiryText = row.expires_at ? formatDealerSubscriptionDate(row.expires_at) : null;
            return (
              <TouchableOpacity
                key={row.id}
                style={[
                  styles.row,
                  on && styles.rowOn,
                  isAlreadyActive && styles.rowAlreadyActive,
                ]}
                onPress={() => toggle(row.id)}
                disabled={isAlreadyActive}
                activeOpacity={0.8}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isAlreadyActive ? true : on, disabled: isAlreadyActive }}
              >
                <View
                  style={[
                    styles.box,
                    on && styles.boxOn,
                    isAlreadyActive && styles.boxDisabled,
                  ]}
                >
                  {(on || isAlreadyActive) && (
                    <Text style={[styles.tick, isAlreadyActive && styles.tickDisabled]}>✓</Text>
                  )}
                </View>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <View style={styles.pinTitleRow}>
                    <Text style={[styles.pin, isAlreadyActive && styles.pinDisabled]}>
                      {row.pincode ? `PIN ${row.pincode}` : row.display_name}
                    </Text>
                  </View>
                  <Text style={styles.area} numberOfLines={2}>
                    {Array.isArray(row.localities) && row.localities.length > 0
                      ? row.localities.join(", ")
                      : row.display_name}
                  </Text>
                  {isAlreadyActive && (
                    <View style={styles.subStatusRow}>
                      <View style={styles.alreadyActiveBadge}>
                        <Text style={styles.alreadyActiveBadgeText}>Already Active</Text>
                      </View>
                      {expiryText && expiryText !== "—" && (
                        <Text style={styles.alreadyActiveExpiry}>Until {expiryText}</Text>
                      )}
                    </View>
                  )}
                  {isExpiredPrev && (
                    <View style={styles.subStatusRow}>
                      <View style={styles.expiredBadge}>
                        <Text style={styles.expiredBadgeText}>Expired · Renew</Text>
                      </View>
                      {expiryText && expiryText !== "—" && (
                        <Text style={styles.expiredHint}>Ended {expiryText}</Text>
                      )}
                    </View>
                  )}
                </View>
                <Text style={[styles.rowPrice, isAlreadyActive && styles.rowPriceMuted]}>
                  {isAlreadyActive
                    ? "Active"
                    : pricePerPinPaise != null
                      ? inrFromPaise(pricePerPinPaise)
                      : "—"}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>

      {!onStickyPaymentChange && (
        <DealerStickyPaymentBar summary={summary} onPay={handleContinue} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, minHeight: 0, position: "relative" },
  scroll: { flex: 1, minHeight: 0 },
  scrollContent: { padding: 12 },
  tabs: { flexDirection: "row", backgroundColor: "#F1F5F9", borderRadius: 14, padding: 4, marginBottom: 12 },
  tab: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 11 },
  tabOn: {
    backgroundColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  tabTitle: { fontSize: 14, fontWeight: "700", color: "#64748B" },
  tabTitleOn: { color: "#0F172A" },
  tabSub: { fontSize: 12, color: "#94A3B8", marginTop: 2 },
  tabSubOn: { color: COLORS.primary, fontWeight: "600" },
  note: { fontSize: 12, color: "#64748B", lineHeight: 17, marginBottom: 12 },
  search: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#0F172A",
    marginBottom: 10,
  },
  error: { color: "#DC2626", fontSize: 13, marginVertical: 10 },
  empty: { color: "#94A3B8", fontSize: 13, marginVertical: 10 },
  list: { gap: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  rowOn: { borderColor: COLORS.primary, backgroundColor: "#EFF6FF" },
  rowAlreadyActive: { borderColor: "#CBD5E1", backgroundColor: "#F8FAFC" },
  box: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: "#CBD5E1",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  boxOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  boxDisabled: { backgroundColor: "#E2E8F0", borderColor: "#CBD5E1" },
  tick: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
  tickDisabled: { color: "#64748B" },
  pinTitleRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  pin: { fontSize: 14, fontWeight: "700", color: "#0F172A" },
  pinDisabled: { color: "#475569" },
  area: { fontSize: 12, color: "#64748B", marginTop: 1 },
  subStatusRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6, marginTop: 5 },
  alreadyActiveBadge: {
    backgroundColor: "#DCFCE7",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  alreadyActiveBadgeText: { fontSize: 10.5, fontWeight: "700", color: "#15803D" },
  alreadyActiveExpiry: { fontSize: 11.5, fontWeight: "600", color: "#475569" },
  expiredBadge: {
    backgroundColor: "#FEF3C7",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  expiredBadgeText: { fontSize: 10.5, fontWeight: "700", color: "#B45309" },
  expiredHint: { fontSize: 11, fontWeight: "500", color: "#64748B" },
  rowPrice: { fontSize: 13, fontWeight: "600", color: "#0F172A" },
  rowPriceMuted: { fontSize: 12, fontWeight: "700", color: "#15803D" },
  stickyBar: {
    position: "absolute",
    left: FLOAT_MARGIN,
    right: FLOAT_MARGIN,
    zIndex: 100,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 12,
  },
  stickyBarWeb: {
    // The content pane is a fixed-height flex child whose own ScrollView
    // scrolls, so "absolute" stays stationary while the list scrolls.
    boxShadow: "0 8px 24px rgba(15, 23, 42, 0.12)",
  },
  stickyBarInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    width: "100%",
  },
  summaryTextCol: {
    flex: 1,
    minWidth: 0,
  },
  summaryLabel: { fontSize: 12, color: "#64748B" },
  summaryTotal: { fontSize: 20, fontWeight: "800", color: "#0F172A", marginTop: 2 },
  payBtn: { backgroundColor: COLORS.primary, borderRadius: 12, paddingVertical: 11, alignItems: "center" },
  payBtnInline: { paddingHorizontal: 18 },
  payBtnOff: { opacity: 0.45 },
  payBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
});
