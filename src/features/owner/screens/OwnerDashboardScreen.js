import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  StatusBar,
  TouchableOpacity,
  Image,
  Platform,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Calendar,
  Clock,
  ArrowRight,
  Search,
  MessageSquare,
  Phone,
  Eye,
  Building2,
  ShieldCheck,
  Plus,
  ArrowLeft,
  Bell,
  MoreHorizontal,
  ArrowUpRight,
  User,
  MapPin,
} from "../../../shared/components/HugeIcon.js";

import COLORS from "../../../shared/constants/colors.js";
import InitialsAvatar from "../../../shared/components/InitialsAvatar.js";
import { contactLeadBuyer } from "../utils/contactLeadBuyer.js";
import { useOwner, selectOwnerScopedProperties } from "../context/OwnerContext.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import { fetchAllOwnerListings, toOwnerProperty, freshAddParams, sumOwnerMetrics, fetchOwnerLeads, toOwnerLead, leadPropertyLabel } from "../api/owner.js";
import { fetchOwnerVisits } from "../../../shared/api/visits.js";
import RestampLogo from "../../../shared/components/RestampLogo.js";
import AppBrandHeader from "../../../shared/components/AppBrandHeader.js";
import { useAgent } from "../../dealerArea/context/DealerAreaContext.js";
import { AGENT_MODULE_ENABLED } from "../../../shared/constants/features.js";
import { formatListingLimit } from "../data/ownerPlans.js";
import { fetchDealerPurchasedLocations } from "../../../shared/api/ownerPlans.js";
import { ensureRole, enterBuyerFlow } from "../../../shared/api/users.js";
import {
  buildDashboardPurchasedSummary,
  extractDealerPincode,
  formatAvailablePropertiesMetric,
} from "../../dealer/data/dealerPlans.js";

export default function OwnerDashboardScreen({ navigation, route }) {
  // Shared with the Dealer page: Dealer displays only pure Dealer overview & plan.
  const isDealer = route?.params?.mode === "dealer";
  const insets = useSafeAreaInsets();
  const topInset = Math.max(
    insets.top,
    Platform.OS === "android" ? (StatusBar.currentHeight || 28) : 0
  );

  const {
    properties: localProperties,
    leads,
    subscription: ownerSubscription,
    dealerSubscription,
    ownerProfile,
    ownerPlanStatus,
    hasOwnerPlan,
    remainingOwnerCredits,
    refreshPlans,
  } = useOwner();
  const subscription = isDealer ? dealerSubscription : ownerSubscription;
  const auth = useAuth();
  const authUser = auth?.user;
  useEffect(() => {
    auth?.markRoleVisited?.(isDealer ? "BROKER" : "OWNER");
  }, [isDealer, auth]);
  const authRef = useRef(auth);
  authRef.current = auth;
  // Dealer area access (declared before effects below that depend on reloadPlanAndCoverage).
  const {
    dashboardAvailableCount,
    dashboardStatus,
    confirmBrokerRole,
    markDashboardError,
    reloadPlanAndCoverage,
  } = useAgent();
  const showDealerAreas = isDealer && AGENT_MODULE_ENABLED;
  // The owning account of this dashboard. The backend scopes the API
  // response; the locally cached rows are filtered by the same owner id so
  // one owner's listing can never be rendered for another account.
  const ownerUserId = authUser?.id ?? null;

  const [liveProperties, setLiveProperties] = useState(null);

  const loadLiveListings = useCallback(() => {
    fetchAllOwnerListings()
      .then((resp) => setLiveProperties((resp.items || []).map(toOwnerProperty)))
      .catch(() => {});
  }, []);

  // Genuine recent buyer-enquiry leads (P3, same GET /owner/leads as the
  // Leads screens — no extra endpoint). Silent fallback to the local store
  // (honest empty post-P1) when the request fails.
  const [serverRecentLeads, setServerRecentLeads] = useState(null);
  const [serverLeadsTotal, setServerLeadsTotal] = useState(null);
  const [serverVisitsTotal, setServerVisitsTotal] = useState(null);
  const recentLeadsReqId = useRef(0);

  const loadRecentLeads = useCallback(() => {
    // Request-ID guard: stale responses never overwrite newer rows.
    const myReq = ++recentLeadsReqId.current;
    fetchOwnerLeads({ pageSize: 4 })
      .then((resp) => {
        if (recentLeadsReqId.current !== myReq) return;
        setServerRecentLeads((resp.items || []).map(toOwnerLead));
        setServerLeadsTotal(typeof resp.total === "number" ? resp.total : null);
      })
      .catch(() => {});
  }, []);

  const loadVisitsTotal = useCallback(() => {
    fetchOwnerVisits({ page: 1, pageSize: 1 })
      .then((resp) => setServerVisitsTotal(typeof resp.total === "number" ? resp.total : 0))
      .catch(() => {});
  }, []);

  const [dealerPurchased, setDealerPurchased] = useState(null);
  const purchasedReqId = useRef(0);
  const loadDealerPurchased = useCallback(() => {
    if (!isDealer) return;
    const myReq = ++purchasedReqId.current;
    fetchDealerPurchasedLocations()
      .then((resp) => {
        if (purchasedReqId.current !== myReq) return;
        setDealerPurchased(resp);
      })
      .catch(() => {});
  }, [isDealer]);

  const loadDealerDashboard = useCallback(() => {
    if (!isDealer) return;
    ensureRole(authRef.current, "BROKER")
      .then(() => {
        confirmBrokerRole?.();
        reloadPlanAndCoverage?.();
      })
      .catch(() => {
        markDashboardError?.();
      });
  }, [isDealer, confirmBrokerRole, markDashboardError, reloadPlanAndCoverage]);

  useEffect(() => {
    loadLiveListings();
    loadRecentLeads();
    loadVisitsTotal();
    loadDealerPurchased();
    loadDealerDashboard();
    if (!isDealer) refreshPlans?.();
    const unsubscribe = navigation.addListener("focus", () => {
      loadLiveListings();
      loadRecentLeads();
      loadVisitsTotal();
      loadDealerPurchased();
      loadDealerDashboard();
      if (!isDealer) refreshPlans?.();
    });
    return unsubscribe;
  }, [navigation, refreshPlans, isDealer, loadLiveListings, loadRecentLeads, loadVisitsTotal, loadDealerDashboard, loadDealerPurchased, reloadPlanAndCoverage]);

  // Invalidate in-flight lead & location fetches on unmount.
  useEffect(() => {
    return () => {
      recentLeadsReqId.current++;
      purchasedReqId.current++;
    };
  }, []);

  const properties = useMemo(() => {
    // Local rows are used only when they belong to the authenticated owner:
    // the backend scopes the API response, and the cached rows are filtered
    // by the same owner id so one owner's listing can never be rendered for
    // another account.
    const scopedLocal = selectOwnerScopedProperties(localProperties, ownerUserId);
    if (!liveProperties) return scopedLocal;
    const liveIds = new Set(liveProperties.map((p) => p.id));
    const localOnly = scopedLocal.filter((p) => !liveIds.has(p.id));
    return [...liveProperties, ...localOnly];
  }, [liveProperties, localProperties, ownerUserId]);

  // Calculate summary counts
  const activeCount = properties.filter((p) => p.status === "active").length;
  const pendingCount = properties.filter((p) => p.status === "pending").length;
  const closedCount = properties.filter((p) => p.status === "closed").length;

  // Aggregate performance stats from genuine records only (P1): missing
  // counters count as zero, so a fresh account honestly shows 0s.
  // Total inquiries prefers the server's lead total (every genuine lead,
  // including historical ones on removed listings); per-listing counters
  // are the fallback until it loads.
  const { totalViews, totalEnquiries: listingEnquiries } = sumOwnerMetrics(properties);
  const totalEnquiries = serverLeadsTotal ?? listingEnquiries;

  // Latest leads & primary property (genuine server rows when loaded,
  // otherwise the honest-empty local store).
  const recentLeads = (serverRecentLeads ?? leads).slice(0, 4);
  const recentLeadsTotal = serverLeadsTotal ?? leads.length;
  const primaryProperty = properties.find((p) => p.status === "active") || properties[0];

  // Dynamic date matching reference design ("Wednesday, 11 May")
  const todayFormatted = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    day: "numeric",
    month: "short",
  });

  // Dynamic greeting based on current local hour
  const currentHour = new Date().getHours();
  const greetingText =
    currentHour < 12
      ? "Good morning"
      : currentHour < 17
      ? "Good afternoon"
      : "Good evening";

  const ownerName = ownerProfile?.firstName || ownerProfile?.name || "there";

  const handleAddProperty = () => {
    navigation.navigate("Add", freshAddParams());
  };

  const handleMyProperties = (tab = "Active") => {
    navigation.navigate("Properties", { initialTab: tab });
  };

  const handleViewLeads = () => {
    navigation.navigate("Leads");
  };

  const handleManagePlan = () => {
    if (isDealer) navigation.navigate("RolePlans", { lockedTab: "dealer" });
    else navigation.navigate("OwnerPlans");
  };

  const dealerPurchasedSummary = useMemo(
    () => buildDashboardPurchasedSummary(dealerPurchased),
    [dealerPurchased]
  );

  const handleOpenPurchasedLocations = () => {
    navigation.navigate("DealerPurchasedLocations");
  };

  const handleSwitchToBuyer = async () => {
    await enterBuyerFlow(navigation, auth);
  };

  return (
    <View style={styles.screenWrapper}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* ================= FIXED BRAND HEADER (Matching Buyer Page) ================= */}
      <View style={[styles.headerWrapper, { paddingTop: topInset }]}>
        <AppBrandHeader currentRole={isDealer ? "dealer" : "owner"} />
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. GREETING SECTION (Matches reference photo: Date / Good morning / Arunavo,) */}
        <View style={styles.greetingSection}>
          <Text style={styles.dateText}>{todayFormatted}</Text>
          <Text style={styles.greetingMainText}>{greetingText}</Text>
          <Text style={styles.greetingSubName}>{ownerName},</Text>
        </View>

        {isDealer && (
          <>
        {/* DEALER: properties available in the chosen areas + new leads */}
        {showDealerAreas && (
          <View style={[styles.metricsGrid, { marginBottom: 12 }]}>
            <TouchableOpacity
              style={styles.metricCard}
              onPress={() => navigation.navigate("AreaProperties")}
              activeOpacity={0.85}
            >
              <View style={styles.metricCardTop}>
                <View style={styles.metricIconWrap}>
                  <MapPin size={17} color="#1E293B" strokeWidth={1.8} />
                </View>
                <ArrowRight size={14} color="#94A3B8" />
              </View>
              <Text style={styles.metricNumber}>
                {formatAvailablePropertiesMetric(dashboardAvailableCount, dashboardStatus)}
              </Text>
              <Text style={styles.metricLabel}>Available Properties</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.metricCard}
              onPress={handleViewLeads}
              activeOpacity={0.85}
            >
              <View style={styles.metricCardTop}>
                <View style={styles.metricIconWrap}>
                  <MessageSquare size={17} color="#1E293B" strokeWidth={1.8} />
                </View>
                <ArrowRight size={14} color="#94A3B8" />
              </View>
              <Text style={styles.metricNumber}>
                {String(recentLeadsTotal || 0).padStart(2, "0")}
              </Text>
              <Text style={styles.metricLabel}>New Leads</Text>
            </TouchableOpacity>
          </View>
        )}

          </>
        )}

        {!isDealer && (
          <>
        {/* 2. TOP FEATURE / STATUS CARD: Primary Active Listing */}
        <TouchableOpacity
          style={styles.featureCard}
          onPress={() => {
            if (primaryProperty) {
              handleMyProperties("Active");
            } else {
              handleAddProperty();
            }
          }}
          activeOpacity={0.88}
        >
          <View style={styles.featureLeftCol}>
            <Text style={styles.featureCardSub}>
              {primaryProperty ? "Primary Listing" : "Quick Action"}
            </Text>
            <Text style={styles.featureCardTitle} numberOfLines={1}>
              {primaryProperty?.title || "Add Your First Property"}
            </Text>
          </View>

          <View style={styles.featureRightCol}>
            <View style={[styles.nowBadge, primaryProperty ? styles.liveBadge : styles.startBadge]}>
              <Text style={styles.nowBadgeText}>
                {primaryProperty ? "Live" : "Start"}
              </Text>
            </View>
            <ArrowRight size={18} color="#2563EB" style={{ marginLeft: 10 }} />
          </View>
        </TouchableOpacity>

        {/* 3. 2-COLUMN METRICS GRID: Real Estate Stats */}
        {/* Row 1: Active Listings & Pending Verification */}
        <View style={styles.metricsGrid}>
          {/* Card 1: Active Listings */}
          <TouchableOpacity
            style={styles.metricCard}
            onPress={() => handleMyProperties("Active")}
            activeOpacity={0.85}
          >
            <View style={styles.metricCardTop}>
              <View style={styles.metricIconWrap}>
                <Building2 size={17} color="#1E293B" strokeWidth={1.8} />
              </View>
              <ArrowRight size={14} color="#94A3B8" />
            </View>
            <Text style={styles.metricNumber}>
              {String(activeCount).padStart(2, "0")}
            </Text>
            <Text style={styles.metricLabel}>Active listings</Text>
          </TouchableOpacity>

          {/* Card 2: Pending Verification */}
          <TouchableOpacity
            style={styles.metricCard}
            onPress={() => handleMyProperties("Pending")}
            activeOpacity={0.85}
          >
            <View style={styles.metricCardTop}>
              <View style={styles.metricIconWrap}>
                <Clock size={17} color="#1E293B" strokeWidth={1.8} />
              </View>
              <ArrowRight size={14} color="#94A3B8" />
            </View>
            <Text style={styles.metricNumber}>
              {String(pendingCount).padStart(2, "0")}
            </Text>
            <Text style={styles.metricLabel}>Pending verification</Text>
          </TouchableOpacity>
        </View>

        {/* Row 2: Total Inquiries & Property Views */}
        <View style={[styles.metricsGrid, { marginTop: 10 }]}>
          {/* Card 3: Total Inquiries */}
          <TouchableOpacity
            style={styles.metricCard}
            onPress={handleViewLeads}
            activeOpacity={0.85}
          >
            <View style={styles.metricCardTop}>
              <View style={styles.metricIconWrap}>
                <MessageSquare size={17} color="#1E293B" strokeWidth={1.8} />
              </View>
              <ArrowRight size={14} color="#94A3B8" />
            </View>
            <Text style={styles.metricNumber}>{totalEnquiries}</Text>
            <Text style={styles.metricLabel}>Total inquiries</Text>
          </TouchableOpacity>

          {/* Card 4: Property Views */}
          <TouchableOpacity
            style={styles.metricCard}
            onPress={() => handleMyProperties("Active")}
            activeOpacity={0.85}
          >
            <View style={styles.metricCardTop}>
              <View style={styles.metricIconWrap}>
                <Eye size={17} color="#1E293B" strokeWidth={1.8} />
              </View>
              <ArrowRight size={14} color="#94A3B8" />
            </View>
            <Text style={styles.metricNumber}>
              {totalViews.toLocaleString("en-IN")}
            </Text>
            <Text style={styles.metricLabel}>Property views</Text>
          </TouchableOpacity>
        </View>

        {/* Row 3: Site Visits & Closed Listings */}
        <View style={[styles.metricsGrid, { marginTop: 10 }]}>
          {/* Card 5: Site Visits Booked */}
          <TouchableOpacity
            style={styles.metricCard}
            onPress={() => navigation.navigate("OwnerVisits")}
            activeOpacity={0.85}
          >
            <View style={styles.metricCardTop}>
              <View style={styles.metricIconWrap}>
                <Calendar size={17} color="#1E293B" strokeWidth={1.8} />
              </View>
              <ArrowRight size={14} color="#94A3B8" />
            </View>
            <Text style={styles.metricNumber}>
              {serverVisitsTotal == null ? "—" : String(serverVisitsTotal).padStart(2, "0")}
            </Text>
            <Text style={styles.metricLabel}>Site visits booked</Text>
          </TouchableOpacity>

          {/* Card 6: Closed Listings */}
          <TouchableOpacity
            style={styles.metricCard}
            onPress={() => handleMyProperties("Closed")}
            activeOpacity={0.85}
          >
            <View style={styles.metricCardTop}>
              <View style={styles.metricIconWrap}>
                <ShieldCheck size={17} color="#1E293B" strokeWidth={1.8} />
              </View>
              <ArrowRight size={14} color="#94A3B8" />
            </View>
            <Text style={styles.metricNumber}>
              {String(closedCount).padStart(2, "0")}
            </Text>
            <Text style={styles.metricLabel}>Closed listings</Text>
          </TouchableOpacity>
        </View>

        {/* 4. QUICK ACTION BANNER: + List New Property */}
        <TouchableOpacity
          style={styles.addPropertyBanner}
          onPress={handleAddProperty}
          activeOpacity={0.88}
        >
          <View style={styles.addBannerLeft}>
            <View style={styles.addBannerIconWrap}>
              <Plus size={18} color={COLORS.primary} strokeWidth={2.8} />
            </View>
            <View style={styles.addBannerTextWrap}>
              <Text style={styles.addBannerTitle}>List a New Property</Text>
              <Text style={styles.addBannerSub}>
                Add new property, rental, lease, or resale in minutes
              </Text>
            </View>
          </View>
          <View style={styles.addBannerArrowWrap}>
            <ArrowRight size={16} color="#FFFFFF" strokeWidth={2.2} />
          </View>
        </TouchableOpacity>

        {/* 5. RECENT ENQUIRIES (Matching Workout-Card Reference Design) */}
        <View style={styles.minimalSection}>
          <View style={styles.sectionHeaderWithSub}>
            <View>
              <Text style={styles.sectionTitle}>Recent Enquiries</Text>
              <Text style={styles.sectionSubtitle}>
                {recentLeadsTotal} {recentLeadsTotal === 1 ? "enquiry" : "enquiries"} • <Text style={styles.sectionSubtitleAccent}>Active today</Text>
              </Text>
            </View>
            <TouchableOpacity
              onPress={handleViewLeads}
              activeOpacity={0.7}
              style={styles.viewAllRow}
            >
              <Text style={styles.viewAllText}>View all</Text>
              <ArrowRight size={14} color={COLORS.primary} style={{ marginLeft: 3 }} />
            </TouchableOpacity>
          </View>

          <View style={styles.enquiriesList}>
            {recentLeads.map((lead, idx) => {
              return (
                <TouchableOpacity
                  key={lead.id || idx}
                  style={styles.enquiryCard}
                  onPress={() => navigation.navigate("OwnerLeadDetail", { lead })}
                  activeOpacity={0.75}
                >
                  {/* Round Profile Avatar Image (initial fallback when no genuine photo) */}
                  <View style={styles.enquiryAvatarWrap}>
                    <InitialsAvatar
                      name={lead.customerName}
                      uri={lead.avatar}
                      style={styles.enquiryAvatar}
                      textStyle={{ fontSize: 16 }}
                    />
                  </View>

                  {/* Middle Info */}
                  <View style={styles.enquiryInfo}>
                    <Text style={styles.enquiryName} numberOfLines={1}>
                      {lead.customerName || "Buyer enquiry"}
                    </Text>
                    <View style={styles.enquirySubRow}>
                      <View style={styles.enquiryChip}>
                        <Text style={styles.enquiryChipText} numberOfLines={1}>
                          {leadPropertyLabel(lead)}
                        </Text>
                      </View>
                      <Text style={styles.enquiryDot}>•</Text>
                      <Text style={styles.enquiryStatusText} numberOfLines={1}>
                        {lead.status ? lead.status.toUpperCase() : "NEW"}
                      </Text>
                    </View>
                  </View>

                  {/* Right Action: Call via the audited owner reveal; an
                      honest alert when the number is unavailable. */}
                  <TouchableOpacity
                    style={styles.enquiryCallBtn}
                    onPress={() => contactLeadBuyer(lead, "call")}
                    activeOpacity={0.7}
                  >
                    <Phone size={14} color={COLORS.primary} fill={COLORS.primary} />
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

          </>
        )}

        {/* 6. OWNER PLAN & QUOTA (Owner only; Dealer shows its per-PIN locations card below) */}
        {!isDealer && (() => {
          const isPlanActive = Boolean(hasOwnerPlan);
          const statusLabel =
            ownerPlanStatus === "loading"
              ? "Loading..."
              : ownerPlanStatus === "error"
              ? "Unavailable"
              : isPlanActive
              ? "Active"
              : "Inactive";
          const usedCount =
            typeof subscription?.usedListings === "number" ? subscription.usedListings : 0;
          const hasLimit =
            typeof subscription?.listingLimit === "number" ||
            subscription?.listingLimit === Infinity;
          const remainingPosts =
            typeof subscription?.listingsRemaining === "number"
              ? Math.max(0, subscription.listingsRemaining)
              : typeof remainingOwnerCredits === "number"
              ? Math.max(0, remainingOwnerCredits)
              : null;
          return (
            <View style={styles.minimalSection}>
              <View style={styles.sectionHeader}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <ShieldCheck size={18} color={isPlanActive ? "#16A34A" : "#64748B"} style={{ marginRight: 6 }} />
                  <Text style={styles.sectionTitle}>Owner Plan</Text>
                </View>
                <View
                  style={[
                    styles.planStatusPill,
                    !isPlanActive && { backgroundColor: "#F1F5F9" },
                  ]}
                >
                  <Text
                    style={[
                      styles.planStatusText,
                      !isPlanActive && { color: "#475569" },
                    ]}
                  >
                    {statusLabel}
                  </Text>
                </View>
              </View>

              <View style={styles.minimalListCard}>
                <View style={styles.planRowItem}>
                  <Text style={styles.planKey}>Current Plan</Text>
                  <Text style={styles.planVal}>
                    {isPlanActive
                      ? subscription.planName || subscription.name
                      : ownerPlanStatus === "loading"
                      ? "Loading..."
                      : "No active plan"}
                  </Text>
                </View>
                <View style={styles.planRowDivider} />
                <View style={styles.planRowItem}>
                  <Text style={styles.planKey}>Validity</Text>
                  <Text style={styles.planVal}>{isPlanActive ? subscription?.validity || "—" : "—"}</Text>
                </View>
                <View style={styles.planRowDivider} />
                <View style={styles.planRowItem}>
                  <Text style={styles.planKey}>Listing Quota</Text>
                  <Text style={styles.planVal}>
                    {hasLimit
                      ? `${usedCount} of ${formatListingLimit(subscription.listingLimit)} used`
                      : ownerPlanStatus === "loading"
                      ? "Loading..."
                      : `${usedCount} used`}
                  </Text>
                </View>
                <View style={styles.planRowDivider} />
                <View style={styles.planRowItem}>
                  <Text style={styles.planKey}>Remaining Posts</Text>
                  <Text style={styles.planVal}>
                    {subscription?.listingLimit === Infinity
                      ? "Unlimited"
                      : remainingPosts !== null
                      ? `${remainingPosts} ${remainingPosts === 1 ? "Property Post" : "Property Posts"} Remaining`
                      : "—"}
                  </Text>
                </View>

                <TouchableOpacity
                  style={styles.managePlanBtn}
                  onPress={handleManagePlan}
                  activeOpacity={0.8}
                >
                  <Text style={styles.managePlanBtnText}>Manage Subscription</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })()}

        {/* 6b. DEALER PLAN (Purchased PIN locations summary & navigation to details) */}
        {isDealer && (
          <View style={styles.minimalSection}>
            <View style={styles.sectionHeader}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <Building2 size={18} color={COLORS.primary} style={{ marginRight: 6 }} />
                <Text style={styles.sectionTitle}>Dealer Plan</Text>
              </View>
              {!dealerPurchasedSummary.isEmpty && (
                <View style={styles.purchasedCountPill}>
                  <Text style={styles.purchasedCountPillText}>{dealerPurchasedSummary.countLabel}</Text>
                </View>
              )}
            </View>

            {dealerPurchasedSummary.isEmpty ? (
              <View style={[styles.minimalListCard, styles.purchasedCardPad]}>
                <Text style={styles.purchasedEmptyTitle}>No active locations yet</Text>
                <Text style={styles.purchasedEmptySub}>
                  {dealerPurchasedSummary.expiredCount > 0
                    ? `You have ${dealerPurchasedSummary.expiredCount} expired location subscription${
                        dealerPurchasedSummary.expiredCount === 1 ? "" : "s"
                      } in your history.`
                    : "Choose Chennai PIN-code areas to unlock owner listings and contact details."}
                </Text>
                <View style={styles.purchasedBtnRow}>
                  <TouchableOpacity
                    style={[styles.managePlanBtn, styles.purchasedExploreBtn]}
                    onPress={handleManagePlan}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.purchasedExploreBtnText}>Explore Locations</Text>
                  </TouchableOpacity>
                  {dealerPurchasedSummary.expiredCount > 0 && (
                    <TouchableOpacity
                      style={[styles.managePlanBtn, styles.purchasedHistoryBtn]}
                      onPress={handleOpenPurchasedLocations}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.managePlanBtnText}>View History</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            ) : (
              <TouchableOpacity
                style={[styles.minimalListCard, styles.purchasedCardPad]}
                onPress={handleOpenPurchasedLocations}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`Dealer Plan, ${dealerPurchasedSummary.countLabel}`}
              >
                <Text style={styles.purchasedBigCount}>{dealerPurchasedSummary.countLabel}</Text>
                <View style={styles.purchasedPillsRow}>
                  {dealerPurchasedSummary.previewLocations.map((loc, idx) => {
                    const pinLabel = extractDealerPincode(loc) || String(loc.pincode || "").trim() || loc.display_name;
                    return (
                      <View
                        key={`dash-loc-${loc.subscription_record_id || loc.group_id || loc.pincode || idx}`}
                        style={styles.purchasedPinPill}
                      >
                        <Text style={styles.purchasedPinPillText}>{pinLabel}</Text>
                      </View>
                    );
                  })}
                  {dealerPurchasedSummary.hasMore && (
                    <Text style={styles.purchasedMoreText}>more...</Text>
                  )}
                </View>
                <View style={styles.purchasedCardFooter}>
                  <Text style={styles.purchasedViewLink}>View subscription details</Text>
                  <ArrowRight size={15} color={COLORS.primary} />
                </View>
              </TouchableOpacity>
            )}
          </View>
        )}

        <View style={{ height: 32 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screenWrapper: {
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
    paddingBottom: 36,
    backgroundColor: "#FFFFFF",
  },
  headerWrapper: {
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderColor: "#EEF2F6",
    zIndex: 100,
  },
  header: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    backgroundColor: "#FFFFFF",
  },
  logoContainer: {
    flexDirection: "row",
    alignItems: "center",
  },
  logoIconBg: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 6,
  },
  logoText: {
    fontSize: 22,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.5,
  },
  logoTextAccent: {
    color: COLORS.primary,
    fontWeight: "800",
  },
  ownerBadge: {
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginLeft: 8,
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  ownerBadgeText: {
    fontSize: 10,
    fontWeight: "800",
    color: COLORS.primary,
    letterSpacing: 0.6,
  },
  headerRightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  switchModePill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  switchModeText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#0F172A",
  },
  notificationBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    position: "relative",
  },
  notificationDot: {
    position: "absolute",
    top: 8,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#EF4444",
    borderWidth: 1.5,
    borderColor: "#FFFFFF",
  },

  // 2. Greeting Section
  greetingSection: {
    marginBottom: 16,
    marginTop: 10,
  },
  dateText: {
    fontSize: 13,
    fontWeight: "500",
    color: "#64748B",
    letterSpacing: -0.2,
    marginBottom: 4,
  },
  greetingMainText: {
    fontSize: 26,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.6,
    lineHeight: 32,
  },
  greetingSubName: {
    fontSize: 24,
    fontWeight: "600",
    color: "#64748B",
    letterSpacing: -0.5,
    lineHeight: 30,
    marginTop: 2,
  },

  // 3. Feature Status Card: Primary Active Listing
  featureCard: {
    backgroundColor: COLORS.primaryLight,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
    borderWidth: 1.5,
    borderColor: COLORS.primaryBorder,
  },
  featureLeftCol: {
    flex: 1,
    marginRight: 12,
  },
  featureCardSub: {
    fontSize: 11.5,
    fontWeight: "600",
    color: COLORS.primary,
    letterSpacing: 0.3,
    textTransform: "uppercase",
    marginBottom: 2,
  },
  featureCardTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.3,
  },
  featureRightCol: {
    flexDirection: "row",
    alignItems: "center",
  },
  nowBadge: {
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 3.5,
  },
  liveBadge: {
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
  },
  startBadge: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  nowBadgeText: {
    color: "#16A34A",
    fontSize: 11.5,
    fontWeight: "700",
    letterSpacing: 0.2,
  },

  // 4. 2-Column Metrics Grid
  metricsGrid: {
    flexDirection: "row",
    gap: 10,
  },
  metricCard: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  metricCardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  metricIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  metricNumber: {
    fontSize: 22,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.5,
  },
  metricLabel: {
    fontSize: 12,
    fontWeight: "500",
    color: "#64748B",
    marginTop: 2,
    letterSpacing: -0.1,
  },

  // 4. Quick Action Banner
  addPropertyBanner: {
    backgroundColor: COLORS.primary,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 14,
    marginBottom: 16,
  },
  addBannerLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 10,
  },
  addBannerIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  addBannerTextWrap: {
    flex: 1,
    justifyContent: "center",
  },
  addBannerTitle: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: -0.2,
  },
  addBannerSub: {
    color: "#DBEAFE",
    fontSize: 11.5,
    marginTop: 2,
    lineHeight: 16,
  },
  addBannerArrowWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(255, 255, 255, 0.18)",
    justifyContent: "center",
    alignItems: "center",
    marginLeft: 4,
  },

  // 5. Minimal List Sections
  minimalSection: {
    marginBottom: 20,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
    paddingHorizontal: 2,
  },
  sectionHeaderWithSub: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.3,
  },
  sectionSubtitle: {
    fontSize: 12.5,
    fontWeight: "500",
    color: "#64748B",
    marginTop: 2,
    letterSpacing: -0.1,
  },
  sectionSubtitleAccent: {
    color: "#2563EB",
    fontWeight: "600",
  },
  viewAllRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  viewAllText: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.primary,
  },
  enquiriesList: {
    gap: 10,
  },
  enquiryCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  enquiryAvatarWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginRight: 14,
    backgroundColor: "#F1F5F9",
    borderWidth: 1.5,
    borderColor: "#EEF2F6",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  enquiryAvatar: {
    width: "100%",
    height: "100%",
    borderRadius: 22,
  },
  enquiryInfo: {
    flex: 1,
    marginRight: 10,
  },
  enquiryName: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.2,
    marginBottom: 5,
  },
  enquirySubRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  enquiryChip: {
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 6,
    maxWidth: "58%",
  },
  enquiryChipText: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#475569",
  },
  enquiryDot: {
    fontSize: 11,
    color: "#94A3B8",
    marginHorizontal: 6,
  },
  enquiryStatusText: {
    fontSize: 12,
    fontWeight: "500",
    color: "#64748B",
    flexShrink: 1,
  },
  enquiryCallBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#DBEAFE",
    justifyContent: "center",
    alignItems: "center",
  },
  areasCard: { padding: 14 },
  areaChips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  areaChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFF6FF",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  areaChipText: { fontSize: 12.5, fontWeight: "600", color: "#1E40AF" },
  areasEmpty: { fontSize: 13, color: "#64748B", lineHeight: 19 },
  areaBtnRow: { flexDirection: "row", gap: 10, marginTop: 14 },
  areaBtn: {
    flex: 1,
    height: 42,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  areaBtnPrimary: { backgroundColor: "#2563EB", borderColor: "#2563EB" },
  areaBtnText: { fontSize: 13.5, fontWeight: "600", color: "#0F172A" },
  areaBtnTextPrimary: { color: "#FFFFFF" },
  minimalListCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#EEF2F6",
    overflow: "hidden",
  },

  // Plan Details
  planStatusPill: {
    backgroundColor: "#F0FDF4",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  planStatusText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#16A34A",
  },
  planRowItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  planRowDivider: {
    height: 1,
    backgroundColor: "#F1F5F9",
    marginHorizontal: 16,
  },
  planKey: {
    fontSize: 13,
    color: "#64748B",
    fontWeight: "500",
  },
  planVal: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0F172A",
  },
  managePlanBtn: {
    marginHorizontal: 16,
    marginBottom: 16,
    marginTop: 8,
    height: 44,
    borderRadius: 100,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    justifyContent: "center",
    alignItems: "center",
  },
  managePlanBtnText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0F172A",
  },
  purchasedCountPill: {
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 10,
  },
  purchasedCountPillText: {
    fontSize: 11,
    fontWeight: "700",
    color: COLORS.primary,
  },
  purchasedCardPad: {
    padding: 16,
  },
  purchasedBigCount: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0F172A",
    marginBottom: 10,
  },
  purchasedPillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  purchasedPinPill: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#DBEAFE",
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  purchasedPinPillText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#1E40AF",
  },
  purchasedMoreText: {
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.primary,
    paddingHorizontal: 4,
  },
  purchasedCardFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  purchasedViewLink: {
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.primary,
  },
  purchasedEmptyTitle: {
    fontSize: 14.5,
    fontWeight: "700",
    color: "#0F172A",
  },
  purchasedEmptySub: {
    fontSize: 13,
    color: "#64748B",
    lineHeight: 19,
    marginTop: 4,
  },
  purchasedBtnRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
  },
  purchasedExploreBtn: {
    flex: 1,
    marginHorizontal: 0,
    marginBottom: 0,
    marginTop: 0,
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  purchasedExploreBtnText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  purchasedHistoryBtn: {
    flex: 1,
    marginHorizontal: 0,
    marginBottom: 0,
    marginTop: 0,
  },
});
