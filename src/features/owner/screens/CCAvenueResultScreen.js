import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Linking,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StackActions } from "@react-navigation/native";
import COLORS from "../../../shared/constants/colors.js";
import PaymentHeader from "../../../shared/components/PaymentHeader.js";
import PaymentFooter from "../../../shared/components/PaymentFooter.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import { useOwner } from "../context/OwnerContext.js";
import { useAgent } from "../../dealerArea/context/DealerAreaContext.js";
import {
  classifyCCAvenueStatus,
  clearPendingCCAvenueCheckout,
  fetchCCAvenuePaymentStatus,
  inferCCAvenueKindFromPlanCode,
  loadPendingCCAvenueCheckout,
  nextCCAvenuePollDelayMs,
  parseCCAvenueDeepLink,
  resolveCCAvenueExitNavigation,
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
  const { refreshPlans } = useOwner();
  const { reloadPlanAndCoverage } = useAgent();
  const [phase, setPhase] = useState("loading"); // loading | pending | failed | auth_required | error
  const [statusData, setStatusData] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);
  const cancelled = Boolean(route?.params?.cancelled);
  const [failureCancelled, setFailureCancelled] = useState(cancelled);
  const [pendingMeta, setPendingMeta] = useState(route?.params?.pendingMeta || null);
  const pendingMetaRef = useRef(pendingMeta);
  pendingMetaRef.current = pendingMeta;
  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const pendingVerifyRef = useRef(false);
  const navigatedRef = useRef(false);
  const terminalRef = useRef(false);
  const requestSeqRef = useRef(0);
  // Backoff polling while the backend still reports INITIATED.
  const pollTimerRef = useRef(null);
  const pollAttemptRef = useRef(0);
  const [polling, setPolling] = useState(false);

  const routeRefParam = route?.params?.ref ? String(route.params.ref) : null;
  const routeOrderIdParam = route?.params?.orderId ? String(route.params.orderId) : null;

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPollTimer();
    };
  }, [clearPollTimer]);

  const resolveLookupTargets = useCallback(async () => {
    let ref = routeRefParam;
    let orderId = routeOrderIdParam;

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
      if (mountedRef.current) {
        setPendingMeta((prev) => prev || stored);
      }
      if (!orderId && stored.order_id) {
        orderId = String(stored.order_id);
      }
    }

    return { ref, orderId, stored };
  }, [routeOrderIdParam, routeRefParam]);

  const verifyStatus = useCallback(
    async ({ fromPoll = false, fromResume = false } = {}) => {
      if (!mountedRef.current || navigatedRef.current || terminalRef.current) return;
      if (inFlightRef.current) {
        if (!fromPoll) pendingVerifyRef.current = true;
        return;
      }

      inFlightRef.current = true;
      clearPollTimer();
      const reqId = ++requestSeqRef.current;

      if (!fromPoll && !fromResume) {
        pollAttemptRef.current = 0;
        setPhase("loading");
      }
      setErrorMessage(null);

      try {
        const { ref, orderId, stored } = await resolveLookupTargets();
        if (!mountedRef.current || requestSeqRef.current !== reqId) return;

        if (!ref && !orderId) {
          setPolling(false);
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

        if (
          !mountedRef.current ||
          requestSeqRef.current !== reqId ||
          terminalRef.current ||
          navigatedRef.current
        ) {
          return;
        }
        if (orderId && res?.order_id && String(res.order_id) !== String(orderId)) {
          return;
        }

        setStatusData(res);
        const effectiveMeta = pendingMetaRef.current || stored;
        const statusInfo = classifyCCAvenueStatus(res, { userCancelled: cancelled });

        if (statusInfo.phase === "success") {
          terminalRef.current = true;
          navigatedRef.current = true;
          setPolling(false);
          clearPollTimer();
          await clearPendingCCAvenueCheckout();
          const kind = inferKindFromStatus(res, effectiveMeta);
          await Promise.all([
            auth?.refreshMe?.().catch(() => {}),
            kind === "owner" ? Promise.resolve(refreshPlans?.()).catch(() => {}) : Promise.resolve(),
            kind === "buyer" ? refreshBuyerPurchaseState().catch(() => {}) : Promise.resolve(),
            kind === "dealer"
              ? Promise.all([
                  fetchDealerPlan().catch(() => {}),
                  reloadPlanAndCoverage?.().catch(() => {}),
                ])
              : Promise.resolve(),
          ]);

          if (!mountedRef.current || requestSeqRef.current !== reqId) return;
          const buyerCreditsAfter =
            kind === "buyer" && typeof res?.credits_granted === "number"
              ? {
                  creditsGranted: res.credits_granted,
                  freeCredits: res.free_unlocks_remaining,
                  purchasedCredits: res.credit_balance,
                  totalCredits: res.total_credits_remaining,
                }
              : {};
          navigation.reset({
            index: 0,
            routes: [
              {
                name: "OwnerPaymentSuccess",
                params: {
                  kind,
                  simulated: false,
                  planName: effectiveMeta?.planName || res?.plan_code || "Plan",
                  planValidity: effectiveMeta?.planValidity || "30 Days",
                  listingLimit:
                    effectiveMeta?.listingLimit ||
                    (kind === "dealer" ? "Dealer PIN Pack" : "Active Subscription"),
                  amountPaid: formatAmountFromStatus(res, effectiveMeta),
                  txnId: res?.transaction_id || res?.order_id || "—",
                  ...buyerCreditsAfter,
                },
              },
            ],
          });
          return;
        }

        if (statusInfo.phase === "failed") {
          terminalRef.current = true;
          setPolling(false);
          clearPollTimer();
          await clearPendingCCAvenueCheckout();
          if (!mountedRef.current || requestSeqRef.current !== reqId) return;
          setFailureCancelled(statusInfo.isCancelled);
          setPhase("failed");
          return;
        }

        // Still INITIATED / PENDING: never mark failed or grant access while uncertain.
        setPhase("pending");
        const delay = nextCCAvenuePollDelayMs(pollAttemptRef.current, { cancelled });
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
        if (
          !mountedRef.current ||
          requestSeqRef.current !== reqId ||
          terminalRef.current ||
          navigatedRef.current
        ) {
          return;
        }
        setPolling(false);
        if (err?.status === 401) {
          setPhase("auth_required");
          setErrorMessage("Your session expired. Please sign in to verify your payment.");
        } else {
          setPhase("error");
          const offline = err?.kind === "offline" || err?.kind === "timeout";
          setErrorMessage(
            offline
              ? "No internet connection. Unable to reach Restamp servers right now. Your payment status has not been changed."
              : err?.message ||
                  "Unable to verify payment status right now. Please check your connection and try again."
          );
        }
      } finally {
        inFlightRef.current = false;
        if (
          pendingVerifyRef.current &&
          mountedRef.current &&
          !terminalRef.current &&
          !navigatedRef.current
        ) {
          pendingVerifyRef.current = false;
          Promise.resolve().then(() => {
            verifyStatusRef.current?.({ fromResume: true });
          });
        }
      }
    },
    [auth, cancelled, clearPollTimer, navigation, refreshPlans, reloadPlanAndCoverage, resolveLookupTargets]
  );

  const verifyStatusRef = useRef(verifyStatus);
  verifyStatusRef.current = verifyStatus;

  useEffect(() => {
    terminalRef.current = false;
    navigatedRef.current = false;
    pollAttemptRef.current = 0;
    requestSeqRef.current += 1;
    setFailureCancelled(cancelled);
    verifyStatus();
  }, [cancelled, routeOrderIdParam, routeRefParam, verifyStatus]);

  useEffect(() => {
    const sub = AppState.addEventListener?.("change", (nextState) => {
      if (nextState === "active" && !terminalRef.current && !navigatedRef.current) {
        verifyStatusRef.current?.({ fromResume: true });
      }
    });
    return () => sub?.remove?.();
  }, []);

  useEffect(() => {
    const sub = Linking.addEventListener?.("url", (event) => {
      const parsed = parseCCAvenueDeepLink(event?.url);
      if (parsed.ref || parsed.orderId) {
        terminalRef.current = false;
        navigatedRef.current = false;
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

  const applyExitAction = useCallback(
    (exitPlan) => {
      if (exitPlan?.type === "GO_BACK") {
        navigation.goBack();
        return;
      }
      if (exitPlan?.type === "POP" && exitPlan.count > 0) {
        navigation.dispatch(StackActions.pop(exitPlan.count));
        return;
      }
      if (exitPlan?.type === "RESET" && Array.isArray(exitPlan.routes)) {
        navigation.reset({ index: exitPlan.index, routes: exitPlan.routes });
        return;
      }
      navigation.navigate("RolePlans", { lockedTab: "owner" });
    },
    [navigation]
  );

  const handleBackToPlans = useCallback(() => {
    clearPollTimer();
    terminalRef.current = true;
    navigatedRef.current = true;
    setPolling(false);
    if (cancelled || phase === "failed") {
      clearPendingCCAvenueCheckout().catch(() => {});
    }
    const kind = inferKindFromStatus(statusData, pendingMetaRef.current);
    const exitPlan = resolveCCAvenueExitNavigation(navigation.getState?.(), { kind });
    applyExitAction(exitPlan);
  }, [applyExitAction, cancelled, clearPollTimer, navigation, phase, statusData]);

  const handleRetryPayment = useCallback(() => {
    clearPollTimer();
    terminalRef.current = true;
    navigatedRef.current = true;
    setPolling(false);
    clearPendingCCAvenueCheckout().catch(() => {});
    const kind = inferKindFromStatus(statusData, pendingMetaRef.current);
    const exitPlan = resolveCCAvenueExitNavigation(navigation.getState?.(), {
      kind,
      forRetryPayment: true,
    });
    applyExitAction(exitPlan);
  }, [applyExitAction, clearPollTimer, navigation, statusData]);

  const handleBackToPlansRef = useRef(handleBackToPlans);
  handleBackToPlansRef.current = handleBackToPlans;

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      handleBackToPlansRef.current?.();
      return true;
    });
    return () => sub?.remove?.();
  }, []);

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
            <Text style={styles.title}>
              {polling
                ? cancelled
                  ? "Checking Your Payment"
                  : "Payment Pending"
                : "Payment Confirmation Pending"}
            </Text>
            <Text style={styles.subtitle}>
              {polling
                ? cancelled
                  ? "You left the payment page. Checking with CCAvenue whether a transaction was completed."
                  : "Waiting for the bank to confirm. This page updates automatically."
                : cancelled
                  ? "Confirmation has not been received yet and your plan has not been activated. If you cancelled checkout, you can safely return to Plans, or tap Refresh Status to check again."
                  : "Still awaiting confirmation from CCAvenue. Your plan has not been activated yet. If money was debited, tap Refresh Status or check again shortly."}
            </Text>
            {statusData?.order_id ? (
              <Text style={styles.orderMeta}>Order ID: {statusData.order_id}</Text>
            ) : null}
          </>
        ) : null}

        {phase === "failed" ? (
          <>
            <Text style={styles.title}>
              {failureCancelled ? "Payment Cancelled" : "Payment Failed"}
            </Text>
            <Text style={styles.subtitle}>
              {failureCancelled
                ? "Your payment was cancelled. No amount was charged and your plan has not been activated."
                : "CCAvenue reported that this transaction did not complete. Your plan has not been activated."}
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
          onPrimary={handleRetryPayment}
          secondaryLabel="Back to Plans"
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
