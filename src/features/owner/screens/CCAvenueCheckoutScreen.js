import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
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
  isCCAvenueReturnUrl,
  parseCCAvenueDeepLink,
  submitWebCCAvenueForm,
} from "../../../shared/api/ccaAvenue.js";

export default function CCAvenueCheckoutScreen({ route, navigation }) {
  const checkout = route?.params?.checkout || null;
  const pendingMeta = route?.params?.pendingMeta || null;
  const submittedRef = useRef(false);
  const redirectedRef = useRef(false);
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

  const handleReturnRedirect = useCallback(
    (url) => {
      if (redirectedRef.current || !isCCAvenueReturnUrl(url)) {
        return false;
      }
      redirectedRef.current = true;
      const { ref, orderId } = parseCCAvenueDeepLink(url);
      navigation.replace("CCAvenueResult", {
        ...(ref ? { ref } : {}),
        orderId: orderId || checkout?.order_id || null,
        pendingMeta,
      });
      return true;
    },
    [checkout?.order_id, navigation, pendingMeta]
  );

  const handleShouldStartLoad = useCallback(
    (request) => {
      if (handleReturnRedirect(request?.url)) {
        return false;
      }
      return true;
    },
    [handleReturnRedirect]
  );

  const handleNavigationStateChange = useCallback(
    (navState) => {
      handleReturnRedirect(navState?.url);
    },
    [handleReturnRedirect]
  );

  const handleCheckStatus = () => {
    if (!checkout?.order_id) {
      navigation.goBack();
      return;
    }
    navigation.replace("CCAvenueResult", {
      orderId: checkout.order_id,
      pendingMeta,
    });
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

  const handleRetryNativeWebView = () => {
    setWebViewError(null);
    setWebViewLoading(true);
    setWebViewKey((k) => k + 1);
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
              primaryLabel="Retry Gateway"
              onPrimary={handleRetryNativeWebView}
              secondaryLabel="Check Payment Status"
              onSecondary={handleCheckStatus}
            />
          </>
        ) : (
          <View style={styles.webViewContainer}>
            <WebView
              key={webViewKey}
              source={{ html: autoPostHtml, baseUrl: checkout.transaction_url }}
              originWhitelist={["https://*", "http://*", "restamp://*"]}
              javaScriptEnabled
              domStorageEnabled
              sharedCookiesEnabled
              onLoadStart={() => setWebViewLoading(true)}
              onLoadEnd={() => setWebViewLoading(false)}
              onShouldStartLoadWithRequest={handleShouldStartLoad}
              onNavigationStateChange={handleNavigationStateChange}
              onError={(event) => {
                setWebViewLoading(false);
                setWebViewError(
                  event?.nativeEvent?.description ||
                    "Network error while loading CCAvenue payment gateway."
                );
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
            <Text style={styles.metaValue}>{pendingMeta?.planName || checkout.plan}</Text>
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
