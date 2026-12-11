import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import COLORS from "../../../shared/constants/colors.js";
import PaymentHeader from "../../../shared/components/PaymentHeader.js";
import PaymentFooter from "../../../shared/components/PaymentFooter.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import {
  clearPendingCCAvenueCheckout,
  fetchCCAvenuePaymentStatus,
  inferCCAvenueKindFromPlanCode,
  loadPendingCCAvenueCheckout,
  nextCCAvenuePollDelayMs,
  parseCCAvenueDeepLink,
} from "../../../shared/api/ccaAvenue.js";
import { refreshBuyerPurchaseState } from "../../../shared/api/buyerPlans.js";
import { fetchDealerPlan } from "../../../shared/api/ownerPlans.js";

function inferKindFromStatus(statusPayload, pendingMeta) {
  // The server's plan code wins over locally stored metadata.
  return inferCCAvenueKindFromPlanCode(statusPayload?.plan_code) || pendingMeta?.kind || "owner";
}

function formatAmountFromStatus(statusPayload, pendingMeta) {
  if (pendingMeta?.formattedAmount) return pendingMeta.formattedAmount;
  const paise = Number(statusPayload?.amount_paise);
  if (Number.isFinite(paise) && paise > 0) {
    return `₹${(paise / 100).toLocaleString("en-IN")}`;
  }
  return "—";
}

export default function CCAvenueResultScreen({ route, navigation }) {
  const auth = useAuth();
  const [phase, setPhase] = useState("loading"); // loading | pending | failed | auth_required | error
  const [statusData, setStatusData] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);
  const [pendingMeta, setPendingMeta] = useState(route?.params?.pendingMeta || null);
  const inFlightRef = useRef(false);
  const navigatedRef = useRef(false);
  // Backoff polling while the backend still reports INITIATED.
  const pollTimerRef = useRef(null);
  const pollAttemptRef = useRef(0);
  const [polling, setPolling] = useState(false);
  const cancelled = Boolean(route?.params?.cancelled);

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const resolveLookupTargets = useCallback(async () => {
    let ref = route?.params?.ref ? String(route.params.ref) : null;
    let orderId = route?.params?.orderId ? String(route.params.orderId) : null;

    if (!ref && !orderId) {
      try {
        const initialUrl = await Linking.getInitialURL();
        const parsed = parseCCAvenueDeepLink(initialUrl);
        ref = parsed.ref || ref;
        orderId = parsed.orderId || orderId;
      } catch {
        // Ignore Linking errors on unsupported environments
      }
    }

    const stored = await loadPendingCCAvenueCheckout();
    if (stored) {
      setPendingMeta((prev) => prev || stored);
      if (!orderId && stored.order_id) {
        orderId = String(stored.order_id);
      }
    }

    return { ref, orderId, stored };
  }, [route?.params?.orderId, route?.params?.ref]);

  const verifyStatus = useCallback(async ({ fromPoll = false } = {}) => {
    if (inFlightRef.current || navigatedRef.current) return;
    inFlightRef.current = true;
    clearPollTimer();
    if (!fromPoll) {
      pollAttemptRef.current = 0;
      setPhase("loading");
    }
    setErrorMessage(null);

    try {
      const { ref, orderId, stored } = await resolveLookupTargets();
      if (!ref && !orderId) {
        setPhase("error");
        setErrorMessage("No pending CCAvenue payment reference was found.");
        return;
      }

      let res;
      try {
        res = await fetchCCAvenuePaymentStatus({ ref, orderId });
      } catch (err) {
        // Expired or invalid opaque ref: fallback to authenticated order_id lookup
        if (err?.status === 400 && ref && orderId) {
          res = await fetchCCAvenuePaymentStatus({ orderId });
        } else {
          throw err;
        }
      }

      setStatusData(res);
      const effectiveMeta = pendingMeta || stored;
      const gatewayStatus = String(res?.status || "").toUpperCase();

      if (gatewayStatus === "SUCCESS") {
        navigatedRef.current = true;
        await clearPendingCCAvenueCheckout();
        const kind = inferKindFromStatus(res, effectiveMeta);
        await Promise.all([
          auth?.refreshUser?.().catch(() => {}),
          kind === "buyer" ? refreshBuyerPurchaseState().catch(() => {}) : Promise.resolve(),
          kind === "dealer" ? fetchDealerPlan().catch(() => {}) : Promise.resolve(),
        ]);

        navigation.replace("OwnerPaymentSuccess", {
          kind,
          simulated: false,
          planName: effectiveMeta?.planName || res?.plan_code || "Plan",
          planValidity: effectiveMeta?.planValidity || "30 Days",
          listingLimit: effectiveMeta?.listingLimit || (kind === "dealer" ? "Dealer PIN Pack" : "Active Subscription"),
          amountPaid: formatAmountFromStatus(res, effectiveMeta),
          txnId: res?.transaction_id || res?.order_id || "—",
        });
        return;
      }

      if (gatewayStatus === "FAILED") {
        await clearPendingCCAvenueCheckout();
        setPhase("failed");
        return;
      }

      // Still INITIATED: keep asking the backend (it re-checks CCAvenue
      // server-to-server on every call), backing off up to ~1 minute.
      setPhase("pending");
      const delay = nextCCAvenuePollDelayMs(pollAttemptRef.current);
      if (delay != null) {
        pollAttemptRef.current += 1;
        setPolling(true);
        pollTimerRef.current = setTimeout(() => {
          pollTimerRef.current = null;
          verifyStatusRef.current?.({ fromPoll: true });
        }, delay);
      } else {
        setPolling(false);
      }
    } catch (err) {
      setPolling(false);
      if (err?.status === 401) {
        setPhase("auth_required");
        setErrorMessage("Your session expired. Please sign in to verify your payment.");
      } else {
        setPhase("error");
        setErrorMessage(
          err?.message || "Unable to verify payment status right now. Please check your connection and try again."
        );
      }
    } finally {
      inFlightRef.current = false;
    }
  }, [auth, clearPollTimer, navigation, pendingMeta, resolveLookupTargets]);

  const verifyStatusRef = useRef(verifyStatus);
  verifyStatusRef.current = verifyStatus;

  useEffect(() => {
    verifyStatus();
  }, [verifyStatus]);

  useEffect(() => clearPollTimer, [clearPollTimer]);

  useEffect(() => {
    const sub = Linking.addEventListener?.("url", (event) => {
      const parsed = parseCCAvenueDeepLink(event?.url);
      if (parsed.ref || parsed.orderId) {
        navigation.setParams({
          ...(parsed.ref ? { ref: parsed.ref } : {}),
          ...(parsed.orderId ? { orderId: parsed.orderId } : {}),
        });
      }
    });
    return () => sub?.remove?.();
  }, [navigation]);

  const handleSignInAndRetry = () => {
    auth?.promptRelogin?.({
      reason: "Sign in to verify your CCAvenue payment status.",
      onSuccess: () => verifyStatus(),
    });
  };

  const handleBackToPlans = () => {
    navigation.navigate("OwnerPlans");
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <PaymentHeader title="Payment Status" onBack={handleBackToPlans} />

      <View style={styles.centerBox}>
        {phase === "loading" ? (
          <>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.title}>Verifying Payment...</Text>
            <Text style={styles.subtitle}>
              Confirming transaction status securely with CCAvenue and Restamp servers.
            </Text>
          </>
        ) : null}

        {phase === "pending" ? (
          <>
            {polling ? <ActivityIndicator size="small" color={COLORS.primary} /> : null}
            <Text style={styles.title}>{cancelled ? "Checking Your Payment" : "Payment Pending"}</Text>
            <Text style={styles.subtitle}>
              {polling
                ? cancelled
                  ? "You left the payment page. We're checking with CCAvenue whether the payment went through."
                  : "Waiting for the bank to confirm. This page updates automatically."
                : "Still awaiting confirmation from the bank. If money was debited, your plan activates automatically once it's confirmed. Tap Refresh Status to check again."}
            </Text>
            {statusData?.order_id ? (
              <Text style={styles.orderMeta}>Order ID: {statusData.order_id}</Text>
            ) : null}
          </>
        ) : null}

        {phase === "failed" ? (
          <>
            <Text style={styles.title}>Payment Failed</Text>
            <Text style={styles.subtitle}>
              CCAvenue reported that this transaction did not complete. Your plan has not been activated.
            </Text>
            {statusData?.order_id ? (
              <Text style={styles.orderMeta}>Order ID: {statusData.order_id}</Text>
            ) : null}
          </>
        ) : null}

        {phase === "auth_required" ? (
          <>
            <Text style={styles.title}>Sign In Required</Text>
            <Text style={styles.subtitle}>{errorMessage}</Text>
          </>
        ) : null}

        {phase === "error" ? (
          <>
            <Text style={styles.title}>Verification Interrupted</Text>
            <Text style={styles.subtitle}>{errorMessage}</Text>
          </>
        ) : null}
      </View>

      {phase === "pending" ? (
        <PaymentFooter
          primaryLabel="Refresh Status"
          onPrimary={() => verifyStatus()}
          loading={polling}
          secondaryLabel="Back to Plans"
          onSecondary={handleBackToPlans}
        />
      ) : null}

      {phase === "failed" ? (
        <PaymentFooter
          primaryLabel="Retry Payment"
          onPrimary={() => navigation.goBack()}
          secondaryLabel="Change Plan"
          onSecondary={handleBackToPlans}
        />
      ) : null}

      {phase === "auth_required" ? (
        <PaymentFooter
          primaryLabel="Sign In to Verify"
          onPrimary={handleSignInAndRetry}
          secondaryLabel="Back to Plans"
          onSecondary={handleBackToPlans}
        />
      ) : null}

      {phase === "error" ? (
        <PaymentFooter
          primaryLabel="Retry Verification"
          onPrimary={() => verifyStatus()}
          secondaryLabel="Back to Plans"
          onSecondary={handleBackToPlans}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#FFFFFF",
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
  orderMeta: {
    marginTop: 16,
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.textDark || "#111827",
  },
});
