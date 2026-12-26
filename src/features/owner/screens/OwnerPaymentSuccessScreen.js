import React, { useEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  StatusBar,
  Animated,
  Alert,
  BackHandler,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import PaymentHeader from "../../../shared/components/PaymentHeader.js";
import PaymentInvoice from "../../../shared/components/PaymentInvoice.js";
import PaymentFooter from "../../../shared/components/PaymentFooter.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import { ensureRole, enterBuyerFlow, enterDealerFlow } from "../../../shared/api/users.js";

export default function OwnerPaymentSuccessScreen({ route, navigation }) {
  const auth = useAuth();
  const kind = route?.params?.kind || "owner";
  const isDealer = kind === "dealer";
  const isBuyer = kind === "buyer";
  const isSimulated = route?.params?.simulated === true;
  const toDealerPage = isDealer;
  const planName = route?.params?.planName || "Plan";
  const planValidity = route?.params?.planValidity || "30 Days";
  const listingLimit = route?.params?.listingLimit || "Up to 1 Active Listing";
  const creditsGranted = route?.params?.creditsGranted ?? 0;
  const freeCredits = route?.params?.freeCredits ?? 0;
  const purchasedCredits = route?.params?.purchasedCredits ?? 0;
  const totalCredits = route?.params?.totalCredits ?? 0;
  const isUnlimitedBuyer = Boolean(route?.params?.isUnlimitedBuyer);
  const amountPaid = route?.params?.amountPaid || "₹499";
  const txnId = route?.params?.txnId || "—";

  const billedName =
    auth?.user?.name ||
    auth?.user?.full_name ||
    (isBuyer ? "Restamp Buyer" : isDealer ? "Restamp Dealer" : "Restamp Owner");
  const billedPhone = auth?.user?.phone || auth?.user?.phone_number || "";
  const invoiceDate = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

  const scaleAnim = useRef(new Animated.Value(0.4)).current;
  const redirectTimerRef = useRef(null);

  const handleGoToDashboard = async () => {
    if (redirectTimerRef.current) {
      clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = null;
    }
    if (isBuyer) {
      await enterBuyerFlow(navigation, auth);
      return;
    }
    if (toDealerPage) {
      await enterDealerFlow(navigation, auth, "Dashboard", undefined, { reset: true });
      return;
    }
    await ensureRole(auth, "OWNER").catch(() => {});
    navigation.reset({
      index: 0,
      routes: [{ name: "OwnerNavigator", params: { screen: "Dashboard" } }],
    });
  };

  const handleGoToProfile = async () => {
    if (redirectTimerRef.current) {
      clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = null;
    }
    if (toDealerPage) {
      await enterDealerFlow(navigation, auth, "Profile", undefined, { reset: true });
      return;
    }
    if (isBuyer) {
      await ensureRole(auth, "BUYER").catch(() => {});
      navigation.reset({
        index: 0,
        routes: [{ name: "MainTabs", params: { screen: "Profile" } }],
      });
      return;
    }
    await ensureRole(auth, "OWNER").catch(() => {});
    navigation.reset({
      index: 0,
      routes: [{ name: "OwnerNavigator", params: { screen: "Profile" } }],
    });
  };

  const handleGoToDashboardRef = useRef(handleGoToDashboard);
  handleGoToDashboardRef.current = handleGoToDashboard;

  useEffect(() => {
    const backSub = BackHandler.addEventListener("hardwareBackPress", () => {
      handleGoToDashboardRef.current?.();
      return true;
    });
    Animated.spring(scaleAnim, {
      toValue: 1,
      friction: 5,
      tension: 65,
      useNativeDriver: Platform.OS !== "web",
    }).start();


    return () => {
      backSub?.remove?.();
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      <PaymentHeader
        title={isBuyer ? "Plan Activated" : "Invoice"}
        onBack={handleGoToDashboard}
        onRightPress={() =>
            Alert.alert(
              isBuyer ? "Buyer Plan" : isDealer ? "Dealer Plan" : "Owner Plan",
              isBuyer
                ? isSimulated
                  ? "Your Buyer plan is active and your credits never expire."
                  : "Your CCAvenue payment was verified by the backend and your Buyer credits are active (never expire)."
                : isSimulated
                ? "Your plan is active in the app."
                : "Your CCAvenue payment was verified by the backend and your plan is active."
            )
          }
      />

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
          <PaymentInvoice
            invoiceNo={txnId}
            date={invoiceDate}
            billedName={billedName}
            billedPhone={billedPhone}
            itemTitle={planName}
            itemSub={
              isBuyer
                ? isUnlimitedBuyer
                  ? `Buyer plan · ${planValidity} · Unlimited Contacts`
                  : `Buyer plan · +${creditsGranted} Contact Credits (No expiry)`
                : `${isDealer ? "Dealer plan" : "Owner plan"} · ${planValidity} · ${listingLimit}`
            }
            amount={amountPaid}
            rows={
              isBuyer
                ? isUnlimitedBuyer
                  ? [{ label: "Access", value: "Unlimited Contacts" }]
                  : [
                      { label: "Credits Granted", value: `+${creditsGranted}` },
                      { label: "Free Credits", value: String(freeCredits) },
                      { label: "Purchased Credits", value: String(purchasedCredits) },
                      { label: "Total Available", value: String(totalCredits) },
                    ]
                : []
            }
            note={
              isBuyer
                ? isSimulated
                  ? "Contact credits never expire."
                  : "Verified CCAvenue payment. Contact credits never expire."
                : isSimulated
                ? "Payment receipt issued by RESTAMP."
                : isDealer
                ? "Verified CCAvenue payment. Coverage is active for your selected PIN code areas."
                : "Verified CCAvenue payment. Your Owner Plan is active."
            }
          />
        </Animated.View>

        <View style={{ height: 20 }} />
      </ScrollView>

      <PaymentFooter
        primaryLabel={isBuyer ? "Browse Properties" : toDealerPage ? "Go to Dealer Dashboard" : "Go to Owner Dashboard"}
        onPrimary={handleGoToDashboard}
        secondaryLabel={isBuyer ? "View Credits in Profile" : "View Details in Profile"}
        onSecondary={handleGoToProfile}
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
    paddingBottom: 20,
  },
  successCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    paddingVertical: 24,
    paddingHorizontal: 20,
    alignItems: "center",
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#EEF2F6",
  },
  badgeCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: "#D1FAE5",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 16,
  },
  innerBadgeCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#10B981",
    justifyContent: "center",
    alignItems: "center",
  },
  statusTitle: {
    fontSize: 20,
    fontWeight: "500",
    color: "#111111",
    textAlign: "center",
    letterSpacing: -0.4,
    marginBottom: 8,
  },
  statusSubtitle: {
    fontSize: 13,
    color: "#64748B",
    textAlign: "center",
    lineHeight: 19,
    marginBottom: 16,
    paddingHorizontal: 10,
  },
  txnBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F0FDF4",
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#DCFCE7",
  },
  txnBadgeText: {
    fontSize: 11,
    fontWeight: "500",
    color: "#15803D",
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
  redirectNoticeBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFBEB",
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#FEF3C7",
  },
  redirectNoticeText: {
    fontSize: 12,
    color: "#B45309",
    fontWeight: "400",
  },
});
