import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  TextInput,
  Alert,
  Platform,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  X,
  Building,
  Home,
  Briefcase,
  Calculator,
  ChevronRight,
  Search,
  Layers,
  Sparkles,
  Crown,
  ChevronDown,
  ArrowUpRight,
  MapPin,
  Building2,
  HugeChevronLeft,
  User,
} from "../../../shared/components/HugeIcon.js";
import DealerPincodePlanPicker, { DealerStickyPaymentBar, FLOAT_MARGIN } from "../../dealer/components/DealerPincodePlanPicker.js";
import { useReva } from "../../reva/context/RevaContext.js";
import COLORS from "../../../shared/constants/colors.js";
import PlanCard from "../../../shared/components/PlanCard.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import { enterDealerFlow, enterOwnerFlow } from "../../../shared/api/users.js";
import { activateFreePlan, isPosterTypeConflict, posterTypeConflictMessage } from "../../../shared/api/subscriptions.js";
import { useRequireAuth } from "../../auth/useRequireAuth.js";
import { useOwner } from "../../owner/context/OwnerContext.js";
import { useAgent } from "../../dealerArea/context/DealerAreaContext.js";
import { planAllowance } from "../../dealerArea/utils/dealerAreaCore.js";
import { AGENT_MODULE_ENABLED, AGENT_ROLE_VISIBLE, DEALER_ENABLED } from "../../../shared/constants/features.js";
import { usePublishedOwnerPlans } from "../../owner/hooks/usePublishedOwnerPlans.js";
import { formatActiveOwnerPlanMessage } from "../../../shared/api/ownerPlans.js";
import ConfirmationModal from "../../owner/components/ConfirmationModal.js";
import BuyerPlansScreen from "./BuyerPlansScreen.js";

// One Plans menu for every role: Buyer, Owner and Dealer plans are all
// bought here (owners and dealers can buy a buyer plan too).
const VERTICAL_TABS = [
  { id: "buyer", label: "Buyer Plan", icon: User },
  { id: "owner", label: "Owner Plan", icon: Crown },
  ...(DEALER_ENABLED ? [{ id: "dealer", label: "Dealer Plan", icon: Building2 }] : []),
  ...(DEALER_ENABLED && AGENT_MODULE_ENABLED && AGENT_ROLE_VISIBLE ? [{ id: "agent", label: "Dealer Plan", icon: Briefcase }] : []),
];

/* 3 Agent Plans — 5 / 10 / 15 localities across India. Names, prices and limits
   match the tiers on AgentLocationSelectScreen so the flow stays consistent. */
const AGENT_PLANS = [
  {
    id: "agent-starter",
    name: "Dealer Starter Plan",
    titlePrefix: "Starter ",
    titlePrefixColor: "#2563EB",
    titleColor: "#0F172A",
    price: "₹2,999",
    priceSub1: "5 localities • 30 days",
    priceSub2: "billed monthly",
    isPopular: false,
    buttonText: "Choose Plan",
    locationLimit: 5,
    features: [
      "Choose 5 service localities",
      "Buyer enquiries from your areas",
      "Dealer dashboard, leads & visits",
    ],
  },
  {
    id: "agent-pro",
    name: "Dealer Pro Plan",
    titlePrefix: "Pro ",
    titlePrefixColor: "#2563EB",
    titleColor: "#0F172A",
    price: "₹6,999",
    priceSub1: "10 localities • 30 days",
    priceSub2: "billed monthly",
    isPopular: true,
    buttonText: "Choose Plan",
    locationLimit: 10,
    features: [
      "Choose 10 service localities",
      "Buyer enquiries from your areas",
      "Dealer dashboard, leads & visits",
    ],
  },
  {
    id: "agent-elite",
    name: "Dealer Elite Plan",
    titlePrefix: "Elite ",
    titlePrefixColor: "#2563EB",
    titleColor: "#0F172A",
    price: "₹14,999",
    priceSub1: "15 localities • 30 days",
    priceSub2: "billed monthly",
    isPopular: false,
    buttonText: "Choose Plan",
    locationLimit: 15,
    features: [
      "Choose 15 service localities",
      "Buyer enquiries from your areas",
      "Dealer dashboard, leads & visits",
    ],
  },
];

const RESIDENTIAL_TYPES = [
  {
    name: "Apartment / Flat",
    count: "12,450+ Active",
    avgRate: "₹7,200/sqft",
    icon: Building,
  },
  {
    name: "Independent House",
    count: "4,820+ Active",
    avgRate: "₹9,800/sqft",
    icon: Home,
  },
  {
    name: "Residential Plot",
    count: "3,150+ Active",
    avgRate: "₹4,500/sqft",
    icon: Layers,
  },
  {
    name: "Luxury Penthouse",
    count: "620+ Active",
    avgRate: "₹14,500/sqft",
    icon: Sparkles,
  },
];

const COMMERCIAL_TYPES = [
  {
    name: "Tech Park & Office",
    count: "2,400+ Units",
    avgRate: "₹85/sqft rent",
    icon: Briefcase,
  },
  {
    name: "Retail Showroom",
    count: "1,850+ Units",
    avgRate: "₹140/sqft rent",
    icon: Building,
  },
  {
    name: "Commercial Building",
    count: "540+ Units",
    avgRate: "₹18,500/sqft buy",
    icon: Layers,
  },
  {
    name: "Warehouse / Logistics",
    count: "780+ Units",
    avgRate: "₹28/sqft rent",
    icon: Building,
  },
];

// Owner plans are loaded live from GET /subscriptions/plans?role=OWNER via usePublishedOwnerPlans().

// "for 90 days validity" -> "90 Days"; "until deal closed" -> "Until Deal Closed".
const planValidityLabel = (caption) => {
  const text = String(caption || "");
  const days = text.match(/(\d+)\s*days?/i);
  if (days) return `${days[1]} Days`;
  if (/until/i.test(text)) return text.trim().replace(/\b\w/g, (c) => c.toUpperCase());
  return "3 Months (90 Days)";
};

export default function MenuScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const auth = useAuth();
  // Guests log in first; the plan checkout resumes after login.
  const requireAuth = useRequireAuth(navigation);
  const {
    setSelectedPlanForCheckout,
    subscription,
    hasOwnerPlan,
    canPurchaseOwnerPlan,
    remainingOwnerCredits,
    hasDealerPlan,
    dealerSubscription,
    refreshPlans,
  } = useOwner();
  const [ownerSwitching, setOwnerSwitching] = useState(false);
  const [activatingFreeOwner, setActivatingFreeOwner] = useState(false);
  const activatingFreeOwnerRef = useRef(false);
  const [activePlanModalVisible, setActivePlanModalVisible] = useState(false);
  const { setFabBottomFloor } = useReva();
  const [dealerStickyState, setDealerStickyState] = useState(null);
  const [dealerBarHeight, setDealerBarHeight] = useState(0);

  // P0 fix: backend requires the OWNER role for /owner/* endpoints.
  // Switch the backend role first (real POST /users/me/role, token
  // preserved), and only then navigate. Never logs out, never touches OTP.
  const handleOpenOwnerDashboard = async () => {
    if (ownerSwitching) return;
    setOwnerSwitching(true);
    try {
      await enterOwnerFlow(navigation, auth, "Dashboard");
    } finally {
      setOwnerSwitching(false);
    }
  };

  // Free Owner plan: activate server-side first, refresh state, then switch role & open dashboard.
  const handleActivateOwnerFree = (plan) => {
    if (activatingFreeOwnerRef.current) return;
    const planCode = plan?.code || plan?.id || null;
    if (!planCode) {
      Alert.alert(
        "Free Plan Unavailable",
        "Could not identify the selected Free Plan. Please refresh and try again."
      );
      return;
    }
    requireAuth(async () => {
      if (activatingFreeOwnerRef.current) return;
      activatingFreeOwnerRef.current = true;
      setActivatingFreeOwner(true);
      try {
        await activateFreePlan("OWNER", planCode);
        refreshPlans?.();
        await auth?.refreshMe?.().catch?.(() => {});
        await enterOwnerFlow(navigation, auth, "Dashboard");
      } catch (err) {
        const msg =
          err?.data?.detail?.message ||
          err?.data?.message ||
          err?.message ||
          "Could not activate the Free Plan right now.";
        Alert.alert("Free Plan Unavailable", msg);
      } finally {
        activatingFreeOwnerRef.current = false;
        setActivatingFreeOwner(false);
      }
    });
  };

  const { hasActivePlan, agentPlan, selectedLocalities: agentLocalities, isPlanExpired } = useAgent();
  const agentAllowance = planAllowance(agentPlan, agentLocalities, { hasActivePlan, isPlanExpired });

  // lockedTab: opened as the standalone Plans page from the Owner / Dealer side.
  // Shows only that role's plans instead of the full rail.
  const lockedTab = route?.params?.lockedTab;
  const requestedTab = lockedTab || route?.params?.initialTab;
  const railTabs = lockedTab
    ? VERTICAL_TABS.filter((tab) => tab.id === lockedTab)
    : VERTICAL_TABS.filter((tab) => tab.label !== "Dealer Plan" || tab.id === requestedTab);
  const [activeVerticalTab, setActiveVerticalTab] = useState(
    VERTICAL_TABS.some((t) => t.id === requestedTab) ? requestedTab : "owner"
  );
  // Follow later links (e.g. "Manage plan" from the Dealer page) when the
  // Menu tab is already mounted.
  useEffect(() => {
    if (VERTICAL_TABS.some((t) => t.id === requestedTab)) setActiveVerticalTab(requestedTab);
  }, [requestedTab]);

  // Category: 'residential' | 'commercial'
  const [propertyCategory, setPropertyCategory] = useState("residential");

  // Locality + deal type for the "Search in <locality>" shortcut. No price,
  // rate, yield or valuation is computed: there is no verified price data.
  const [estLocality, setEstLocality] = useState("OMR");
  const [priceDealType, setPriceDealType] = useState("Buy"); // "Buy" | "Rent" | "Lease"

  const cyclePriceDealType = () => {
    if (priceDealType === "Buy") setPriceDealType("Rent");
    else if (priceDealType === "Rent") setPriceDealType("Lease");
    else setPriceDealType("Buy");
  };

  const handleNavigateToSearch = (params = {}) => {
    navigation.navigate("MainTabs", {
      screen: "Search",
      params: {
        locality: estLocality,
        dealType: priceDealType,
        category:
          propertyCategory === "commercial" ? "Commercial" : "Residential",
        ...params,
      },
    });
  };

  const openDealerPage = () =>
    requireAuth(() => enterDealerFlow(navigation, auth, "Dashboard"));

  const handleSelectPlan = (plan, planRole) => {
    if (planRole === "Dealer") {
      const planPayload = {
        id: plan.id,
        code: plan.code,
        kind: "dealer",
        name: plan.name,
        durationDays: plan.durationDays,
        unitPricePaise: plan.unitPricePaise,
        totalPricePaise: plan.totalPricePaise,
        price: plan.price,
        priceNumeric: plan.priceNumeric,
        ratePerPincode: plan.ratePerPincode,
        groupIds: plan.groupIds,
        selectedGroups: plan.selectedGroups,
        localities: plan.localities,
        pincodes: plan.pincodes,
        validity: plan.validity,
        listingLimit: 0,
        features: plan.features,
      };
      const rootNav = navigation?.getParent?.() || navigation;
      rootNav.navigate("OwnerPlanConfirm", { plan: planPayload });
      return;
    }
    if (planRole === "Owner") {
      if (hasOwnerPlan && !canPurchaseOwnerPlan) {
        setActivePlanModalVisible(true);
        return;
      }
      const priceNumeric =
        plan.priceNumeric !== undefined
          ? plan.priceNumeric
          : parseInt(String(plan.price).replace(/[^0-9]/g, ""), 10) || 0;

          // Free plan: activate server-side first, refresh state, then switch role & open dashboard.
      if (Boolean(plan.isFree) || priceNumeric === 0) {
        handleActivateOwnerFree(plan);
        return;
      }

      const planPayload = {
        id: plan.id,
        code: plan.code || plan.id,
        name: plan.name,
        price: plan.price,
        originalPrice: plan.originalPrice,
        priceNumeric,
        validity: plan.validity || planValidityLabel(plan.priceSub1),
        listingLimit: plan.listingLimit ?? 1,
        features: plan.features,
      };

      try {
        setSelectedPlanForCheckout?.({
          ...planPayload,
          category: propertyCategory,
        });
      } catch (err) {
        // Safe fallback if context is unavailable
      }

      // Smooth direct navigation to OwnerPlanConfirm
      const rootNav = navigation?.getParent?.() || navigation;
      try {
        rootNav.navigate("OwnerPlanConfirm", { plan: planPayload });
      } catch (err) {
        navigation.navigate("OwnerPlanConfirm", { plan: planPayload });
      }
      return;
    }

    // Agent flow: choose Chennai localities -> confirm -> payment -> dashboard.
    if (planRole === "Agent") {
      if (!DEALER_ENABLED || !AGENT_MODULE_ENABLED) return;
      navigation.navigate("AgentLocationSelect", {
        plan: {
          id: plan.id,
          name: plan.name,
          locationLimit: plan.locationLimit,
          price: plan.price,
          priceNumeric: parseInt(plan.price.replace(/[^0-9]/g, ""), 10),
          validity: "1 Month (30 Days)",
        },
      });
      return;
    }

    Alert.alert(
      `${plan.name} Selected`,
      `Proceed with ${plan.name} (${plan.price}) for your ${propertyCategory} property as an ${planRole}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Proceed",
          onPress: () => {
            Alert.alert(
              "Success",
              "Our dedicated listing manager will contact you within 15 minutes.",
            );
          },
        },
      ],
    );
  };


  // Determine current active plans array
  const isAgentTab = activeVerticalTab === "agent";
  const isDealerTab = activeVerticalTab === "dealer";

  useEffect(() => {
    const visible = isDealerTab && Boolean(dealerStickyState?.visible);
    if (!visible) {
      setFabBottomFloor(0);
      return;
    }
    // The card floats FLOAT_MARGIN above the pane's bottom edge; lift Reva past it.
    setFabBottomFloor(Math.max(dealerBarHeight || 72, 72) + FLOAT_MARGIN + 14);
  }, [isDealerTab, dealerStickyState?.visible, dealerBarHeight, setFabBottomFloor]);

  useEffect(() => {
    return () => setFabBottomFloor(0);
  }, [setFabBottomFloor]);
  const {
    plans: publishedOwnerPlans,
    loading: ownerPlansLoading,
    error: ownerPlansError,
    reload: reloadOwnerPlans,
  } = usePublishedOwnerPlans();
  const currentPlans = isAgentTab
    ? AGENT_PLANS
    : isDealerTab
    ? []
    : publishedOwnerPlans;

  const safeTopPadding = Math.max(insets.top, Platform.OS === "ios" ? 48 : 14);

  const firstTimeRoleEntry = route?.params?.firstTimeRoleEntry || null;
  const entitledRoles = Array.isArray(auth?.user?.available_roles)
    ? auth.user.available_roles
    : [];
  const hasAnyEntitledRole = entitledRoles.length > 0;
  const hideLockedBack = Boolean(firstTimeRoleEntry && !hasAnyEntitledRole);

  const handleLockedBack = () => {
    if (!hasAnyEntitledRole) return;
    if (navigation?.canGoBack?.()) {
      navigation.goBack();
    }
  };

  return (
    <View style={styles.screenRoot}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Brand header lives on Home only; keep the safe-area inset. */}
      <View style={{ paddingTop: safeTopPadding }} />

      {lockedTab && (
        <View style={styles.lockedHeader}>
          {!hideLockedBack && (
            <TouchableOpacity onPress={handleLockedBack} style={styles.lockedBackBtn} activeOpacity={0.7}>
              <HugeChevronLeft size={22} color="#0F172A" />
            </TouchableOpacity>
          )}
          <Text style={styles.lockedTitle}>
            Plans
          </Text>
        </View>
      )}

      {/* ================= MAIN TWO-COLUMN VERTICAL TAB LAYOUT ================= */}
      <View style={styles.mainLayoutContainer}>
        {/* ================= LEFT COLUMN: VERTICAL TAB RAIL ================= */}
        {(
        <View style={styles.verticalTabRail}>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.railContent}
          >
            {railTabs.map((tab) => {
              const isActive = activeVerticalTab === tab.id;
              const Icon = tab.icon;

              return (
                <TouchableOpacity
                  key={tab.id}
                  style={[styles.railItem, isActive && styles.railItemActive]}
                  onPress={() => setActiveVerticalTab(tab.id)}
                  activeOpacity={0.75}
                >
                  {/* Left Active Indicator Bar */}
                  {isActive && <View style={styles.activeBarIndicator} />}

                  <View
                    style={[
                      styles.railIconWrap,
                      isActive && styles.railIconWrapActive,
                    ]}
                  >
                    <Icon
                      size={18}
                      color={isActive ? COLORS.primary : "#64748B"}
                    />
                  </View>
                  <Text
                    style={[
                      styles.railItemText,
                      isActive && styles.railItemTextActive,
                    ]}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
        )}

        {/* ================= RIGHT COLUMN: SCROLLABLE CONTENT PANE ================= */}
        {activeVerticalTab === "buyer" ? (
          <View style={styles.contentPane}>
            <BuyerPlansScreen embedded navigation={navigation} route={route} />
          </View>
        ) : isDealerTab ? (
          <View style={styles.contentPane}>
            <DealerPincodePlanPicker
              isLoggedIn={!!auth?.isAuthenticated}
              initialPincode={route?.params?.pincode || null}
              onLogin={() => requireAuth(() => {})}
              onContinue={(plan) => requireAuth(() => handleSelectPlan(plan, "Dealer"))}
              onStickyPaymentChange={setDealerStickyState}
              stickyBarHeight={dealerBarHeight}
              headerContent={
                <>
                  <View style={styles.paneHeader}>
                    <View style={styles.headerRoleRow}>
                      <Text style={styles.paneMainTitle}>Dealer Plans</Text>
                      <View style={[styles.roleBadge, styles.roleBadgeOwner]}>
                        <Text style={[styles.roleBadgeText, styles.roleBadgeTextOwner]}>
                          Business
                        </Text>
                      </View>
                    </View>
                  </View>

                  {hasDealerPlan && (
                    <View style={styles.ownerTestBanner}>
                      <View style={styles.ownerTestLeft}>
                        <Crown size={17} color="#2563EB" style={{ marginRight: 8 }} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.ownerTestTitle}>
                            {dealerSubscription?.name || "Dealer plan"} active
                          </Text>
                          <Text style={styles.ownerTestSub}>
                            Valid until {dealerSubscription?.expiryDate || "—"}
                          </Text>
                        </View>
                      </View>
                      <TouchableOpacity
                        style={styles.ownerTestBtn}
                        onPress={openDealerPage}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.ownerTestBtnText}>Dashboard</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </>
              }
            />
            {dealerStickyState?.visible ? (
              <DealerStickyPaymentBar
                summary={dealerStickyState}
                onPay={dealerStickyState.onPay}
                bottomInset={insets.bottom}
                onLayout={(e) => {
                  const h = e?.nativeEvent?.layout?.height || 0;
                  if (h > 0 && Math.abs(h - dealerBarHeight) > 1) {
                    setDealerBarHeight(h);
                  }
                }}
              />
            ) : null}
          </View>
        ) : (
        <ScrollView
          style={styles.contentPane}
          contentContainerStyle={styles.contentPaneScroll}
          showsVerticalScrollIndicator={false}
        >
          {/* ================= OWNER PLAN / AGENT PLAN ================= */}
          {(activeVerticalTab === "owner" || isAgentTab) && (
            <View>
              {/* Header Info */}
              <View style={styles.paneHeader}>
                <View style={styles.headerRoleRow}>
                  <Text style={styles.paneMainTitle}>
                    {isAgentTab ? "Dealer Plans" : "Owner Plans"}
                  </Text>
                  <View
                    style={[
                      styles.roleBadge,
                      isAgentTab ? styles.roleBadgeAgent : styles.roleBadgeOwner,
                    ]}
                  >
                    <Text
                      style={[
                        styles.roleBadgeText,
                        isAgentTab ? styles.roleBadgeTextAgent : styles.roleBadgeTextOwner,
                      ]}
                    >
                      {isAgentTab ? "Partner" : "Individual"}
                    </Text>
                  </View>
                </View>
              </View>

              {/* No agent plan yet: the free trial (ONE area, unlimited owner
                  numbers). Picking the area starts it; more areas = a plan below. */}
              {isAgentTab && !hasActivePlan && (
                <View style={styles.ownerTestBanner}>
                  <View style={styles.ownerTestLeft}>
                    <Crown size={17} color="#2563EB" style={{ marginRight: 8 }} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.ownerTestTitle}>Dealer Free Trial</Text>
                      <Text style={styles.ownerTestSub}>1 area · unlimited owner numbers</Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    style={styles.ownerTestBtn}
                    onPress={() => {
                      if (!DEALER_ENABLED || !AGENT_MODULE_ENABLED) return;
                      navigation.navigate("AgentLocationSelect", { trial: true });
                    }}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.ownerTestBtnText}>Start</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Active agent plan: jump straight to the dashboard */}
              {isAgentTab && hasActivePlan && (
                <View style={styles.ownerTestBanner}>
                  <View style={styles.ownerTestLeft}>
                    <Crown size={17} color="#2563EB" style={{ marginRight: 8 }} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.ownerTestTitle}>
                        {agentPlan?.name || "Dealer plan"} active
                      </Text>
                      <Text style={styles.ownerTestSub}>
                        {agentAllowance.used}/{agentPlan?.locationLimit || 0} localities
                        {agentAllowance.remaining > 0
                          ? ` · ${agentAllowance.remaining} more included`
                          : ""}
                      </Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    style={styles.ownerTestBtn}
                    onPress={openDealerPage}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.ownerTestBtnText}>Dashboard</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Active Owner plan banner */}
              {!isAgentTab && hasOwnerPlan && (
                <View style={styles.ownerTestBanner}>
                  <View style={styles.ownerTestLeft}>
                    <Crown size={17} color="#2563EB" style={{ marginRight: 8 }} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.ownerTestTitle}>
                        {subscription?.planName || "Owner plan"} active
                      </Text>
                      <Text style={styles.ownerTestSub}>
                        {remainingOwnerCredits == null
                          ? "Unlimited posting credits remaining"
                          : remainingOwnerCredits > 0
                          ? `${remainingOwnerCredits} posting credit${remainingOwnerCredits === 1 ? "" : "s"} remaining · New Owner plans unlock after exhausting current allowance`
                          : "0 posting credits remaining · Ready to purchase another Owner plan"}
                      </Text>
                    </View>
                  </View>
                </View>
              )}

              {/* Section Header */}
              {!isDealerTab && (
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.paneSectionHeader}>
                  CHOOSE A PLAN • {currentPlans.length} TIERS
                </Text>
              </View>
              )}

              {/* ================= COMPACT & SHORT REFERENCE PRICING CARDS ================= */}
              {!isAgentTab && !isDealerTab && ownerPlansLoading && currentPlans.length === 0 ? (
                <View style={{ paddingVertical: 32, alignItems: "center" }}>
                  <ActivityIndicator size="small" color="#2563EB" />
                  <Text style={{ marginTop: 10, fontSize: 13, color: "#64748B" }}>
                    Loading published owner plans...
                  </Text>
                </View>
              ) : !isAgentTab && !isDealerTab && ownerPlansError ? (
                <View style={{ padding: 14, borderRadius: 12, backgroundColor: "#FEF2F2", borderWidth: 1, borderColor: "#FECACA", marginBottom: 14 }}>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: "#991B1B" }}>
                    {ownerPlansError}
                  </Text>
                  <TouchableOpacity
                    onPress={() => reloadOwnerPlans()}
                    style={{ marginTop: 10, alignSelf: "flex-start", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: "#DC2626" }}
                    activeOpacity={0.85}
                  >
                    <Text style={{ fontSize: 12, fontWeight: "700", color: "#FFFFFF" }}>Retry</Text>
                  </TouchableOpacity>
                </View>
              ) : !isAgentTab && !isDealerTab && currentPlans.length === 0 ? (
                <View style={{ paddingVertical: 24, alignItems: "center" }}>
                  <Text style={{ fontSize: 13, color: "#64748B" }}>
                    No published owner plans are available right now.
                  </Text>
                </View>
              ) : (
                currentPlans.map((plan) => {
                  const isFreeOwnerCard =
                    !isAgentTab &&
                    !isDealerTab &&
                    (Boolean(plan.isFree) || plan.priceNumeric === 0);
                  const isCurrentOwnerPlan =
                    !isAgentTab &&
                    !isDealerTab &&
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
                          : isFreeOwnerCard && activatingFreeOwner
                          ? "Activating..."
                          : plan.buttonText || "Get started"
                      }
                      disabled={
                        isCurrentOwnerPlan ||
                        (isFreeOwnerCard && activatingFreeOwner)
                      }
                      onPress={() =>
                        handleSelectPlan(
                          plan,
                          isAgentTab ? "Agent" : isDealerTab ? "Dealer" : "Owner",
                        )
                      }
                    />
                  );
                })
              )}
            </View>
          )}

          {/* ================= PANE 3: PRICE ESTIMATOR & RATES (MODULAR FLIGHT-STYLE BLOCKS) ================= */}
          {activeVerticalTab === "price" && (
            <View>
              <View style={styles.paneHeader}>
                <Text style={styles.paneMainTitle}>
                  Location Rates
                </Text>
                <Text style={styles.paneSubtitle}>
                  Pick a city or locality and search its live listings
                </Text>
              </View>

              {/* Modular Stack matching reference design */}
              <View style={styles.flightModuleStack}>
                {/* 2. Dark Block: Micro-Market Locality */}
                <View style={[styles.flightDarkCard, styles.flightDarkCardAlt]}>
                  <View style={styles.flightCardHeaderRow}>
                    <Text style={styles.flightCardLabel}>
                      MICRO-MARKET LOCALITY
                    </Text>
                    <MapPin size={16} color={COLORS.primary} />
                  </View>
                  <Text style={styles.flightDarkValueText}>
                    {estLocality.toUpperCase()}
                  </Text>

                  {/* Horizontal Locality Switcher */}
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.flightLocalityChipsRow}
                  >
                    {[
                      "Bengaluru",
                      "Mumbai",
                      "Hyderabad",
                      "Chennai",
                      "Pune",
                      "Kochi",
                    ].map((loc) => (
                      <TouchableOpacity
                        key={loc}
                        style={[
                          styles.flightLocChip,
                          estLocality === loc && styles.flightLocChipActive,
                        ]}
                        onPress={() => setEstLocality(loc)}
                      >
                        <Text
                          style={[
                            styles.flightLocChipText,
                            estLocality === loc &&
                              styles.flightLocChipTextActive,
                          ]}
                        >
                          {loc}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>

                {/* 3. Light Block: Deal type for the Search shortcut (Tap to switch) */}
                <TouchableOpacity
                  style={styles.flightLightCard}
                  activeOpacity={0.8}
                  onPress={cyclePriceDealType}
                >
                  <Text style={styles.flightCardLabelLight}>
                    LOOKING TO
                  </Text>
                  <View style={styles.flightLightValueRow}>
                    <Text style={styles.flightLightValueText}>
                      {priceDealType === "Buy"
                        ? "BUY"
                        : priceDealType === "Rent"
                          ? "RENT"
                          : "LEASE"}
                    </Text>
                    <ChevronDown size={18} color="#64748B" />
                  </View>
                </TouchableOpacity>

                {/* 8. Full-Width Action Button (App Original Color) */}
                <TouchableOpacity
                  style={styles.flightSearchActionBtn}
                  activeOpacity={0.85}
                  onPress={() => handleNavigateToSearch()}
                >
                  <Text style={styles.flightSearchActionBtnText}>
                    Search in {estLocality}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Rates Table */}
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.paneSectionHeader}>
                  CHENNAI LOCALITY RATES
                </Text>
              </View>
              <View style={styles.ratesCard}>
                <View style={styles.ratesEmptyRow}>
                  <Text style={styles.ratesEmptyTitle}>
                    Price trends are not available yet.
                  </Text>
                  <Text style={styles.ratesEmptySub}>
                    Verified locality prices, changes and rental yields will
                    appear here once real data is available.
                  </Text>
                </View>
              </View>
            </View>
          )}

          {/* ================= PANE 4: MARKET INSIGHTS ================= */}
          {activeVerticalTab === "insights" && (
            <View>
              <View style={styles.paneHeader}>
                <Text style={styles.paneMainTitle}>
                  India Market Insights
                </Text>
                <Text style={styles.paneSubtitle}>
                  Search live listings across India
                </Text>
              </View>

              {/* No verified market-insights source exists, so no statistics,
                  growth figures or guides are shown. */}
              <View style={styles.insightBox}>
                <Text style={styles.insightTitleText}>
                  Market insights are not available yet.
                </Text>
                <Text style={styles.insightDescText}>
                  Verified market data for locations across India will appear here
                  once it is available. You can still browse live listings.
                </Text>
                <TouchableOpacity
                  style={styles.insightLink}
                  onPress={() => handleNavigateToSearch()}
                >
                  <Text style={styles.insightLinkText}>
                    Explore Properties
                  </Text>
                  <ChevronRight size={13} color={COLORS.primary} />
                </TouchableOpacity>
              </View>
            </View>
          )}

          <View style={{ height: 40 }} />
        </ScrollView>
        )}
      </View>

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
    </View>
  );
}

const styles = StyleSheet.create({
  lockedHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
  },
  lockedBackBtn: {
    padding: 8,
  },
  lockedTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#0F172A",
    marginLeft: 4,
  },
  screenRoot: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },

  /* ================= HEADER BAR ================= */
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 12,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  logoContainer: {
    flexDirection: "row",
    alignItems: "center",
  },
  logoIconBg: {
    alignItems: "center",
    justifyContent: "center",
    marginRight: 6,
  },
  logoText: {
    fontSize: 22,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.6,
  },
  logoTextAccent: {
    color: "#0E2773",
    fontWeight: "800",
  },
  hubBadge: {
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    marginLeft: 8,
    borderWidth: 1,
    borderColor: "#DBEAFE",
  },
  hubBadgeText: {
    fontSize: 9,
    fontWeight: "800",
    color: COLORS.primary,
    letterSpacing: 0.6,
  },
  headerRightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  switchOwnerPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: 20,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  switchOwnerText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#2563EB",
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },

  /* ================= MAIN TWO-COLUMN VERTICAL TAB LAYOUT ================= */
  mainLayoutContainer: {
    flex: 1,
    minHeight: 0,
    flexDirection: "row",
    backgroundColor: "#FFFFFF",
  },

  /* Left Column: Vertical Tab Rail */
  verticalTabRail: {
    width: 82,
    backgroundColor: "#FFFFFF",
    borderRightWidth: 1,
    borderRightColor: "#E2E8F0",
  },
  railContent: {
    paddingVertical: 10,
  },
  railItem: {
    paddingVertical: 15,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    paddingHorizontal: 4,
  },
  railItemActive: {
    backgroundColor: "#F8FAFC",
  },
  activeBarIndicator: {
    position: "absolute",
    left: 0,
    top: 10,
    bottom: 10,
    width: 3,
    borderRadius: 2,
    backgroundColor: COLORS.primary,
  },
  railIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "#F8FAFC",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  railIconWrapActive: {
    backgroundColor: "#EFF6FF",
  },
  railItemText: {
    fontSize: 10.5,
    fontWeight: "600",
    color: "#64748B",
    textAlign: "center",
    lineHeight: 14,
  },
  railItemTextActive: {
    color: COLORS.primary,
    fontWeight: "700",
  },

  /* Right Column: Content Pane */
  contentPane: {
    flex: 1,
    minHeight: 0,
    // Positioned so the dealer checkout card floats inside this pane only,
    // i.e. it starts right after the role rail and never covers it.
    position: "relative",
    backgroundColor: "#FFFFFF",
  },
  contentPaneScroll: {
    padding: 12,
    paddingBottom: 50,
  },

  /* Pane Header */
  paneHeader: {
    marginBottom: 10,
  },
  headerRoleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  paneMainTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.3,
    flex: 1,
  },
  roleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  roleBadgeOwner: {
    backgroundColor: "#EFF6FF",
  },
  roleBadgeAgent: {
    backgroundColor: "#FEF3C7",
  },
  roleBadgeText: {
    fontSize: 10,
    fontWeight: "700",
  },
  roleBadgeTextOwner: {
    color: COLORS.primary,
  },
  roleBadgeTextAgent: {
    color: "#B45309",
  },
  paneSubtitle: {
    fontSize: 11.5,
    color: "#64748B",
    marginTop: 2,
    lineHeight: 16,
  },

  /* Minimal Category Filter Pills */
  categoryPillsRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 10,
  },
  categoryPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
    paddingVertical: 5.5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  categoryPillActive: {
    backgroundColor: "#FFFFFF",
    borderColor: "#0F172A",
    borderWidth: 1.5,
  },
  categoryPillText: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#64748B",
  },
  categoryPillTextActive: {
    color: "#0F172A",
    fontWeight: "700",
  },

  sectionHeaderRow: {
    marginBottom: 8,
  },
  paneSectionHeader: {
    fontSize: 10,
    fontWeight: "800",
    color: "#64748B",
    letterSpacing: 0.7,
  },

  /* ================= COMPACT & SHORT REFERENCE PRICING CARDS ================= */

  /* ================= FLIGHT-STYLE MODULAR BLOCKS FOR PRICE ESTIMATOR ================= */
  flightModuleStack: {
    gap: 10,
    marginBottom: 16,
  },
  flightDarkCard: {
    backgroundColor: "#0F172A",
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: "#1E293B",
  },
  flightDarkCardAlt: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
  },
  flightCardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  flightCardLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: "#94A3B8",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  flightDarkValueText: {
    fontSize: 25,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: -0.5,
  },
  flightLocalityChipsRow: {
    marginTop: 10,
  },
  flightLocChip: {
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 12,
    backgroundColor: "#334155",
    marginRight: 6,
  },
  flightLocChipActive: {
    backgroundColor: COLORS.primary,
  },
  flightLocChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#CBD5E1",
  },
  flightLocChipTextActive: {
    color: "#FFFFFF",
    fontWeight: "700",
  },

  /* Light Cards with Chevron */
  flightLightCard: {
    backgroundColor: "#F1F5F9",
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  flightCardLabelLight: {
    fontSize: 10,
    fontWeight: "700",
    color: "#64748B",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  flightLightValueRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 2,
  },
  flightLightValueText: {
    fontSize: 15,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.2,
  },

  /* Split Cards Row */

  /* Stepper Counter Card */

  /* Big Search Button (Original App Color) */
  flightSearchActionBtn: {
    height: 48,
    borderRadius: 100,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
    marginTop: 2,
  },
  flightSearchActionBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
  },

  /* Rates Table */
  ratesCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: "#EEF2F6",
  },
  ratesEmptyRow: {
    paddingVertical: 14,
  },
  ratesEmptyTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0F172A",
  },
  ratesEmptySub: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 4,
  },

  /* Insights Box */
  insightBox: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#EEF2F6",
    marginBottom: 10,
  },
  insightTitleText: {
    fontSize: 13.5,
    fontWeight: "700",
    color: "#0F172A",
    marginBottom: 4,
  },
  insightDescText: {
    fontSize: 11.5,
    color: "#475569",
    lineHeight: 16,
    marginBottom: 8,
  },
  insightLink: {
    flexDirection: "row",
    alignItems: "center",
  },
  insightLinkText: {
    fontSize: 11.5,
    fontWeight: "700",
    color: COLORS.primary,
    marginRight: 2,
  },
  activePlanBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: 16,
    padding: 12,
    marginBottom: 14,
  },
  activePlanLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 8,
  },
  activePlanTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0F172A",
  },
  activePlanSub: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 1,
  },
  activePlanBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 100,
  },
  activePlanBtnText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  ownerTestBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#EFF6FF",
    borderRadius: 14,
    padding: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  ownerTestLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 8,
  },
  ownerTestTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#1E40AF",
  },
  ownerTestSub: {
    fontSize: 11,
    color: "#3B82F6",
    marginTop: 1,
  },
  ownerTestBtn: {
    backgroundColor: "#2563EB",
    paddingHorizontal: 13,
    paddingVertical: 6.5,
    borderRadius: 100,
  },
  ownerTestBtnText: {
    fontSize: 11.5,
    fontWeight: "700",
    color: "#FFFFFF",
  },
});
