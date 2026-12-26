import React from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ArrowLeft, ArrowRight } from "../../../shared/components/HugeIcon.js";
import { useOwner } from "../../owner/context/OwnerContext.js";
import { useAgent } from "../../dealerArea/context/DealerAreaContext.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import {
  AGENT_MODULE_ENABLED,
  AGENT_ROLE_VISIBLE,
  DEALER_ENABLED,
} from "../../../shared/constants/features.js";
import { enterOwnerFlow } from "../../../shared/api/users.js";
import COLORS from "../../../shared/constants/colors.js";
import { resolveOwnerPlanState } from "../../owner/utils/profilePlans.js";

const STATUS_STYLE = {
  Active: { color: COLORS.success, backgroundColor: COLORS.successBg },
  Expired: { color: COLORS.danger, backgroundColor: COLORS.errorBg },
};

function daysLeftLabel(days) {
  if (typeof days !== "number") return "";
  if (days <= 0) return "ends today";
  return days === 1 ? "1 day left" : `${days} days left`;
}

export default function ActiveMembershipsScreen({ navigation }) {
  const {
    subscription,
    ownerPlanStatus,
    buyerSubscription,
    buyerCredits,
    refreshPlans,
  } = useOwner();
  const { agentPlan, hasActivePlan, selectedLocalities } = useAgent();
  const auth = useAuth();
  const authUser = auth?.user || null;

  const hasOwnerPlan = Boolean(
    subscription?.hasPurchased ||
    subscription?.planName ||
    authUser?.role === "OWNER"
  );
  const hasAgentPlan =
    AGENT_MODULE_ENABLED &&
    AGENT_ROLE_VISIBLE &&
    Boolean(
      hasActivePlan &&
      (agentPlan?.hasPurchased ||
        agentPlan?.name ||
        authUser?.role === "BROKER" ||
        authUser?.role === "AGENT")
    );

  const handleSwitchToOwner = () => {
    void enterOwnerFlow(navigation, auth, "Dashboard");
  };

  const handleSwitchToAgent = () => {
    if (!DEALER_ENABLED || !AGENT_MODULE_ENABLED) return;
    navigation.navigate("DealerNavigator", { screen: "Dashboard" });
  };

  const handleManageOwnerPlan = () => {
    navigation.navigate("OwnerPlans");
  };

  const handleManageAgentPlan = () => {
    if (!DEALER_ENABLED || !AGENT_MODULE_ENABLED) return;
    navigation.navigate("AgentLocationSelect", {
      selectedLocalities,
      plan: agentPlan,
    });
  };

  const handleExploreAgentPlans = () => {
    if (!DEALER_ENABLED || !AGENT_MODULE_ENABLED) return;
    navigation.navigate("AgentPlanConfirm");
  };

  const ownerPlan = resolveOwnerPlanState({ subscription });
  const isLoading = !hasAgentPlan && ownerPlanStatus === "loading";
  const hasError = !hasAgentPlan && ownerPlanStatus === "error";

  const statusLabel = hasAgentPlan ? "Active" : ownerPlan.badgeText;
  const planTitle = hasAgentPlan ? agentPlan?.name || "Dealer Plan" : ownerPlan.planTitle;
  const showPlanDetails = hasAgentPlan || ownerPlan.hasPlan;
  const currentPlan = hasAgentPlan ? agentPlan : subscription;

  let summary = "Choose a plan to list your properties.";
  if (showPlanDetails) {
    const daysLeft = statusLabel === "Active" ? daysLeftLabel(currentPlan?.daysRemaining) : "";
    summary = currentPlan?.expiryDate
      ? [
          `${statusLabel === "Expired" ? "Ended" : "Valid until"} ${currentPlan.expiryDate}`,
          daysLeft,
        ]
          .filter(Boolean)
          .join(" · ")
      : "";
  }

  // Only values the server gave us; a row with no value is left out.
  const listingsUsed =
    subscription?.listingLimit === Infinity
      ? `${subscription?.usedListings || 0} of unlimited`
      : subscription?.listingLimit
      ? `${subscription?.usedListings || 0} of ${subscription.listingLimit}`
      : null;
  const rows = !showPlanDetails
    ? []
    : (hasAgentPlan
        ? [
            ["Areas covered", selectedLocalities?.length || null],
            ["Validity", agentPlan?.validity],
            ["Invoice", agentPlan?.invoiceNumber],
          ]
        : [
            ["Listings used", listingsUsed],
            ["Validity", subscription?.validity],
            ["Plan price", subscription?.amountPaid],
            ["Transaction ID", subscription?.simulated ? null : subscription?.txnId],
          ]
      ).filter(([, value]) => Boolean(value));

  // Share of the listing limit already used; no bar for unlimited plans.
  const usedShare =
    !hasAgentPlan && showPlanDetails && Number.isFinite(subscription?.listingLimit) && subscription.listingLimit > 0
      ? Math.min(1, (subscription?.usedListings || 0) / subscription.listingLimit)
      : null;

  const primaryLabel = hasAgentPlan
    ? "Manage plan"
    : ownerPlan.isActive
    ? "Upgrade plan"
    : ownerPlan.isExpired
    ? "Renew plan"
    : "View plans";

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={22} color={COLORS.textDark} strokeWidth={2} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Memberships & Plans</Text>
        <View style={styles.backBtn} />
      </View>

      {isLoading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={COLORS.primary} />
        </View>
      ) : hasError ? (
        <View style={styles.centered}>
          <Text style={styles.summary}>We couldn't load your plan.</Text>
          <TouchableOpacity
            style={styles.linkBtn}
            onPress={refreshPlans}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={styles.linkText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          {/* Independent Buyer Plan & Contact Credits summary */}
          <View style={[styles.card, { marginBottom: 14 }]}>
            <View style={styles.cardTop}>
              <Text style={styles.planTitle}>
                Buyer Plan: {buyerSubscription?.plan_name || buyerCredits?.legacy_plan?.plan_name || "No active plan"}
              </Text>
              <Text
                style={[
                  styles.status,
                  STATUS_STYLE[buyerSubscription?.active || buyerCredits ? "Active" : "Expired"],
                ]}
              >
                {buyerSubscription?.active || buyerCredits ? "Active" : "Inactive"}
              </Text>
            </View>
            {buyerCredits ? (
              <Text style={styles.summary}>
                {buyerCredits.total_credits_remaining ??
                  ((buyerCredits.free_unlocks_remaining ?? 0) + (buyerCredits.credit_balance ?? 0))}{" "}
                contact credits remaining ({buyerCredits.free_unlocks_remaining ?? 0} free ·{" "}
                {buyerCredits.credit_balance ?? 0} purchased)
              </Text>
            ) : null}
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => navigation.navigate("BuyerPlans")}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Text style={styles.primaryBtnText}>Manage Buyer Plan</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.card}>
            <View style={styles.cardTop}>
              <Text style={styles.planTitle}>
                {showPlanDetails ? planTitle : "You don't have a plan yet"}
              </Text>
              {showPlanDetails ? (
                <Text style={[styles.status, STATUS_STYLE[statusLabel]]}>{statusLabel}</Text>
              ) : null}
            </View>
            {summary ? <Text style={styles.summary}>{summary}</Text> : null}

            {rows.length > 0 ? (
              <View style={styles.rows}>
                {rows.map(([label, value]) => (
                  <View key={label} style={styles.rowWrap}>
                    <View style={styles.row}>
                      <Text style={styles.rowLabel}>{label}</Text>
                      <Text style={styles.rowValue}>{value}</Text>
                    </View>
                    {label === "Listings used" && usedShare !== null ? (
                      <View style={styles.track}>
                        <View style={[styles.trackFill, { width: `${usedShare * 100}%` }]} />
                      </View>
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null}

            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={hasAgentPlan ? handleManageAgentPlan : handleManageOwnerPlan}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Text style={styles.primaryBtnText}>{primaryLabel}</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.linkBtn}
            onPress={hasAgentPlan ? handleSwitchToAgent : handleSwitchToOwner}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={styles.linkText}>Go to dashboard</Text>
          </TouchableOpacity>

          {AGENT_MODULE_ENABLED && AGENT_ROLE_VISIBLE && hasOwnerPlan && !hasAgentPlan ? (
            <TouchableOpacity
              style={styles.addPlanRow}
              onPress={handleExploreAgentPlans}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={styles.addPlanText}>Add Dealer Membership</Text>
              <ArrowRight size={18} color={COLORS.primary} />
            </TouchableOpacity>
          ) : hasAgentPlan && !hasOwnerPlan ? (
            <TouchableOpacity
              style={styles.addPlanRow}
              onPress={handleManageOwnerPlan}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={styles.addPlanText}>Add Owner Membership</Text>
              <ArrowRight size={18} color={COLORS.primary} />
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.white },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    height: 52,
  },
  backBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 16, fontWeight: "600", color: COLORS.textDark },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", padding: 20 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 40 },
  card: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    backgroundColor: COLORS.white,
    padding: 16,
  },
  cardTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" },
  status: {
    fontSize: 12,
    fontWeight: "600",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    overflow: "hidden",
  },
  planTitle: {
    flex: 1,
    fontSize: 19,
    lineHeight: 25,
    fontWeight: "700",
    color: COLORS.textDark,
    marginRight: 12,
  },
  summary: { fontSize: 13, lineHeight: 19, color: COLORS.muted, marginTop: 4 },
  rows: { marginTop: 16, paddingTop: 6, borderTopWidth: 1, borderTopColor: COLORS.border },
  rowWrap: { paddingVertical: 9 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  track: {
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.primaryLight,
    marginTop: 9,
    overflow: "hidden",
  },
  trackFill: { height: 4, borderRadius: 2, backgroundColor: COLORS.primary },
  rowLabel: { fontSize: 14, color: COLORS.muted, marginRight: 16 },
  rowValue: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: "600",
    color: COLORS.textDark,
    textAlign: "right",
  },
  primaryBtn: {
    height: 48,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 16,
  },
  primaryBtnText: { fontSize: 15, fontWeight: "600", color: COLORS.white },
  linkBtn: { minHeight: 44, alignItems: "center", justifyContent: "center", marginTop: 6 },
  linkText: { fontSize: 14, fontWeight: "600", color: COLORS.primary },
  addPlanRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 50,
    marginTop: 20,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  addPlanText: { fontSize: 14, fontWeight: "600", color: COLORS.textDark },
});
