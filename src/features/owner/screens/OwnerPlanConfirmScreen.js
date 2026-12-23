import React, { useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  Alert,
} from "react-native";
import { ScrollView } from "../../../shared/components/KeyboardSafe.js";
import { SafeAreaView } from "react-native-safe-area-context";
import PaymentHeader from "../../../shared/components/PaymentHeader.js";
import PaymentFooter from "../../../shared/components/PaymentFooter.js";
import {
  Crown,
  Check,
  ShieldCheck,
  CheckCircle2,
  Zap,
} from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import { useRequireAuth } from "../../auth/useRequireAuth.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import { activateFreePlan } from "../../../shared/api/subscriptions.js";
import { formatListingLimit } from "../data/ownerPlans.js";
import { formatActiveOwnerPlanMessage } from "../../../shared/api/ownerPlans.js";
import {
  createCCAvenueCheckout,
  formatCCAvenueCheckoutError,
  getCCAvenueReturnUrl,
  loadPendingCCAvenueCheckout,
  prepareDirectCCAvenueCheckoutParams,
  savePendingCCAvenueCheckout,
  shouldOfferPendingCheckoutResume,
} from "../../../shared/api/ccaAvenue.js";
import ConfirmationModal from "../components/ConfirmationModal.js";
import { useOwner } from "../context/OwnerContext.js";

export default function OwnerPlanConfirmScreen({ route, navigation }) {
  const { subscription, hasOwnerPlan, canPurchaseOwnerPlan, remainingOwnerCredits, refreshPlans } = useOwner();
  const auth = useAuth();
  const plan = route?.params?.plan || null;

  const [activePlanModalVisible, setActivePlanModalVisible] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const payInFlightRef = useRef(false);
  const idempotencyKeyRef = useRef(
    route?.params?.idempotencyKey || `ck_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  );

  const isDealer = plan?.kind === "dealer";
  const isBuyer = plan?.kind === "buyer";
  const basePrice =
    plan?.totalPricePaise != null
      ? Number(plan.totalPricePaise) / 100
      : plan?.priceNumeric ?? (parseInt(String(plan?.price || "").replace(/[^0-9]/g, ""), 10) || 0);
  const isFreePlan = Boolean(plan) && !isDealer && (Boolean(plan.isFree) || basePrice === 0);
  const ownerPurchaseBlocked = !isDealer && !isBuyer && !isFreePlan && hasOwnerPlan && !canPurchaseOwnerPlan;
  const totalAmount = basePrice;

  const requireAuth = useRequireAuth(navigation);

  const startDirectCCAvenueCheckout = async ({ skipPendingCheck = false } = {}) => {
    if (isSubmitting || payInFlightRef.current) return;

    let prepared;
    try {
      prepared = prepareDirectCCAvenueCheckoutParams({
        plan,
        totalAmount,
        formattedAmount: `₹${totalAmount.toLocaleString("en-IN")}`,
        returnUrl: getCCAvenueReturnUrl(),
      });
    } catch (validationErr) {
      Alert.alert(
        "Selection required",
        validationErr?.message || "Please review your selected plan and try again."
      );
      return;
    }

    const { checkoutRequest, buildPendingMeta, buildPendingStorageRecord } = prepared;

    if (!skipPendingCheck) {
      const pending = await loadPendingCCAvenueCheckout().catch(() => null);
      if (shouldOfferPendingCheckoutResume(pending, checkoutRequest)) {
        Alert.alert(
          "Payment in progress",
          "You started a CCAvenue payment a few minutes ago. Check its status before paying again.",
          [
            {
              text: "Check status",
              onPress: () => navigation.navigate("CCAvenueResult", { orderId: pending.order_id }),
            },
            {
              text: "Pay again",
              style: "destructive",
              onPress: () => startDirectCCAvenueCheckout({ skipPendingCheck: true }),
            },
          ]
        );
        return;
      }
    } else {
      idempotencyKeyRef.current = `ck_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    }

    payInFlightRef.current = true;
    setIsSubmitting(true);
    try {
      const checkout = await createCCAvenueCheckout({
        ...checkoutRequest,
        idempotencyKey: idempotencyKeyRef.current,
      });
      // Rotate key after issuing an order so subsequent retries get a fresh order ID.
      idempotencyKeyRef.current = `ck_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

      const pendingMeta = buildPendingMeta(checkout);
      await savePendingCCAvenueCheckout(buildPendingStorageRecord(checkout));

      navigation.navigate("CCAvenueCheckout", {
        checkout,
        pendingMeta,
        checkoutRequest,
      });
    } catch (err) {
      if (err?.status === 401) {
        Alert.alert("Session expired", "Your login has expired. Log in again to complete your purchase.", [
          { text: "Cancel", style: "cancel" },
          { text: "Log in", onPress: () => requireAuth(() => startDirectCCAvenueCheckout({ skipPendingCheck: true })) },
        ]);
      } else {
        Alert.alert("CCAvenue Checkout Failed", formatCCAvenueCheckoutError(err));
      }
    } finally {
      payInFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  const navigateAfterSkipOrFree = () => {
    const rootNav = navigation?.getParent?.() || navigation;
    if (isBuyer) {
      try {
        rootNav.navigate("MainTabs");
      } catch {
        navigation.navigate("MainTabs");
      }
      return;
    }
    try {
      rootNav.navigate("OwnerNavigator", { screen: "Dashboard" });
    } catch {
      navigation.navigate("OwnerNavigator", { screen: "Dashboard" });
    }
  };

  const handleActivateFree = async () => {
    if (isSubmitting || payInFlightRef.current) return;
    payInFlightRef.current = true;
    setIsSubmitting(true);
    try {
      await activateFreePlan(isBuyer ? "BUYER" : "OWNER", plan?.code || plan?.id || null);
      refreshPlans?.();
      await auth?.refreshMe?.().catch?.(() => {});
      navigateAfterSkipOrFree();
    } catch (err) {
      Alert.alert(
        "Free Plan Unavailable",
        err?.message || "Could not activate the Free Plan right now."
      );
    } finally {
      payInFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleProceedToPayment = () => {
    if (isSubmitting || payInFlightRef.current) return;
    if (isFreePlan) {
      requireAuth(() => {
        void handleActivateFree();
      });
      return;
    }
    if (ownerPurchaseBlocked) {
      setActivePlanModalVisible(true);
      return;
    }
    requireAuth(() => {
      void startDirectCCAvenueCheckout();
    });
  };

  if (!plan) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
        <PaymentHeader title="Confirm Plan" onBack={() => navigation.goBack()} />
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Text style={{ fontSize: 15, fontWeight: "700", color: "#0F172A", marginBottom: 8 }}>
            No plan selected
          </Text>
          <Text style={{ fontSize: 13, color: "#64748B", textAlign: "center" }}>
            Please go back and select a published plan.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      <PaymentHeader
        title="Confirm Plan"
        onBack={() => navigation.goBack()}
        onRightPress={() =>
            Alert.alert(
              "Plan Information",
              isBuyer
                ? plan.credits == null
                  ? `${plan.name} unlocks unlimited owner contact numbers for ${plan.validity}.`
                  : `${plan.name} grants ${plan.credits} owner contact credits that never expire.`
                : isDealer
                ? `${plan.name} gives you Sales Hub access across ${plan.groupIds?.length || 0} selected PIN group(s) for ${plan.validity}.`
                : `${plan.name} gives you up to ${formatListingLimit(plan.listingLimit)} active listings with 0% Restamp platform fee.`
            )
          }
      />

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {ownerPurchaseBlocked && (
          <View style={styles.assuranceBox}>
            <ShieldCheck size={16} color="#B45309" style={{ marginRight: 8 }} />
            <Text style={[styles.assuranceText, { color: "#92400E" }]}>
              {remainingOwnerCredits == null
                ? `Active plan: ${subscription?.planName || "Owner plan"} (Unlimited posting allowance). Another Owner plan cannot be purchased while unlimited credits are active.`
                : `Active plan: ${subscription?.planName || "Owner plan"} · ${remainingOwnerCredits} posting credit${remainingOwnerCredits === 1 ? "" : "s"} remaining. You can purchase another Owner plan after your current posting allowance is exhausted.`}
            </Text>
          </View>
        )}

        {/* CARD 1: SELECTED PLAN CONTAINER */}
        <View style={styles.planCard}>
          <View style={styles.planMainRow}>
            {/* Left Crown / Star Badge */}
            <View style={styles.planIconWrapper}>
              <Crown size={22} color="#2563EB" strokeWidth={2.2} />
            </View>

            {/* Plan Info */}
            <View style={styles.planInfo}>
              <Text style={styles.planTitle}>{plan.name}</Text>
              <Text style={styles.planSubtitle}>
                {isBuyer
                  ? plan.credits == null
                    ? `${plan.validity} • Unlimited Contacts`
                    : `${plan.credits} Contact Credits • ${plan.validity || "No expiry"}`
                  : isDealer
                  ? `${plan.validity} • ${plan.groupIds?.length || 0} PIN group${(plan.groupIds?.length || 0) === 1 ? "" : "s"}`
                  : `${plan.validity} • Up to ${formatListingLimit(plan.listingLimit)} Listings`}
              </Text>
              {isDealer && !!plan.selectedGroups?.length && (
                <Text style={styles.planSubtitle} numberOfLines={3}>
                  {plan.selectedGroups
                    .map((g) => (g.pincode ? `${g.pincode} (${(g.localities || []).slice(0, 2).join(", ") || g.display_name})` : g.display_name))
                    .join(" · ")}
                </Text>
              )}
            </View>

            {/* Right Selected Circle Badge */}
            <View style={styles.selectedCheckCircle}>
              <Check size={13} color="#FFFFFF" strokeWidth={3} />
            </View>
          </View>

          {/* Benefits Checklist */}
          <View style={styles.benefitsDivider} />
          <View style={styles.benefitsList}>
            {(plan.features && plan.features.length > 0 ? plan.features : [
              "0% Restamp platform fee & direct buyer inquiries",
              "Owner or Mediator listing classification badge",
              "Site visit scheduling & priority placement",
            ]).map((feat, fIdx) => (
              <View key={fIdx} style={styles.benefitItem}>
                <CheckCircle2 size={13} color={COLORS.primary} style={{ marginRight: 8 }} />
                <Text style={styles.benefitText}>{feat}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* CARD 2: ORDER SUMMARY */}
        <View style={styles.summaryCard}>
          <Text style={styles.summaryTitle}>Order Summary</Text>

          <View style={styles.summaryRow}>
            <Text style={styles.summaryKey}>Order Amount</Text>
            <Text style={styles.summaryVal}>₹{basePrice.toFixed(2)}</Text>
          </View>

          {isBuyer && (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryKey}>Credits Received</Text>
              <Text style={styles.summaryVal}>
                {plan.credits == null ? "Unlimited Contacts" : `${plan.credits} Contact Credits`}
              </Text>
            </View>
          )}

          {isDealer && (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryKey}>Rate</Text>
              <Text style={styles.summaryVal}>
                ₹{plan.ratePerPincode} × {plan.groupIds?.length || 0} PIN group{(plan.groupIds?.length || 0) === 1 ? "" : "s"}
              </Text>
            </View>
          )}

          {!isDealer && !isBuyer && (
          <View style={styles.summaryRow}>
            <Text style={styles.summaryKey}>Listing Limit</Text>
            <Text style={styles.summaryVal}>Up to {formatListingLimit(plan.listingLimit)} Properties</Text>
          </View>
          )}

          <View style={styles.summaryRow}>
            <Text style={styles.summaryKey}>Tax (18% GST)</Text>
            <Text style={styles.summaryVal}>Included</Text>
          </View>

          {/* Dashed Separator */}
          <View style={styles.dashedDivider} />

          {/* Total Amount Row with highlight */}
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total Amount</Text>
            <Text style={styles.totalAmount}>
              <Text style={styles.currencySymbol}>₹ </Text>
              {totalAmount.toFixed(2)}
            </Text>
          </View>
        </View>

        {/* Assurance Box */}
        <View style={styles.assuranceBox}>
          <ShieldCheck size={16} color="#16A34A" style={{ marginRight: 8 }} />
          <Text style={styles.assuranceText}>
            {isBuyer
              ? "Buyer credits activate immediately and never expire based on time."
              : "100% money-back guarantee if you don't receive buyer inquiries in 30 days."}
          </Text>
        </View>

        <View style={{ height: 24 }} />
      </ScrollView>

      <PaymentFooter
        primaryLabel={
          ownerPurchaseBlocked
            ? "Posting Credits Remaining"
            : isFreePlan
            ? "Activate Free Plan"
            : "Proceed to Payment"
        }
        onPrimary={handleProceedToPayment}
        secondaryLabel={!isDealer ? "Skip for Now" : undefined}
        onSecondary={!isDealer ? navigateAfterSkipOrFree : undefined}
        loading={isSubmitting}
        disabled={ownerPurchaseBlocked || isSubmitting}
      />

      <ConfirmationModal
        visible={activePlanModalVisible}
        title="Active Plan"
        message={formatActiveOwnerPlanMessage(remainingOwnerCredits)}
        icon={Crown}
        confirmText="Got it"
        cancelText={null}
        onConfirm={() => setActivePlanModalVisible(false)}
        onCancel={() => setActivePlanModalVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  container: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 24,
  },
  planCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#EEF2F6",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 2,
  },
  planMainRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  planIconWrapper: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: "#EFF6FF",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 14,
  },
  planInfo: {
    flex: 1,
  },
  planTitle: {
    fontSize: 16,
    fontWeight: "500",
    color: "#111111",
  },
  planSubtitle: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 3,
    fontWeight: "400",
  },
  selectedCheckCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#2563EB",
    justifyContent: "center",
    alignItems: "center",
  },
  benefitsDivider: {
    height: 1,
    backgroundColor: "#F1F5F9",
    marginTop: 14,
    marginBottom: 12,
  },
  benefitsList: {
    gap: 8,
  },
  benefitItem: {
    flexDirection: "row",
    alignItems: "center",
  },
  benefitText: {
    fontSize: 12,
    color: "#334155",
    fontWeight: "400",
  },
  summaryCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    padding: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#EEF2F6",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  summaryTitle: {
    fontSize: 17,
    fontWeight: "500",
    color: "#111111",
    marginBottom: 16,
    letterSpacing: -0.3,
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  summaryKey: {
    fontSize: 13,
    color: "#64748B",
    fontWeight: "400",
  },
  summaryVal: {
    fontSize: 13,
    fontWeight: "500",
    color: "#111111",
  },
  dashedDivider: {
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    borderStyle: "dashed",
    marginVertical: 14,
  },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  totalLabel: {
    fontSize: 14,
    fontWeight: "500",
    color: "#111111",
  },
  totalAmount: {
    fontSize: 20,
    fontWeight: "500",
    color: "#111111",
  },
  currencySymbol: {
    fontSize: 16,
    fontWeight: "500",
    color: "#0F172A",
  },
  assuranceBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F0FDF4",
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#DCFCE7",
  },
  assuranceText: {
    fontSize: 11,
    color: "#15803D",
    fontWeight: "400",
    flex: 1,
  },
});
