import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import {
  ArrowLeft,
  Calendar,
  Clock,
  MapPin,
  ShieldCheck,
} from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import { fetchDealerPurchasedLocations } from "../../../shared/api/ownerPlans.js";
import {
  formatDealerSubscriptionDate,
  formatRemainingValidityLabel,
} from "../data/dealerPlans.js";

function SubscriptionRowCard({ item, isActive, onRepurchase }) {
  const pillStyle = isActive
    ? item.expiring_soon
      ? styles.statusPillSoon
      : styles.statusPillActive
    : styles.statusPillExpired;
  const pillTextStyle = isActive
    ? item.expiring_soon
      ? styles.statusTextSoon
      : styles.statusTextActive
    : styles.statusTextExpired;
  const statusLabel = isActive ? (item.expiring_soon ? "Expiring Soon" : "Active") : "Expired";

  return (
    <View style={[styles.card, !isActive && styles.cardExpired]}>
      <View style={styles.cardHeader}>
        <View style={{ flex: 1, marginRight: 10 }}>
          <Text style={styles.cardTitle}>{item.display_name}</Text>
          <Text style={styles.cardSub}>
            {item.kind === "PIN" ? "Earlier PIN subscription · " : ""}PIN {item.pincode}
            {item.district ? ` · ${item.district}` : item.zone ? ` · ${item.zone}` : ""}
          </Text>
        </View>
        <View style={[styles.statusPill, pillStyle]}>
          <Text style={[styles.statusPillText, pillTextStyle]}>{statusLabel}</Text>
        </View>
      </View>

      <View style={styles.metaGrid}>
        <View style={styles.metaItem}>
          <Text style={styles.metaLabel}>Purchased</Text>
          <Text style={styles.metaValue}>{formatDealerSubscriptionDate(item.purchased_at)}</Text>
        </View>
        <View style={styles.metaItem}>
          <Text style={styles.metaLabel}>{isActive ? "Expires on" : "Expired on"}</Text>
          <Text style={styles.metaValue}>{formatDealerSubscriptionDate(item.expires_at)}</Text>
        </View>
        <View style={styles.metaItem}>
          <Text style={styles.metaLabel}>Duration</Text>
          <Text style={styles.metaValue}>{item.duration_days ? `${item.duration_days} Days` : "—"}</Text>
        </View>
        <View style={styles.metaItem}>
          <Text style={styles.metaLabel}>Remaining Validity</Text>
          <Text style={[styles.metaValue, isActive && item.expiring_soon && styles.expiringText]}>
            {isActive
              ? formatRemainingValidityLabel(item.remaining_days, item.remaining_hours)
              : "0 days left"}
          </Text>
        </View>
      </View>

      {!isActive && (
        <TouchableOpacity style={styles.repurchaseBtn} onPress={onRepurchase} activeOpacity={0.85}>
          <Text style={styles.repurchaseBtnText}>Renew PIN</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export default function DealerPurchasedLocationsScreen({ navigation }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(null);

  const loadLocations = useCallback(async ({ isRefresh = false } = {}) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setLoadError(null);
    try {
      const resp = await fetchDealerPurchasedLocations();
      setData(resp);
    } catch {
      setLoadError("Could not load your purchased PIN locations. Please try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadLocations();
    }, [loadLocations])
  );

  const openDealerPlans = () => {
    navigation.navigate("RolePlans", { lockedTab: "dealer" });
  };

  const activeItems = Array.isArray(data?.active) ? data.active : [];
  const expiredItems = Array.isArray(data?.expired) ? data.expired : [];
  const activeCount = typeof data?.active_count === "number" ? data.active_count : activeItems.length;
  const expiredCount = typeof data?.expired_count === "number" ? data.expired_count : expiredItems.length;

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate("DealerNavigator"))}
          style={styles.backBtn}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <ArrowLeft size={20} color="#0F172A" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>My Purchased Locations</Text>
        <TouchableOpacity style={styles.addBtn} onPress={openDealerPlans} activeOpacity={0.8}>
          <Text style={styles.addBtnText}>Add PINs</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadLocations({ isRefresh: true })} tintColor={COLORS.primary} />
        }
      >
        <View style={styles.summaryRow}>
          <View style={styles.summaryCard}>
            <View style={styles.summaryIconActive}>
              <ShieldCheck size={16} color="#16A34A" />
            </View>
            <Text style={styles.summaryNum}>{activeCount}</Text>
            <Text style={styles.summaryLabel}>Active Locations</Text>
          </View>
          <View style={styles.summaryCard}>
            <View style={styles.summaryIconExpired}>
              <Clock size={16} color="#64748B" />
            </View>
            <Text style={styles.summaryNum}>{expiredCount}</Text>
            <Text style={styles.summaryLabel}>Expired Locations</Text>
          </View>
        </View>

        {loading && !data ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.helperText}>Loading purchased locations…</Text>
          </View>
        ) : loadError ? (
          <View style={styles.centerBox}>
            <Text style={styles.errorText}>{loadError}</Text>
            <TouchableOpacity style={styles.primaryBtn} onPress={() => loadLocations()} activeOpacity={0.85}>
              <Text style={styles.primaryBtnText}>Try Again</Text>
            </TouchableOpacity>
          </View>
        ) : activeItems.length === 0 && expiredItems.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <MapPin size={22} color={COLORS.primary} />
            </View>
            <Text style={styles.emptyTitle}>No active locations yet</Text>
            <Text style={styles.emptySub}>
              Subscribe to Chennai PIN-code groups to unlock owner properties and contacts in Sales Hub.
            </Text>
            <TouchableOpacity style={styles.primaryBtn} onPress={openDealerPlans} activeOpacity={0.85}>
              <Text style={styles.primaryBtnText}>Explore Locations</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Active Locations ({activeCount})</Text>
                {activeCount > 0 && <Text style={styles.sectionHint}>Nearest expiry first</Text>}
              </View>

              {activeItems.length === 0 ? (
                <View style={styles.emptySectionBox}>
                  <Text style={styles.emptySectionText}>No active locations yet.</Text>
                  <TouchableOpacity style={styles.outlineBtn} onPress={openDealerPlans} activeOpacity={0.85}>
                    <Text style={styles.outlineBtnText}>Explore Locations</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                activeItems.map((item) => (
                  <SubscriptionRowCard
                    key={`act-${item.subscription_record_id}`}
                    item={item}
                    isActive
                    onRepurchase={openDealerPlans}
                  />
                ))
              )}
            </View>

            {expiredItems.length > 0 && (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Expired Locations ({expiredCount})</Text>
                  <Text style={styles.sectionHint}>Purchase history</Text>
                </View>
                {expiredItems.map((item) => (
                  <SubscriptionRowCard
                    key={`exp-${item.subscription_record_id}`}
                    item={item}
                    isActive={false}
                    onRepurchase={openDealerPlans}
                  />
                ))}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#FFFFFF" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
  },
  backBtn: { padding: 6, marginRight: 6 },
  headerTitle: { flex: 1, fontSize: 17, fontWeight: "700", color: "#0F172A" },
  addBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  addBtnText: { fontSize: 12.5, fontWeight: "700", color: COLORS.primary },
  scroll: { flex: 1, backgroundColor: "#F8FAFC" },
  scrollContent: { padding: 16, paddingBottom: 36, maxWidth: 820, width: "100%", alignSelf: "center" },
  summaryRow: { flexDirection: "row", gap: 12, marginBottom: 18 },
  summaryCard: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 14,
  },
  summaryIconActive: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: "#F0FDF4",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  summaryIconExpired: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  summaryNum: { fontSize: 22, fontWeight: "800", color: "#0F172A" },
  summaryLabel: { fontSize: 12, color: "#64748B", fontWeight: "600", marginTop: 2 },
  centerBox: { paddingVertical: 40, alignItems: "center" },
  helperText: { marginTop: 10, fontSize: 13, color: "#64748B" },
  errorText: { fontSize: 14, color: "#DC2626", textAlign: "center", marginBottom: 14 },
  emptyCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 24,
    alignItems: "center",
  },
  emptyIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  emptyTitle: { fontSize: 16, fontWeight: "700", color: "#0F172A" },
  emptySub: { fontSize: 13, color: "#64748B", textAlign: "center", lineHeight: 19, marginTop: 6, marginBottom: 16 },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 999,
    paddingHorizontal: 20,
    paddingVertical: 11,
  },
  primaryBtnText: { color: "#FFFFFF", fontSize: 13.5, fontWeight: "700" },
  sectionBlock: { marginBottom: 20 },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 },
  sectionTitle: { fontSize: 15, fontWeight: "700", color: "#0F172A" },
  sectionHint: { fontSize: 11.5, color: "#64748B", fontWeight: "600" },
  emptySectionBox: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 16,
    alignItems: "center",
    gap: 10,
  },
  emptySectionText: { fontSize: 13.5, color: "#64748B", fontWeight: "500" },
  outlineBtn: {
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  outlineBtnText: { color: COLORS.primary, fontSize: 13, fontWeight: "700" },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 14,
    marginBottom: 10,
  },
  cardExpired: {
    backgroundColor: "#FFFFFF",
    borderColor: "#E2E8F0",
    opacity: 0.92,
  },
  cardHeader: { flexDirection: "row", alignItems: "flex-start", marginBottom: 12 },
  cardTitle: { fontSize: 14.5, fontWeight: "700", color: "#0F172A", lineHeight: 20 },
  cardSub: { fontSize: 12, color: "#64748B", marginTop: 2, fontWeight: "500" },
  statusPill: { paddingHorizontal: 9, paddingVertical: 3.5, borderRadius: 999 },
  statusPillActive: { backgroundColor: "#DCFCE7" },
  statusPillSoon: { backgroundColor: "#FEF3C7" },
  statusPillExpired: { backgroundColor: "#F1F5F9" },
  statusPillText: { fontSize: 11, fontWeight: "700" },
  statusTextActive: { color: "#15803D" },
  statusTextSoon: { color: "#B45309" },
  statusTextExpired: { color: "#475569" },
  metaGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: 10, columnGap: 12 },
  metaItem: { minWidth: "45%", flex: 1 },
  metaLabel: { fontSize: 11, color: "#64748B", fontWeight: "500" },
  metaValue: { fontSize: 13, color: "#0F172A", fontWeight: "700", marginTop: 2 },
  expiringText: { color: "#B45309" },
  repurchaseBtn: {
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    paddingTop: 10,
    alignItems: "center",
  },
  repurchaseBtnText: { fontSize: 13, fontWeight: "700", color: COLORS.primary },
});
