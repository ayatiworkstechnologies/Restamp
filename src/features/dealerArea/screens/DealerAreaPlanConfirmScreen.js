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
} from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import { useRequireAuth } from "../../auth/useRequireAuth.js";
import {
  createCCAvenueCheckout,
  formatCCAvenueCheckoutError,
  getCCAvenueReturnUrl,
  loadPendingCCAvenueCheckout,
  prepareDirectCCAvenueCheckoutParams,
  savePendingCCAvenueCheckout,
  shouldOfferPendingCheckoutResume,
} from "../../../shared/api/ccaAvenue.js";

export default function AgentPlanConfirmScreen({ route, navigation }) {
  const rawPlan = route?.params?.plan || {
    id: "agent-pro",
    name: "Dealer Pro Plan",
    locationLimit: 10,
    price: "₹6,999",
    priceNumeric: 6999,
    validity: "1 Month",
  };
  const plan = { ...rawPlan, kind: rawPlan?.kind || "dealer" };

  const selectedLocalities =
    route?.params?.selectedLocalities || plan?.localities || [];
  const groupIds = Array.isArray(plan?.groupIds)
    ? plan.groupIds
    : Array.isArray(route?.params?.groupIds)
      ? route.params.groupIds
      : [];

  const [isSubmitting, setIsSubmitting] = useState(false);
  const payInFlightRef = useRef(false);
  const idempotencyKeyRef = useRef(
    route?.params?.idempotencyKey || `ck_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  );

  const basePrice =
    plan.totalPricePaise != null
      ? Number(plan.totalPricePaise) / 100
      : plan.priceNumeric || (parseInt(String(plan.price || "").replace(/[^0-9]/g, ""), 10) || 6999);
  const totalAmount = basePrice;

  const requireAuth = useRequireAuth(navigation);

  const startDealerCCAvenueCheckout = async ({ skipPendingCheck = false } = {}) => {
    if (isSubmitting || payInFlightRef.current) return;

    let prepared;
    try {
      prepared = prepareDirectCCAvenueCheckoutParams({
        plan: { ...plan, groupIds },
        localities: selectedLocalities,
        totalAmount,
        formattedAmount: `₹${totalAmount.toLocaleString("en-IN")}`,
        returnUrl: getCCAvenueReturnUrl(),
      });
    } catch (validationErr) {
      Alert.alert(
        "Selection required",
        validationErr?.message || "Please review your selected Dealer package and try again."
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
              onPress: () => startDealerCCAvenueCheckout({ skipPendingCheck: true }),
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
          { text: "Log in", onPress: () => requireAuth(() => startDealerCCAvenueCheckout({ skipPendingCheck: true })) },
        ]);
      } else {
        Alert.alert("CCAvenue Checkout Failed", formatCCAvenueCheckoutError(err));
      }
    } finally {
      payInFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleProceedToPayment = () => {
    if (isSubmitting || payInFlightRef.current) return;
    requireAuth(() => {
      void startDealerCCAvenueCheckout();
    });
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      <PaymentHeader
        title="Confirm Plan"
        onBack={() => navigation.goBack()}
        onRightPress={() =>
            Alert.alert(
              "Plan Information",
              `${plan.name} gives you direct buyer leads across ${selectedLocalities.length} selected localities with 0% brokerage assurance.`,
            )
          }
      />

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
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
                {plan.validity || "1 Month"} • Up to {plan.locationLimit || 10}{" "}
                Locations
              </Text>
            </View>

            {/* Right Selected Circle Badge */}
            <View style={styles.selectedCheckCircle}>
              <Check size={13} color="#FFFFFF" strokeWidth={3} />
            </View>
          </View>

          {/* Benefits Checklist */}
          <View style={styles.benefitsDivider} />
          <View style={styles.benefitsList}>
            <View style={styles.benefitItem}>
              <CheckCircle2
                size={13}
                color={COLORS.primary}
                style={{ marginRight: 8 }}
              />
              <Text style={styles.benefitText}>
                0% Brokerage & direct buyer inquiries
              </Text>
            </View>
            <View style={styles.benefitItem}>
              <CheckCircle2
                size={13}
                color={COLORS.primary}
                style={{ marginRight: 8 }}
              />
              <Text style={styles.benefitText}>
                Verified Agent badge on search results
              </Text>
            </View>
            <View style={styles.benefitItem}>
              <CheckCircle2
                size={13}
                color={COLORS.primary}
                style={{ marginRight: 8 }}
              />
              <Text style={styles.benefitText}>
                Site visit scheduling & priority placement
              </Text>
            </View>
          </View>
        </View>

        {/* CARD 2: ORDER SUMMARY */}
        <View style={styles.summaryCard}>
          <Text style={styles.summaryTitle}>Order Summary</Text>

          <View style={styles.summaryRow}>
            <Text style={styles.summaryKey}>Order Amount</Text>
            <Text style={styles.summaryVal}>₹{basePrice.toFixed(2)}</Text>
          </View>

          <View style={styles.summaryRow}>
            <Text style={styles.summaryKey}>Location Limit</Text>
            <Text style={styles.summaryVal}>
              {selectedLocalities.length} Localities ({plan.locationLimit || 10}{" "}
              Limit)
            </Text>
          </View>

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
            100% money-back guarantee if you don't receive buyer inquiries in 30
            days.
          </Text>
        </View>

        <View style={{ height: 24 }} />
      </ScrollView>

      <PaymentFooter
        primaryLabel="Proceed to Payment"
        onPrimary={handleProceedToPayment}
        loading={isSubmitting}
        disabled={isSubmitting}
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
