/**
 * RESTAMP buyer plans. Reached from a phone reveal that answered 402
 * BUYER_PLAN_REQUIRED (credits used up), Profile, or Menu -> Buyer Plan.
 *
 * Uses the exact same selection -> Confirmation -> Pay Now -> Success screen
 * flow as Owner plans (via OwnerPlanConfirm -> OwnerPayment -> OwnerPaymentSuccess),
 * without Razorpay or external payment gateways.
 *
 * Built from the shared RESTAMP plan/payment components so typography, colors,
 * spacing, and cards stay identical across Buyer, Owner, and Dealer plans.
 */
import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  StyleSheet,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Phone } from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import PlanCard from "../../../shared/components/PlanCard.js";
import PaymentHeader from "../../../shared/components/PaymentHeader.js";
import { useRequireAuth } from "../../auth/useRequireAuth.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import {
  fetchBuyerPlans,
  fetchMyBuyerPlan,
  formatPlanPrice,
} from "../../../shared/api/buyerPlans.js";
import { fetchContactCredits } from "../../../shared/api/contact.js";
import { activateFreePlan } from "../../../shared/api/subscriptions.js";

// `embedded`: rendered as the Buyer tab inside the Plans menu (MenuScreen),
// without its own safe area or header.
export default function BuyerPlansScreen({ navigation, route, embedded = false }) {
  const Shell = embedded ? View : SafeAreaView;
  const shellProps = embedded ? { style: styles.safe } : { style: styles.safe, edges: ["top", "bottom"] };
  const requireAuth = useRequireAuth(navigation);
  const auth = useAuth();
  const hasBuyerRole = Boolean(
    Array.isArray(auth?.user?.available_roles) && auth.user.available_roles.includes("BUYER")
  );
  const fromQuota = route?.params?.reason === "quota";
  const [plans, setPlans] = useState([]);
  const [mine, setMine] = useState(null);
  const [credits, setCredits] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activatingFree, setActivatingFree] = useState(false);
  const [loadError, setLoadError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [list, cc, me] = await Promise.all([
        fetchBuyerPlans(),
        hasBuyerRole ? fetchContactCredits().catch(() => null) : Promise.resolve(null),
        hasBuyerRole ? fetchMyBuyerPlan().catch(() => null) : Promise.resolve(null),
      ]);
      setPlans(list);
      setCredits(cc);
      setMine(me);
    } catch (e) {
      setLoadError("Couldn't load plans. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, [hasBuyerRole]);

  useEffect(() => {
    load();
  }, [load]);

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate("MainTabs");
  };

  const leadsText = (p) =>
    p.lead_limit == null ? "Unlimited owner contacts" : `${p.lead_limit} owner contact credits (no expiry)`;

  const goBuyerHome = () => {
    const rootNav = navigation?.getParent?.() || navigation;
    try {
      rootNav.navigate("MainTabs");
    } catch {
      navigation.navigate("MainTabs");
    }
  };

  const handleSelectPlan = (p) => {
    if (!p) return;
    if (p.is_free) {
      if (mine?.plan_code && mine.plan_code === p.code) {
        goBuyerHome();
        return;
      }
      if (activatingFree) return;
      requireAuth(async () => {
        setActivatingFree(true);
        try {
          await activateFreePlan("BUYER", p.code);
          await auth?.refreshMe?.().catch?.(() => {});
          await load().catch?.(() => {});
          goBuyerHome();
        } catch (err) {
          Alert.alert(
            "Free Plan Unavailable",
            err?.message || "Could not activate the free Buyer plan right now."
          );
        } finally {
          setActivatingFree(false);
        }
      });
      return;
    }
    requireAuth(() => {
      const featureList =
        Array.isArray(p.features) && p.features.length > 0
          ? p.features
          : p.lead_limit == null
          ? [p.leads_label, leadsText(p), p.duration_days ? `${p.duration_days} days validity` : "No expiry"]
          : [p.leads_label, leadsText(p), "Adds cleanly to existing free credits"];
      const planPayload = {
        id: p.code,
        code: p.code,
        kind: "buyer",
        name: p.name,
        price: formatPlanPrice(p.price_paise),
        priceNumeric: Math.round(Number(p.price_paise || 0) / 100),
        credits: p.lead_limit,
        leadLimit: p.lead_limit,
        leadsLabel: p.leads_label,
        validity: p.lead_limit == null ? `${p.duration_days} Days` : "No expiry",
        features: featureList,
      };
      const rootNav = navigation?.getParent?.() || navigation;
      try {
        rootNav.navigate("OwnerPlanConfirm", { plan: planPayload });
      } catch {
        navigation.navigate("OwnerPlanConfirm", { plan: planPayload });
      }
    });
  };

  const exhausted = Boolean(
    fromQuota ||
      (credits &&
        !(credits.legacy_plan && credits.legacy_plan.lead_limit == null) &&
        (credits.total_credits_remaining ?? 0) === 0)
  );

  return (
    <Shell {...shellProps}>
      {!embedded && <PaymentHeader title="Buyer Plans" onBack={goBack} />}

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {exhausted && (
          <View style={styles.quotaBanner}>
            <Phone size={18} color={COLORS.primary} style={{ marginRight: 10 }} />
            <Text style={styles.quotaText}>
              You have used all your contact credits. Upgrade your Buyer plan to unlock more property owner contact numbers.
            </Text>
          </View>
        )}

        {(credits || mine) && (
          <View style={styles.usageCard}>
            <Text style={styles.usageLabel}>Available credits</Text>
            <Text style={styles.usageValue}>
              {credits?.legacy_plan && credits.legacy_plan.lead_limit == null
                ? credits.legacy_plan.plan_name
                : credits
                ? `${credits.total_credits_remaining ?? 0} Total Credits`
                : mine?.plan_name}
            </Text>
            <Text style={styles.usageSub}>
              {credits?.legacy_plan && credits.legacy_plan.lead_limit == null
                ? `${credits.legacy_plan.leads_used ?? 0} contacts viewed · unlimited`
                : credits
                ? `${credits.free_unlocks_remaining ?? 0} free · ${credits.credit_balance ?? 0} purchased · ${credits.total_credits_used ?? 0} used`
                : mine?.lead_limit == null
                ? `${mine.leads_used} contacts viewed · unlimited`
                : `${mine.leads_used} of ${mine.lead_limit} contacts used`}
            </Text>
          </View>
        )}

        {loading ? (
          <ActivityIndicator style={{ marginTop: 40 }} color={COLORS.primary} />
        ) : loadError ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{loadError}</Text>
            <TouchableOpacity onPress={load}>
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : (
          plans.map((p) => {
            const isCurrent = mine?.plan_code === p.code;
            const featureList =
              Array.isArray(p.features) && p.features.length > 0
                ? p.features
                : p.lead_limit == null
                ? [p.leads_label, leadsText(p), p.duration_days ? `${p.duration_days} days validity` : "No expiry"]
                : [p.leads_label, leadsText(p), "Adds cleanly to existing free credits"];
            return (
              <PlanCard
                key={p.code}
                name={p.name}
                price={formatPlanPrice(p.price_paise)}
                isPopular={Boolean(p.recommended)}
                currentLabel={isCurrent ? "Current" : undefined}
                features={featureList}
                buttonText={
                  isCurrent
                    ? "Current Plan"
                    : p.is_free
                    ? activatingFree
                      ? "Activating..."
                      : "Activate Free Plan"
                    : "Choose Plan"
                }
                disabled={isCurrent || (p.is_free && activatingFree)}
                onPress={() => handleSelectPlan(p)}
              />
            );
          })
        )}

        <TouchableOpacity
          style={styles.skipBtn}
          onPress={goBuyerHome}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <Text style={styles.skipBtnText}>Skip for Now</Text>
        </TouchableOpacity>
      </ScrollView>
    </Shell>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#FFFFFF" },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24 },
  quotaBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primaryBorder,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  quotaText: { flex: 1, fontSize: 14, color: COLORS.textDark, lineHeight: 20 },
  usageCard: {
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    borderRadius: 18,
    padding: 15,
    marginBottom: 10,
  },
  usageLabel: { fontSize: 12, color: COLORS.muted },
  usageValue: { fontSize: 16, fontWeight: "700", color: COLORS.textDark, marginTop: 2 },
  usageSub: { fontSize: 13, color: COLORS.textSecondary, marginTop: 4 },
  errorBox: { alignItems: "center", marginTop: 32 },
  errorText: { fontSize: 14, color: COLORS.textSecondary, textAlign: "center" },
  retryText: { fontSize: 14, fontWeight: "600", color: COLORS.primary, marginTop: 10 },
  payError: { fontSize: 14, color: COLORS.danger, textAlign: "center", marginTop: 8 },
  skipBtn: {
    marginTop: 12,
    height: 46,
    borderRadius: 23,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    alignItems: "center",
    justifyContent: "center",
  },
  skipBtnText: { fontSize: 14, fontWeight: "600", color: "#334155" },
});
