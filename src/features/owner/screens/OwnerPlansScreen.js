import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  StatusBar,
  ActivityIndicator,
  TouchableOpacity,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ShieldCheck,
} from "../../../shared/components/HugeIcon.js";
import { useOwner } from "../context/OwnerContext.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import { enterBuyerFlow } from "../../../shared/api/users.js";
import PlanCard from "../../../shared/components/PlanCard.js";
import PaymentHeader from "../../../shared/components/PaymentHeader.js";

import { usePublishedOwnerPlans } from "../hooks/usePublishedOwnerPlans.js";

export default function OwnerPlansScreen({ navigation }) {
  const [propertyCategory, setPropertyCategory] = useState("residential");
  const { setSelectedPlanForCheckout, subscription, hasOwnerPlan } = useOwner();
  const auth = useAuth();
  const {
    plans: currentPlans,
    loading: plansLoading,
    error: plansError,
    reload: reloadPlans,
  } = usePublishedOwnerPlans();

  const handleSelectPlan = (plan) => {
    setSelectedPlanForCheckout({
      ...plan,
      category: propertyCategory,
    });
    navigation.navigate("OwnerPlanConfirm", { plan });
  };

  const handleBackToBuyer = async () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      await enterBuyerFlow(navigation, auth);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      <PaymentHeader title="Choose Your Owner Plan" onBack={handleBackToBuyer} />

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Title & Role Info */}
        <View style={styles.paneHeader}>
          <View style={styles.titleRow}>
            <Text style={styles.paneTitle}>Owner Plans</Text>
            <View style={styles.roleBadgeOwner}>
              <Text style={styles.roleBadgeTextOwner}>Individual</Text>
            </View>
          </View>
        </View>

        {/* Section Header */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.paneSectionHeader}>
            CHOOSE A PLAN • {currentPlans.length} TIERS
          </Text>
        </View>

        {plansLoading && currentPlans.length === 0 ? (
          <View style={{ paddingVertical: 32, alignItems: "center" }}>
            <ActivityIndicator size="small" color="#2563EB" />
            <Text style={{ marginTop: 10, fontSize: 13, color: "#64748B" }}>
              Loading published owner plans...
            </Text>
          </View>
        ) : plansError ? (
          <View style={{ padding: 16, borderRadius: 12, backgroundColor: "#FEF2F2", borderWidth: 1, borderColor: "#FECACA", marginBottom: 14 }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: "#991B1B" }}>
              {plansError}
            </Text>
            <TouchableOpacity
              onPress={() => reloadPlans()}
              style={{ marginTop: 10, alignSelf: "flex-start", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: "#DC2626" }}
              activeOpacity={0.85}
            >
              <Text style={{ fontSize: 12, fontWeight: "700", color: "#FFFFFF" }}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : currentPlans.length === 0 ? (
          <View style={{ paddingVertical: 24, alignItems: "center" }}>
            <Text style={{ fontSize: 13, color: "#64748B" }}>
              No published owner plans are available right now.
            </Text>
          </View>
        ) : (
          currentPlans.map((plan) => {
            const isCurrentOwnerPlan =
              Boolean(hasOwnerPlan && subscription?.active) &&
              ((plan.code && subscription?.code === plan.code) ||
                (plan.id &&
                  (subscription?.code === plan.id ||
                    subscription?.id === plan.id)));
            return (
              <PlanCard
                key={plan.id}
                name={plan.name}
                titlePrefix={plan.titlePrefix}
                titlePrefixColor={plan.titlePrefixColor}
                titleColor={plan.titleColor}
                price={plan.price}
                priceSub1={plan.priceSub1}
                priceSub2={plan.priceSub2}
                isPopular={plan.isPopular}
                currentLabel={isCurrentOwnerPlan ? "Current" : undefined}
                features={plan.features}
                buttonText={
                  isCurrentOwnerPlan
                    ? "Current Plan"
                    : plan.buttonText || "Choose Plan"
                }
                disabled={isCurrentOwnerPlan}
                onPress={() => handleSelectPlan(plan)}
              />
            );
          })
        )}

        {/* Assurance Box */}
        <View style={styles.assuranceBox}>
          <ShieldCheck size={16} color="#16A34A" style={{ marginRight: 8 }} />
          <Text style={styles.assuranceText}>
            No payment is required to activate the Free Plan. Paid plans activate after verified CCAvenue payment.
          </Text>
        </View>

        <TouchableOpacity
          style={{
            marginTop: 12,
            height: 46,
            borderRadius: 23,
            backgroundColor: "#F1F5F9",
            borderWidth: 1,
            borderColor: "#E2E8F0",
            alignItems: "center",
            justifyContent: "center",
          }}
          onPress={() => {
            const rootNav = navigation?.getParent?.() || navigation;
            try {
              rootNav.navigate("OwnerNavigator", { screen: "Dashboard" });
            } catch {
              navigation.navigate("OwnerNavigator", { screen: "Dashboard" });
            }
          }}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <Text style={{ fontSize: 14, fontWeight: "600", color: "#334155" }}>
            Skip for Now
          </Text>
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>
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
    paddingTop: 8,
    paddingBottom: 24,
  },
  paneHeader: {
    marginBottom: 14,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  paneTitle: {
    fontSize: 24,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.4,
  },
  roleBadgeOwner: {
    marginLeft: 10,
    backgroundColor: "#F0FDF4",
    borderWidth: 1,
    borderColor: "#BBF7D0",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  roleBadgeTextOwner: {
    fontSize: 10,
    fontWeight: "600",
    color: "#16A34A",
  },
  paneSubtitle: {
    fontSize: 13,
    color: "#64748B",
    marginTop: 4,
    lineHeight: 18,
  },
  sectionHeaderRow: {
    marginBottom: 12,
  },
  paneSectionHeader: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
    letterSpacing: 0.8,
  },

  /* ================= SLEEK DARK PRICING CARDS ================= */

  assuranceBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F0FDF4",
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#BBF7D0",
    marginTop: 8,
  },
  assuranceText: {
    fontSize: 12,
    color: "#166534",
    fontWeight: "500",
    flex: 1,
    lineHeight: 17,
  },
});
