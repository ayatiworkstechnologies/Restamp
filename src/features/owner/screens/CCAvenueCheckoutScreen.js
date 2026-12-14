import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Linking,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import COLORS from "../../../shared/constants/colors.js";
import PaymentHeader from "../../../shared/components/PaymentHeader.js";
import PaymentFooter from "../../../shared/components/PaymentFooter.js";
import {
  buildCCAvenueAutoPostHtml,
  classifyCheckoutNavigation,
  createCCAvenueCheckout,
  formatCCAvenueCheckoutError,
  savePendingCCAvenueCheckout,
  submitWebCCAvenueForm,
} from "../../../shared/api/ccaAvenue.js";

// The auto-post page is served as if from our registered website domain.
// CCAvenue validates the referring domain against the one registered in
// M.A.R.S. (http://www.restamp.in). TODO: confirm with CCAvenue that
// "https://www.restamp.in" is accepted as the origin for in-app WebView
// checkout before going live.
const CHECKOUT_BASE_URL = "https://www.restamp.in";

export default function CCAvenueCheckoutScreen({ route, navigation }) {
  const [checkout, setCheckout] = useState(route?.params?.checkout || null);
  const pendingMeta = route?.params?.pendingMeta || null;
  const checkoutRequest = route?.params?.checkoutRequest || null;
  const submittedRef = useRef(false);
  const redirectedRef = useRef(false);
  // Set right before we navigate away on purpose, so the back-guard lets it through.
  const leavingRef = useRef(false);
  const [recreating, setRecreating] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [webViewLoading, setWebViewLoading] = useState(true);
  const [webViewError, setWebViewError] = useState(null);
  const [webViewKey, setWebViewKey] = useState(0);

  const autoPostHtml = useMemo(() => {
    if (!checkout?.transaction_url || !checkout?.access_code || !checkout?.enc_request) {
      return null;
    }
    try {
      return buildCCAvenueAutoPostHtml(checkout);
    } catch {
      return null;
    }
  }, [checkout]);

  useEffect(() => {
    if (Platform.OS !== "web" || submittedRef.current || !checkout) {
      return;
    }
    submittedRef.current = true;
    try {
      submitWebCCAvenueForm(checkout);
    } catch (err) {
      setSubmitError(err?.message || "Unable to open CCAvenue checkout form.");
    }
  }, [checkout]);

  const goToResult = useCallback(
    (params = {}) => {
      if (redirectedRef.current) return;
      redirectedRef.current = true;
      leavingRef.current = true;
      navigation.replace("CCAvenueResult", {
        ...(params.ref ? { ref: params.ref } : {}),
        orderId: params.orderId || checkout?.order_id || null,
        pendingMeta,
        ...(params.cancelled ? { cancelled: true } : {}),
      });
    },
    [checkout?.order_id, navigation, pendingMeta]
  );

  const openExternalApp = useCallback(async ({ url, fallbackUrl }) => {
    try {
      if (url) {
        await Linking.openURL(url);
        return;
      }
    } catch {
      // No app installed for this scheme: fall through to the fallback.
    }
    if (fallbackUrl) {
      try {
        await Linking.openURL(fallbackUrl);
        return;
      } catch {
        // ignore
      }
    }
    Alert.alert(
      "Payment app not found",
      "Install a UPI app or choose another payment method on the CCAvenue page."
    );
  }, []);

  // Decide every WebView navigation (see classifyCheckoutNavigation).
  const handleShouldStartLoad = useCallback(
    (request) => {
      const decision = classifyCheckoutNavigation(request?.url);
      if (decision.action === "result") {
        goToResult(decision);
        return false;
      }
      if (decision.action === "external") {
        openExternalApp(decision);
        return false;
      }
      return decision.action === "load";
    },
    [goToResult, openExternalApp]
  );

  // Some Android redirects skip onShouldStartLoadWithRequest; catch the
  // result URL here too (goToResult is idempotent).
  const handleNavigationStateChange = useCallback(
    (navState) => {
      const decision = classifyCheckoutNavigation(navState?.url);
      if (decision.action === "result") goToResult(decision);
    },
    [goToResult]
  );

  // Hardware back, header back and swipe all go through this one guard.
  // Leaving never assumes failure: the result screen asks the backend.
  const confirmCancel = useCallback(
    (onConfirm) => {
      Alert.alert(
        "Cancel payment?",
        "If you already paid, your plan will still activate. We'll check the payment status now.",
        [
          { text: "Continue paying", style: "cancel" },
          { text: "Cancel payment", style: "destructive", onPress: onConfirm },
        ]
      );
    },
    []
  );

  useEffect(() => {
    if (Platform.OS === "web" || !checkout) return undefined;
    const unsubscribe = navigation.addListener("beforeRemove", (event) => {
      if (leavingRef.current) return;
      if (typeof navigation?.isFocused === "function" && !navigation.isFocused()) return;
      event.preventDefault();
      confirmCancel(() => goToResult({ cancelled: true }));
    });
    const backSub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (leavingRef.current) return false;
      if (typeof navigation?.isFocused === "function" && !navigation.isFocused()) return false;
      confirmCancel(() => goToResult({ cancelled: true }));
      return true;
    });
    return () => {
      unsubscribe();
      backSub.remove();
    };
  }, [checkout, confirmCancel, goToResult, navigation]);

  const handleCheckStatus = () => {
    if (!checkout?.order_id) {
      leavingRef.current = true;
      navigation.goBack();
      return;
    }
    goToResult({ orderId: checkout.order_id });
  };

  const handleRetryWebSubmit = () => {
    if (Platform.OS !== "web" || !checkout) return;
    setSubmitError(null);
    try {
      submitWebCCAvenueForm(checkout);
    } catch (err) {
      setSubmitError(err?.message || "Unable to submit CCAvenue checkout form.");
    }
  };

  // A CCAvenue checkout cannot be re-posted once it errors mid-way, so Retry
  // creates a fresh order. Warn first: the old order may already be paid.
  const handleRetryNativeWebView = () => {
    if (!checkoutRequest) {
      setWebViewError(null);
      setWebViewLoading(true);
      setWebViewKey((k) => k + 1);
      return;
    }
    Alert.alert(
      "Start a new payment?",
      "If money was already debited, tap Check status instead so you are not charged twice.",
      [
        { text: "Check status", onPress: handleCheckStatus },
        {
          text: "Start new payment",
          onPress: async () => {
            setRecreating(true);
            try {
              const fresh = await createCCAvenueCheckout(checkoutRequest);
              await savePendingCCAvenueCheckout({
                order_id: fresh.order_id,
                payment_id: fresh.payment_id,
                role: pendingMeta?.kind,
                kind: pendingMeta?.kind,
                plan: fresh.plan?.code || null,
                groupIds: pendingMeta?.groupIds,
                durationDays: pendingMeta?.durationDays,
              });
              setCheckout(fresh);
              setWebViewError(null);
              setWebViewLoading(true);
              setWebViewKey((k) => k + 1);
            } catch (err) {
              setWebViewError(formatCCAvenueCheckoutError(err));
            } finally {
              setRecreating(false);
            }
          },
        },
      ]
    );
  };

  const handleLoadError = (description) => {
    setWebViewLoading(false);
    setWebViewError(
      description ||
        "We couldn't load the payment page. Check your connection, then retry or check your payment status."
    );
  };

  if (!checkout || !autoPostHtml) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
        <PaymentHeader title="CCAvenue Checkout" onBack={() => navigation.goBack()} />
        <View style={styles.centerBox}>
          <Text style={styles.title}>Checkout Session Unavailable</Text>
          <Text style={styles.subtitle}>
            The CCAvenue checkout payload is incomplete or expired. Please return and start payment again.
          </Text>
        </View>
        <PaymentFooter primaryLabel="Back to Payment" onPrimary={() => navigation.goBack()} />
      </SafeAreaView>
    );
  }

  const amountDisplay =
    pendingMeta?.formattedAmount ||
    (Number.isFinite(Number(checkout.amount_paise))
      ? `₹${(Number(checkout.amount_paise) / 100).toLocaleString("en-IN")}`
      : "—");

  if (Platform.OS !== "web") {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
        <PaymentHeader title="CCAvenue Checkout" onBack={() => navigation.goBack()} />

        {webViewError ? (
          <>
            <View style={styles.centerBox}>
              <Text style={styles.title}>Unable to Load CCAvenue</Text>
              <Text style={styles.subtitle}>{webViewError}</Text>
            </View>
            <PaymentFooter
              primaryLabel="Check Payment Status"
              onPrimary={handleCheckStatus}
              secondaryLabel="Retry"
              onSecondary={handleRetryNativeWebView}
              loading={recreating}
            />
          </>
        ) : (
          <View style={styles.webViewContainer}>
            <WebView
              key={webViewKey}
              source={{ html: autoPostHtml, baseUrl: CHECKOUT_BASE_URL }}
              // Every scheme reaches onShouldStartLoadWithRequest, which decides
              // (load / open UPI app / show result / block).
              originWhitelist={["*"]}
              javaScriptEnabled
              domStorageEnabled
              thirdPartyCookiesEnabled
              sharedCookiesEnabled
              setSupportMultipleWindows={false}
              onLoadStart={() => setWebViewLoading(true)}
              onLoadEnd={() => setWebViewLoading(false)}
              onShouldStartLoadWithRequest={handleShouldStartLoad}
              onNavigationStateChange={handleNavigationStateChange}
              onError={(event) => handleLoadError(event?.nativeEvent?.description)}
              onHttpError={(event) => {
                const code = Number(event?.nativeEvent?.statusCode);
                if (code >= 500 || code === 404) {
                  handleLoadError(`The payment page returned an error (HTTP ${code}).`);
                }
              }}
              style={styles.webView}
            />
            {webViewLoading ? (
              <View style={styles.loadingOverlay}>
                <ActivityIndicator size="large" color={COLORS.primary} />
                <Text style={styles.loadingText}>Connecting securely to CCAvenue...</Text>
              </View>
            ) : null}
          </View>
        )}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <PaymentHeader title="CCAvenue Checkout" onBack={() => navigation.goBack()} />

      <View style={styles.centerBox}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.title}>Redirecting to CCAvenue...</Text>
        <Text style={styles.subtitle}>
          Your encrypted payment request is being submitted to CCAvenue.
        </Text>

        <View style={styles.metaCard}>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Order ID</Text>
            <Text style={styles.metaValue}>{checkout.order_id}</Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Plan</Text>
            <Text style={styles.metaValue}>{pendingMeta?.planName || checkout?.plan?.name || "—"}</Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Amount</Text>
            <Text style={styles.metaValue}>{amountDisplay}</Text>
          </View>
        </View>

        {submitError ? <Text style={styles.errorText}>{submitError}</Text> : null}
      </View>

      <PaymentFooter
        primaryLabel="Continue to CCAvenue"
        onPrimary={handleRetryWebSubmit}
        secondaryLabel="Check Status"
        onSecondary={handleCheckStatus}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  webViewContainer: {
    flex: 1,
    position: "relative",
    backgroundColor: "#FFFFFF",
  },
  webView: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(255, 255, 255, 0.92)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 24,
  },
  loadingText: {
    marginTop: 14,
    fontSize: 14,
    color: COLORS.textMuted || "#6B7280",
    textAlign: "center",
  },
  centerBox: {
    flex: 1,
    paddingHorizontal: 24,
    justifyContent: "center",
    alignItems: "center",
  },
  title: {
    marginTop: 18,
    fontSize: 20,
    fontWeight: "700",
    color: COLORS.textDark || "#111827",
    textAlign: "center",
  },
  subtitle: {
    marginTop: 10,
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textMuted || "#6B7280",
    textAlign: "center",
  },
  metaCard: {
    width: "100%",
    marginTop: 24,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border || "#E5E7EB",
    backgroundColor: "#F9FAFB",
    gap: 10,
  },
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
  },
  metaLabel: {
    fontSize: 13,
    color: COLORS.textMuted || "#6B7280",
  },
  metaValue: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.textDark || "#111827",
    flexShrink: 1,
    textAlign: "right",
  },
  errorText: {
    marginTop: 14,
    fontSize: 13,
    color: COLORS.danger || "#DC2626",
    textAlign: "center",
  },
});
