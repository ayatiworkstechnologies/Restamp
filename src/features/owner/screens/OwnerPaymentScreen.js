import React, { useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  TouchableOpacity,
  TextInput,
  Modal,
  Pressable,
  Alert,
} from "react-native";
import { ScrollView } from "../../../shared/components/KeyboardSafe.js";
import { SafeAreaView } from "react-native-safe-area-context";
import PaymentHeader from "../../../shared/components/PaymentHeader.js";
import PaymentFooter from "../../../shared/components/PaymentFooter.js";
import {
  Plus,
  Check,
  CreditCard,
  Smartphone,
  Building,
  X,
  Crown,
} from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import StatusSheet from "../../../shared/components/StatusSheet.js";
import ConfirmationModal from "../components/ConfirmationModal.js";
import { useOwner } from "../context/OwnerContext.js";
import { useAgent } from "../../dealerArea/context/DealerAreaContext.js";
import { fetchAgentPlan } from "../../../shared/api/dealerAreaPlans.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import { useRequireAuth } from "../../auth/useRequireAuth.js";
import { isPosterTypeConflict, posterTypeConflictMessage } from "../../../shared/api/subscriptions.js";
import { ensureRole } from "../../../shared/api/users.js";
import {
  subscribeOwnerPlan,
  formatActiveOwnerPlanMessage,
  createDealerPinCheckout,
  verifyRazorpayPayment,
  fetchDealerPlan,
  subscribeDealerPinTestPlan,
  isDealerTestPurchaseEnabled,
  isPaymentBypassEnabled,
  purchaseDealerPinsBypass,
} from "../../../shared/api/ownerPlans.js";
import { subscribeBuyerPlan } from "../../../shared/api/buyerPlans.js";
import { openRazorpayCheckout } from "../../../shared/api/razorpay.js";
import {
  createCCAvenueCheckout,
  getCCAvenueReturnUrl,
  loadPendingCCAvenueCheckout,
  savePendingCCAvenueCheckout,
} from "../../../shared/api/ccaAvenue.js";

export default function OwnerPaymentScreen({ route, navigation }) {
  const auth = useAuth();
  const { activateSubscription, activateDealerSubscription, refreshPlans, remainingOwnerCredits } = useOwner();
  const { applyServerPlan, reloadPlanAndCoverage } = useAgent();
  const plan = route?.params?.plan || {
    id: "owner-super",
    name: "Super Plan",
    price: "₹999",
    validity: "45 Days",
    listingLimit: 3,
  };
  const isDealerPlan = plan?.kind === "dealer";
  const isBuyerPlan = plan?.kind === "buyer";
  const idempotencyKeyRef = useRef(
    route?.params?.idempotencyKey || `ck_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  );
  const totalAmount = route?.params?.totalAmount ?? (isDealerPlan ? plan?.priceNumeric ?? 0 : 999);
  const formattedAmount = route?.params?.formattedAmount || `₹${totalAmount.toLocaleString("en-IN")}`;
  // Order summary from the confirmed plan (price before coupon, coupon discount).
  const orderAmount = route?.params?.basePrice ?? plan.priceNumeric ?? totalAmount;
  const promoDiscount = route?.params?.discount ?? 0;
  const inr = (n) => `₹${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const [selectedMethodId, setSelectedMethodId] = useState("card_1");
  const [isProcessing, setIsProcessing] = useState(false);
  const payInFlightRef = useRef(false);
  const [sheetStatus, setSheetStatus] = useState(null); // "processing" | "success" | null
  const pendingSuccess = useRef(null);
  const [showAddMethodModal, setShowAddMethodModal] = useState(false);
  const [newUpiId, setNewUpiId] = useState("");
  const [activePlanModalMessage, setActivePlanModalMessage] = useState(null);

  // Card details state
  const [cardNumber, setCardNumber] = useState("•••• •••• •••• 8463");
  const [cardExpiry, setCardExpiry] = useState("08/29");
  const [cardCvv, setCardCvv] = useState("•••");

  // UPI state
  const [upiId, setUpiId] = useState("raj.kumar@okhdfcbank");

  // Net banking state
  const [selectedBank, setSelectedBank] = useState("HDFC Bank");

  const [paymentMethods, setPaymentMethods] = useState([
    {
      id: "card_1",
      type: "card",
      title: "Card Details",
      subtitle: "Credit or Debit Card • Visa, Master, RuPay",
    },
    {
      id: "upi_1",
      type: "upi",
      title: "Google Pay / UPI",
      subtitle: "raj.kumar@okhdfcbank",
    },
    {
      id: "netbanking_1",
      type: "netbanking",
      title: "Net Banking",
      subtitle: "All Indian Banks (HDFC, SBI, ICICI, Axis)",
    },
  ]);

  // Simulated payment (no gateway connected yet), same as the agent flow.

  // Expired session (401): the stale session has been cleared app-wide; offer
  // Log in, then retry this payment once the user is back.
  const requireAuth = useRequireAuth(navigation);
  const promptRelogin = () =>
    Alert.alert("Session expired", "Your login has expired. Log in again to complete your purchase.", [
      { text: "Cancel", style: "cancel" },
      { text: "Log in", onPress: () => requireAuth(() => handlePay(true)) },
    ]);

  // A CCAvenue order started in the last 15 minutes may still be paid (or
  // being paid in a UPI app). Offer to check it before starting another, so a
  // double tap or a return from the bank never leads to paying twice.
  const handleCCAvenuePay = async ({ skipPendingCheck = false } = {}) => {
    if (isProcessing || payInFlightRef.current) return;
    if (!skipPendingCheck) {
      const pending = await loadPendingCCAvenueCheckout().catch(() => null);
      if (pending?.order_id && Date.now() - Number(pending.savedAt || 0) < 15 * 60 * 1000) {
        Alert.alert(
          "Payment in progress",
          "You started a CCAvenue payment a few minutes ago. Check its status before paying again.",
          [
            {
              text: "Check status",
              onPress: () => navigation.navigate("CCAvenueResult", { orderId: pending.order_id }),
            },
            { text: "Pay again", style: "destructive", onPress: () => handleCCAvenuePay({ skipPendingCheck: true }) },
          ]
        );
        return;
      }
    }
    const isDealer = plan?.kind === "dealer";
    const isBuyer = plan?.kind === "buyer";
    const kind = isDealer ? "dealer" : isBuyer ? "buyer" : "owner";

    const groupIds = isDealer && Array.isArray(plan?.groupIds) ? plan.groupIds : [];
    const durationDays = isDealer
      ? Number(plan?.durationDays || (String(plan?.validity || "").includes("60") ? 60 : 30))
      : undefined;

    if (isDealer && (!groupIds.length || (durationDays !== 30 && durationDays !== 60))) {
      Alert.alert("Selection required", "Please go back and select at least one PIN code.");
      return;
    }

    payInFlightRef.current = true;
    setIsProcessing(true);
    try {
      const checkoutRequest = {
        kind,
        code: plan?.code || plan?.id,
        plan: plan?.code || plan?.id,
        groupIds,
        durationDays,
        returnUrl: getCCAvenueReturnUrl(),
      };
      const checkout = await createCCAvenueCheckout({
        ...checkoutRequest,
        idempotencyKey: idempotencyKeyRef.current,
      });

      const pendingMeta = {
        kind,
        planName: plan?.name || checkout?.plan?.name || "Plan",
        planValidity: plan?.validity || (durationDays ? `${durationDays} Days` : "30 Days"),
        listingLimit:
          plan?.listingLimit ||
          plan?.leadsLabel ||
          (isDealer ? `${groupIds.length} PIN Group(s)` : "Active Subscription"),
        groupIds,
        durationDays,
        formattedAmount: formattedAmount || plan?.price || null,
      };

      await savePendingCCAvenueCheckout({
        order_id: checkout.order_id,
        payment_id: checkout.payment_id,
        role: kind,
        kind,
        plan: checkout?.plan?.code || null,
        groupIds,
        durationDays,
      });

      navigation.navigate("CCAvenueCheckout", {
        checkout,
        pendingMeta,
        checkoutRequest,
      });
    } catch (err) {
      if (err?.status === 401) {
        Alert.alert("Session expired", "Your login has expired. Log in again to complete your purchase.", [
          { text: "Cancel", style: "cancel" },
          { text: "Log in", onPress: () => requireAuth(() => handleCCAvenuePay({ skipPendingCheck: true })) },
        ]);
      } else {
        Alert.alert(
          "CCAvenue Checkout Failed",
          err?.message || "Unable to initiate CCAvenue checkout right now. Please try again."
        );
      }
    } finally {
      payInFlightRef.current = false;
      setIsProcessing(false);
    }
  };

  const handlePay = async (shouldSucceed = true) => {
    if (isProcessing || payInFlightRef.current) return;
    const isDealer = plan?.kind === "dealer";

    if (isDealer) {
      const groupIds = Array.isArray(plan?.groupIds) ? plan.groupIds : [];
      const durationDays = Number(plan?.durationDays || (String(plan?.validity || "").includes("60") ? 60 : 30));
      if (!groupIds.length || (durationDays !== 30 && durationDays !== 60)) {
        Alert.alert("Selection required", "Please go back and select at least one PIN code.");
        return;
      }

      payInFlightRef.current = true;
      setIsProcessing(true);
      setSheetStatus("processing");
      try {
        // TEMPORARY payment bypass (backend decides via /payments/config;
        // never in production): activate the PIN groups WITHOUT Razorpay and
        // never call /payments/checkout. Price, PIN validity, duplicates and
        // role are all enforced server-side; the per-screen idempotency key
        // makes a repeated tap/retry return the same purchase.
        if (await isPaymentBypassEnabled()) {
          await ensureRole(auth, "BROKER");
          const activated = await purchaseDealerPinsBypass({
            groupIds,
            durationDays,
            idempotencyKey: idempotencyKeyRef.current,
          });
          const purchase = activated?.purchase || {};
          const paidPaise =
            typeof purchase.total_price_paise === "number"
              ? purchase.total_price_paise
              : Number(activated?.amount_paise || 0);
          const paidFormatted = `₹${Math.round(paidPaise / 100).toLocaleString("en-IN")}`;
          const resolvedDays = Number(purchase.duration_days || durationDays);
          const pinCount =
            typeof purchase.pin_count === "number" ? purchase.pin_count : groupIds.length;
          const txnId = activated?.transaction_id || `BYPASS-${Date.now().toString().slice(-8)}`;

          if (activated?.has_plan) applyServerPlan?.(activated);
          const [serverPlan, serverAgent] = await Promise.all([
            fetchDealerPlan().catch(() => null),
            fetchAgentPlan().catch(() => null),
          ]);
          if (serverAgent) applyServerPlan?.(serverAgent);
          activateDealerSubscription({
            ...plan,
            ...(serverPlan || {}),
            durationDays: resolvedDays,
            validity: `${resolvedDays} Days`,
            groupIds: Array.isArray(purchase.group_ids) ? purchase.group_ids : groupIds,
            amountPaid: paidFormatted,
            txnId,
          });
          reloadPlanAndCoverage?.();
          auth?.refreshMe?.().catch?.(() => {});
          refreshPlans?.();

          pendingSuccess.current = [
            "OwnerPaymentSuccess",
            {
              kind: "dealer",
              simulated: true,
              returnTo: plan.returnTo,
              planName: activated?.plan_name || plan.name,
              planValidity: `${resolvedDays} Days`,
              listingLimit: `Dealer Coverage · ${pinCount} PIN group${pinCount === 1 ? "" : "s"}`,
              amountPaid: paidFormatted,
              txnId,
            },
          ];
          setSheetStatus("success");
          return;
        }

        if (isDealerTestPurchaseEnabled()) {
          // Development / test purchase flow: activates via backend
          // POST /broker/plans/{code}/subscribe (server refuses with 403 in production).
          // Razorpay is NOT opened and no real payment is requested.
          const activated = await subscribeDealerPinTestPlan({
            groupIds,
            durationDays,
            code: plan.code,
          });

          const verifiedPaise =
            typeof activated?.total_price_paise === "number"
              ? activated.total_price_paise
              : typeof activated?.amount_paise === "number"
                ? activated.amount_paise
                : typeof activated?.price_paise === "number"
                  ? activated.price_paise
                  : Math.round(Number(orderAmount || 0) * 100);
          const verifiedRupees = Math.round(verifiedPaise / 100);
          const verifiedFormatted = `₹${verifiedRupees.toLocaleString("en-IN")}`;
          const txnId = activated?.transaction_id || `SIM-${Date.now().toString().slice(-8)}`;
          const resolvedDays = Number(activated?.duration_days || durationDays);

          if (activated?.has_plan) applyServerPlan?.(activated);
          const [serverPlan, serverAgent] = await Promise.all([
            fetchDealerPlan().catch(() => null),
            fetchAgentPlan().catch(() => null),
          ]);
          if (serverAgent) applyServerPlan?.(serverAgent);
          activateDealerSubscription({
            ...plan,
            ...(serverPlan || {}),
            durationDays: resolvedDays,
            validity: `${resolvedDays} Days`,
            groupIds,
            localities: Array.isArray(activated?.localities) ? activated.localities : plan.localities,
            amountPaid: verifiedFormatted,
            txnId,
          });
          await ensureRole(auth, "BROKER").catch(() => {});
          reloadPlanAndCoverage?.();
          auth?.refreshMe?.().catch?.(() => {});
          refreshPlans?.();

          const pinCount =
            typeof activated?.pin_count === "number" ? activated.pin_count : groupIds.length;

          pendingSuccess.current = [
            "OwnerPaymentSuccess",
            {
              kind: "dealer",
              simulated: true,
              returnTo: plan.returnTo,
              planName: activated?.plan_name || plan.name,
              planValidity: `${resolvedDays} Days`,
              listingLimit: `Dealer Coverage · ${pinCount} PIN group${pinCount === 1 ? "" : "s"}`,
              amountPaid: verifiedFormatted,
              txnId,
            },
          ];
          setSheetStatus("success");
          return;
        }

        // Production online payment path (Razorpay): never activates without server verify.
        const order = await createDealerPinCheckout({
          groupIds,
          durationDays,
          code: plan.code,
        });

        setSheetStatus(null);

        const rzpResult = await openRazorpayCheckout(order, {
          name: "Restamp",
          description: `${order?.plan?.name || plan.name} · ${groupIds.length} PIN group${groupIds.length === 1 ? "" : "s"}`,
          prefill: {
            name: auth?.user?.name || undefined,
            email: auth?.user?.email || undefined,
            contact: auth?.user?.phone || undefined,
          },
        });

        setSheetStatus("processing");
        const verified = await verifyRazorpayPayment(rzpResult);

        if (verified?.manual_review) {
          setSheetStatus(null);
          Alert.alert(
            "Payment under review",
            verified?.review_reason === "POSTER_TYPE_CONFLICT"
              ? posterTypeConflictMessage(null)
              : verified?.review_reason === "AREA_UNAVAILABLE" || verified?.review_reason === "PIN_UNAVAILABLE"
                ? "Your payment succeeded, but a selected PIN group stopped being available before it completed. No PIN group was activated; support will resolve it."
                : "Your payment succeeded, but plan activation needs admin review. No duplicate charge will be made."
          );
          return;
        }
        if (verified?.status !== "SUCCESS") {
          setSheetStatus(null);
          Alert.alert("Verification pending", "Payment could not be confirmed yet. Please check your subscription status.");
          return;
        }

        const verifiedPaise =
          typeof verified?.amount_paise === "number" ? verified.amount_paise : order.amount_paise;
        const verifiedRupees = Math.round(verifiedPaise / 100);
        const verifiedFormatted = `₹${verifiedRupees.toLocaleString("en-IN")}`;
        const txnId = verified?.transaction_id || rzpResult?.razorpay_payment_id || order.razorpay_order_id;

        const [serverPlan, serverAgent] = await Promise.all([
          fetchDealerPlan().catch(() => null),
          fetchAgentPlan().catch(() => null),
        ]);
        if (serverAgent) applyServerPlan?.(serverAgent);
        activateDealerSubscription({
          ...plan,
          ...(serverPlan || {}),
          amountPaid: verifiedFormatted,
          txnId,
        });
        await ensureRole(auth, "BROKER").catch(() => {});
        reloadPlanAndCoverage?.();
        auth?.refreshMe?.().catch?.(() => {});
        refreshPlans?.();

        const pinCount =
          typeof verified?.pin_count === "number"
            ? verified.pin_count
            : typeof order?.plan?.pin_count === "number"
              ? order.plan.pin_count
              : groupIds.length;

        pendingSuccess.current = [
          "OwnerPaymentSuccess",
          {
            kind: "dealer",
            simulated: false,
            returnTo: plan.returnTo,
            planName: order?.plan?.name || plan.name,
            planValidity: `${durationDays} Days`,
            listingLimit: `Dealer Coverage · ${pinCount} PIN group${pinCount === 1 ? "" : "s"}`,
            amountPaid: verifiedFormatted,
            txnId,
          },
        ];
        setSheetStatus("success");
      } catch (e) {
        setSheetStatus(null);
        if (e?.code === "PAYMENT_CANCELLED") {
          Alert.alert("Payment cancelled", "Your payment was cancelled. No amount was charged.");
        } else if (isPosterTypeConflict(e)) {
          Alert.alert("Plan not available on this account", posterTypeConflictMessage(e));
        } else if (e?.status === 401 || e?.kind === "login") {
          promptRelogin();
        } else {
          const msg =
            (typeof e?.detail === "string" && e.detail) ||
            e?.data?.message ||
            e?.message;
          const title = e?.status === 409 ? "Location Already Active" : "Payment could not be completed";
          Alert.alert(title, msg || "Please try again.");
        }
      } finally {
        payInFlightRef.current = false;
        setIsProcessing(false);
      }
      return;
    }

    // Buyer & Owner plans: non-gateway/manual backend activation mechanism (no Razorpay).
    if (isBuyerPlan) {
      payInFlightRef.current = true;
      setIsProcessing(true);
      setSheetStatus("processing");
      setTimeout(() => {
        if (!shouldSucceed) {
          payInFlightRef.current = false;
          setIsProcessing(false);
          setSheetStatus(null);
          Alert.alert("Activation Failed", "The plan could not be activated. No credits were added.");
          return;
        }
        const planCode = plan.code || plan.id;
        subscribeBuyerPlan(planCode, idempotencyKeyRef.current)
          .then(({ activated, credits }) => {
            auth?.refreshMe?.().catch?.(() => {});
            const txnId = activated?.id ? `ACT-${activated.id}` : `ACT-${Date.now().toString().slice(-8)}`;
            const isUnlimitedBuyer = plan.credits == null && plan.leadLimit == null;
            const granted =
              typeof activated?.credits_added === "number"
                ? activated.credits_added
                : Number(plan.credits ?? plan.leadLimit ?? 0);
            const freeCredits =
              credits?.free_unlocks_remaining ?? activated?.free_unlocks_remaining ?? 0;
            const purchasedCredits =
              credits?.credit_balance ?? activated?.credit_balance ?? 0;
            const totalCredits =
              credits?.total_credits_remaining ??
              activated?.total_credits_remaining ??
              freeCredits + purchasedCredits;
            pendingSuccess.current = [
              "OwnerPaymentSuccess",
              {
                kind: "buyer",
                simulated: true,
                planName: activated?.plan?.name || plan.name,
                planValidity: plan.validity || "No expiry",
                isUnlimitedBuyer,
                creditsGranted: granted,
                freeCredits,
                purchasedCredits,
                totalCredits,
                amountPaid: formattedAmount,
                txnId,
              },
            ];
            setSheetStatus("success");
          })
          .catch((e) => {
            setSheetStatus(null);
            if (e?.status === 401 || e?.kind === "login") {
              promptRelogin();
            } else {
              const msg =
                (typeof e?.detail === "string" && e.detail) ||
                e?.data?.detail ||
                e?.data?.message ||
                e?.message;
              Alert.alert("Couldn't activate Buyer plan", msg || "No credits were added. Please try again.");
            }
          })
          .finally(() => {
            payInFlightRef.current = false;
            setIsProcessing(false);
          });
      }, 600);
      return;
    }

    // Owner plans: existing non-gateway activation flow with active-credits restriction.
    payInFlightRef.current = true;
    setIsProcessing(true);
    setSheetStatus("processing");
    setTimeout(() => {
      setIsProcessing(false);
      if (!shouldSucceed) {
        payInFlightRef.current = false;
        setSheetStatus(null);
        Alert.alert("Payment Failed", "The payment could not be completed. Please try again.");
        return;
      }
      const txnId = `SIM-${Date.now().toString().slice(-8)}`;
      subscribeOwnerPlan(plan.id, idempotencyKeyRef.current)
        .then(() => {
          activateSubscription({ ...plan, amountPaid: formattedAmount, txnId });
          auth?.refreshMe?.().catch?.(() => {});
          refreshPlans?.();
          pendingSuccess.current = ["OwnerPaymentSuccess", {
            kind: "owner",
            returnTo: plan.returnTo,
            planName: plan.name,
            planValidity: plan.validity || "30 Days",
            listingLimit: `Up to ${plan.listingLimit || 1} Active Listing${(plan.listingLimit || 1) > 1 ? "s" : ""}`,
            amountPaid: formattedAmount,
            txnId,
          }];
          setSheetStatus("success");
        })
        .catch((e) => {
          setSheetStatus(null);
          if (isPosterTypeConflict(e)) {
            Alert.alert("Plan not available on this account", posterTypeConflictMessage(e));
          } else if (e?.status === 409 && (e?.data?.code === "OWNER_PLAN_ACTIVE_WITH_CREDITS" || e?.data?.message)) {
            setActivePlanModalMessage(
              formatActiveOwnerPlanMessage(e?.data?.remaining_credits ?? remainingOwnerCredits, e?.data?.message)
            );
          } else if (e?.status === 401 || e?.kind === "login") {
            promptRelogin();
          } else {
            const msg = typeof e?.detail === "string" ? e.detail : e?.data?.message;
            Alert.alert("Couldn't activate plan", msg || "The plan could not be activated. Please try again.");
          }
        })
        .finally(() => {
          payInFlightRef.current = false;
        });
    }, 1200);
  };

  const handleAddNewMethod = () => {
    if (newUpiId.trim()) {
      const newMethod = {
        id: `upi_${Date.now()}`,
        type: "upi",
        title: "Custom UPI",
        subtitle: newUpiId.trim(),
      };
      setPaymentMethods([...paymentMethods, newMethod]);
      setSelectedMethodId(newMethod.id);
      setUpiId(newUpiId.trim());
      setNewUpiId("");
      setShowAddMethodModal(false);
    }
  };

  const renderMethodIcon = (type) => {
    if (type === "card") {
      return (
        <View style={styles.cardIconBox}>
          <CreditCard size={22} color={COLORS.primary} strokeWidth={1.9} />
        </View>
      );
    }
    if (type === "upi") {
      return (
        <View style={styles.upiIconBox}>
          <Smartphone size={20} color={COLORS.primary} strokeWidth={2} />
        </View>
      );
    }
    return (
      <View style={styles.bankIconBox}>
        <Building size={20} color={COLORS.primary} strokeWidth={2} />
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      <PaymentHeader
        title="Payment Method"
        onBack={() => navigation.goBack()}
        onRightPress={isDealerPlan ? undefined : () => handlePay(false)}
      />

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* PAYMENT METHODS CONTAINER */}
        <View style={styles.methodsCard}>
          {paymentMethods.map((method, index) => {
            const isSelected = selectedMethodId === method.id;
            const isLast = index === paymentMethods.length - 1;

            return (
              <View key={method.id} style={[styles.methodCardItem, isSelected && styles.methodCardItemActive]}>
                <TouchableOpacity
                  style={styles.methodRow}
                  onPress={() => setSelectedMethodId(method.id)}
                  activeOpacity={0.8}
                >
                  {/* Left Method Icon Box */}
                  <View style={styles.methodIconWrapper}>
                    {renderMethodIcon(method.type)}
                  </View>

                  {/* Method Title & Subtitle */}
                  <View style={styles.methodInfo}>
                    <Text style={styles.methodTitle}>{method.title}</Text>
                    <Text style={styles.methodSubtitle}>
                      {method.id === "upi_1" ? upiId : method.subtitle}
                    </Text>
                  </View>

                  {/* Right Radio / Check Circle */}
                  <View
                    style={[
                      styles.radioCircle,
                      isSelected ? styles.radioCircleSelected : styles.radioCircleUnselected,
                    ]}
                  >
                    {isSelected && <Check size={13} color="#FFFFFF" strokeWidth={3} />}
                  </View>
                </TouchableOpacity>

                {/* INLINE DETAILS: Expandable fields based on selection */}
                {isSelected && method.id === "card_1" && (
                  <View style={styles.inlineFieldsBox}>
                    <Text style={styles.inlineLabel}>Card Number</Text>
                    <TextInput
                      style={styles.inlineInput}
                      value={cardNumber}
                      onChangeText={setCardNumber}
                      placeholder="4242 4242 4242 8463"
                      placeholderTextColor="#94A3B8"
                      keyboardType="numeric"
                      underlineColorAndroid="transparent"
                    />

                    <View style={styles.inlineRow}>
                      <View style={{ flex: 1, marginRight: 10 }}>
                        <Text style={styles.inlineLabel}>Expiry Date</Text>
                        <TextInput
                          style={styles.inlineInput}
                          value={cardExpiry}
                          onChangeText={setCardExpiry}
                          placeholder="MM/YY"
                          placeholderTextColor="#94A3B8"
                          underlineColorAndroid="transparent"
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.inlineLabel}>CVV</Text>
                        <TextInput
                          style={styles.inlineInput}
                          value={cardCvv}
                          onChangeText={setCardCvv}
                          secureTextEntry
                          placeholder="123"
                          placeholderTextColor="#94A3B8"
                          keyboardType="numeric"
                          underlineColorAndroid="transparent"
                        />
                      </View>
                    </View>
                  </View>
                )}

                {isSelected && method.id === "upi_1" && (
                  <View style={styles.inlineFieldsBox}>
                    <Text style={styles.inlineLabel}>Enter UPI ID / VPA</Text>
                    <TextInput
                      style={styles.inlineInput}
                      value={upiId}
                      onChangeText={setUpiId}
                      placeholder="yourname@okhdfcbank"
                      placeholderTextColor="#94A3B8"
                      autoCapitalize="none"
                      underlineColorAndroid="transparent"
                    />
                  </View>
                )}

                {isSelected && method.id === "netbanking_1" && (
                  <View style={styles.inlineFieldsBox}>
                    <Text style={styles.inlineLabel}>Choose Your Bank</Text>
                    <View style={styles.bankChipsWrap}>
                      {["HDFC Bank", "SBI", "ICICI Bank", "Axis Bank", "Kotak", "Other Banks"].map((bank) => (
                        <TouchableOpacity
                          key={bank}
                          style={[
                            styles.bankChip,
                            selectedBank === bank && styles.bankChipActive,
                          ]}
                          onPress={() => setSelectedBank(bank)}
                          activeOpacity={0.75}
                        >
                          <Text
                            style={[
                              styles.bankChipText,
                              selectedBank === bank && styles.bankChipTextActive,
                            ]}
                          >
                            {bank}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}
              </View>
            );
          })}

          {/* + Add Payment Method Button */}
          <TouchableOpacity
            style={styles.addMethodBtn}
            onPress={() => setShowAddMethodModal(true)}
            activeOpacity={0.8}
          >
            <Plus size={16} color={COLORS.primary} strokeWidth={2.4} style={{ marginRight: 6 }} />
            <Text style={styles.addMethodBtnText}>Add Payment Method</Text>
          </TouchableOpacity>
        </View>

        {/* ORDER SUMMARY */}
        <View style={styles.summaryCard}>
          <Text style={styles.summaryTitle}>Order Summary</Text>

          <View style={styles.summaryRow}>
            <Text style={styles.summaryKey}>Order Amount</Text>
            <Text style={styles.summaryVal}>{inr(orderAmount)}</Text>
          </View>

          {isDealerPlan ? (
            <>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryKey}>Selected PINs</Text>
                <Text style={styles.summaryVal}>
                  {plan.groupIds?.length || 0} PIN group(s) · {plan.validity || "30 Days"}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryKey}>Rate</Text>
                <Text style={styles.summaryVal}>
                  ₹{Number(plan.ratePerPincode || 0).toLocaleString("en-IN")} / PIN
                </Text>
              </View>
            </>
          ) : isBuyerPlan ? (
            <>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryKey}>Credits Received</Text>
                <Text style={styles.summaryVal}>
                  {plan.credits == null ? "Unlimited Contacts" : `${plan.credits} Contact Credits`}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryKey}>Validity</Text>
                <Text style={styles.summaryVal}>{plan.validity || "No expiry"}</Text>
              </View>
            </>
          ) : (
            <>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryKey}>Promo-code</Text>
                <Text style={[styles.summaryVal, { color: "#16A34A" }]}>
                  {promoDiscount > 0 ? `-${inr(promoDiscount)}` : inr(0)}
                </Text>
              </View>

              <View style={styles.summaryRow}>
                <Text style={styles.summaryKey}>Listing Limit</Text>
                <Text style={styles.summaryVal}>
                  Up to {plan.listingLimit == null ? "Unlimited" : plan.listingLimit} Properties
                </Text>
              </View>
            </>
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
              {!isDealerPlan && totalAmount === 2999 ? "2,699.00" : formattedAmount.replace("₹", "")}
            </Text>
          </View>
        </View>

        {/* Simulation Notice for Verification (owner plans only; dealer plans use Razorpay) */}
        {!isDealerPlan && (
        <TouchableOpacity
          style={styles.simulateFailLink}
          onPress={() => handlePay(false)}
          activeOpacity={0.7}
        >
          <Text style={styles.simulateFailText}>Simulate Payment Failure</Text>
        </TouchableOpacity>
        )}

        <View style={{ height: 24 }} />
      </ScrollView>

      <PaymentFooter
        primaryLabel="Pay Now"
        onPrimary={() => handlePay(true)}
        secondaryLabel="Pay via CCAvenue"
        onSecondary={() => handleCCAvenuePay()}
        loading={isProcessing}
      />

      <StatusSheet
        visible={sheetStatus !== null}
        status={sheetStatus || "processing"}
        subtitle={sheetStatus === "success" ? "Your plan is now active" : "Your payment is processing"}
        buttonText="Continue"
        onButtonPress={() => {
          const args = pendingSuccess.current;
          setSheetStatus(null);
          pendingSuccess.current = null;
          if (args) navigation.navigate(...args);
        }}
      />

      <ConfirmationModal
        visible={Boolean(activePlanModalMessage)}
        title="Active Plan"
        message={activePlanModalMessage || ""}
        icon={Crown}
        confirmText="Got it"
        cancelText={null}
        onConfirm={() => setActivePlanModalMessage(null)}
        onCancel={() => setActivePlanModalMessage(null)}
      />

      {/* Add Payment Method Modal */}
      <Modal
        visible={showAddMethodModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAddMethodModal(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setShowAddMethodModal(false)}
        >
          <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Add UPI ID</Text>
              <TouchableOpacity onPress={() => setShowAddMethodModal(false)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.inlineLabel}>Enter UPI ID / VPA</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="e.g. mobile@okhdfcbank"
              placeholderTextColor="#94A3B8"
              value={newUpiId}
              onChangeText={setNewUpiId}
              autoCapitalize="none"
              underlineColorAndroid="transparent"
            />

            <TouchableOpacity
              style={styles.modalAddBtn}
              onPress={handleAddNewMethod}
              activeOpacity={0.8}
            >
              <Text style={styles.modalAddBtnText}>Save Payment Method</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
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
  methodCardItem: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 20,
  },
  methodCardItemActive: {
    borderColor: COLORS.primary,
    backgroundColor: "#F8FBFF",
  },
  methodsCard: {
    gap: 12,
    marginBottom: 20,
  },
  methodItemContainerBorder: {
  },
  methodRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
  },
  methodIconWrapper: {
    width: 44,
    height: 44,
    borderRadius: 100,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  cardIconBox: {
    justifyContent: "center",
    alignItems: "center",
  },
  upiIconBox: {
    justifyContent: "center",
    alignItems: "center",
  },
  bankIconBox: {
    justifyContent: "center",
    alignItems: "center",
  },
  methodInfo: {
    flex: 1,
  },
  methodTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
  },
  methodSubtitle: {
    fontSize: 12.5,
    color: "#64748B",
    marginTop: 2,
  },
  radioCircle: {
    width: 22,
    height: 22,
    borderRadius: 100,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 8,
  },
  radioCircleSelected: {
    backgroundColor: COLORS.primary,
  },
  radioCircleUnselected: {
    borderWidth: 1.5,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
  },
  inlineFieldsBox: {
    marginHorizontal: 14,
    marginBottom: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: "#DBEAFE",
  },
  inlineLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: "#64748B",
    marginBottom: 6,
  },
  inlineInput: {
    height: 48,
    borderRadius: 100,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 18,
    fontSize: 15,
    color: "#0F172A",
    marginBottom: 12,
  },
  inlineRow: {
    flexDirection: "row",
  },
  bankChipsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  bankChip: {
    paddingHorizontal: 14,
    height: 36,
    justifyContent: "center",
    borderRadius: 100,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
  },
  bankChipActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  bankChipText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#475569",
  },
  bankChipTextActive: {
    color: "#FFFFFF",
  },
  addMethodBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: 52,
    borderRadius: 100,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "#BFDBFE",
    backgroundColor: "#FFFFFF",
  },
  addMethodBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: COLORS.primary,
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
  simulateFailLink: {
    alignSelf: "center",
    paddingVertical: 6,
  },
  simulateFailText: {
    fontSize: 12,
    fontWeight: "400",
    color: "#94A3B8",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  modalSheet: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 20,
  },
  sheetHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: "500",
    color: "#111111",
  },
  modalInput: {
    height: 46,
    borderRadius: 12,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 12,
    fontSize: 14,
    color: "#111111",
    marginBottom: 16,
    outlineStyle: "none",
    outlineWidth: 0,
  },
  modalAddBtn: {
    height: 48,
    borderRadius: 10,
    backgroundColor: "#2563EB",
    justifyContent: "center",
    alignItems: "center",
  },
  modalAddBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "500",
  },
});
