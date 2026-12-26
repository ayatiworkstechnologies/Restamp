import React, { useCallback, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { ScrollView } from "../../../shared/components/KeyboardSafe.js";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  User,
  ShieldCheck,
  MapPin,
  Crown,
  CreditCard,
  FileText,
  Bell,
  Mail,
  Globe,
  HelpCircle,
  FileCheck,
  Lock,
  ChevronRight,
  LogOut,
  Repeat,
  ArrowRight,
  Search,
  Pencil,
  Trash2,
} from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import InitialsAvatar from "../../../shared/components/InitialsAvatar.js";
import { useOwner } from "../context/OwnerContext.js";
import { usePublishedOwnerPlans } from "../hooks/usePublishedOwnerPlans.js";
import { formatActiveOwnerPlanMessage } from "../../../shared/api/ownerPlans.js";
import { DEALER_PLANS_LIST } from "../../dealer/data/dealerPlans.js";
import DealerPinPillsRow from "../../dealer/components/DealerPinPillsRow.js";
import { resolveProfilePlansAndCrossSell, CROSS_SELL_COPY } from "../utils/profilePlans.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import ConfirmationModal from "../components/ConfirmationModal.js";
import EditProfileModal from "../../../shared/components/EditProfileModal.js";
import DeleteAccountModal from "../../../shared/components/DeleteAccountModal.js";
import { useEmailStatus } from "../../../shared/data/useEmailStatus.js";
import { emailHeaderText } from "../../../shared/data/emailCore.js";
import LocationCaptureModal from "../../location/LocationCaptureModal.js";
import { formatShortUserLocation } from "../../../shared/api/userLocation.js";

// "Email & notifications" and "Language" rows are hidden for now; set to true to
// show them. Email stays reachable from Personal Information.
const SHOW_EMAIL_AND_LANGUAGE = false;
// "Explore Dealer Plan" row in My Plan is hidden for now; set to true to show it.
const SHOW_DEALER_PLAN_OFFER = false;

// " · Expires 12 Jan 2027", or nothing when the plan has no date.
const planExpiryText = ({ isActive, expiryDateLabel }) =>
  expiryDateLabel && expiryDateLabel !== "—"
    ? ` · ${isActive ? "Expires" : "Expired"} ${expiryDateLabel}`
    : "";

export default function OwnerProfileScreen({ navigation, route }) {
  const isDealerMode = route?.params?.mode === "dealer";
  const auth = useAuth();
  const authUser = auth?.user || null;
  const {
    ownerProfile,
    subscription,
    ownerPlanStatus,
    buyerSubscription,
    buyerPlanStatus,
    buyerCredits,
    dealerSubscription,
    dealerPlanStatus,
    dealerPurchased,
    dealerPurchasedStatus,
    hasOwnerPlan,
    canPurchaseOwnerPlan,
    remainingOwnerCredits,
    refreshPlans,
  } = useOwner();

  useFocusEffect(
    useCallback(() => {
      refreshPlans?.();
    }, [refreshPlans])
  );

  const planSummary = useMemo(
    () =>
      resolveProfilePlansAndCrossSell({
        subscription,
        dealerSubscription,
        purchasedData: dealerPurchased,
        ownerStatus: ownerPlanStatus,
        dealerStatus: dealerPlanStatus,
        purchasedStatus: dealerPurchasedStatus,
        isDealerMode,
      }),
    [
      subscription,
      dealerSubscription,
      dealerPurchased,
      ownerPlanStatus,
      dealerPlanStatus,
      dealerPurchasedStatus,
      isDealerMode,
    ]
  );

  const plan = isDealerMode ? dealerSubscription : subscription;
  const planLimit = subscription?.listingLimit === Infinity ? null : subscription?.listingLimit;
  const planUsed = subscription?.usedListings || 0;
  const openDealerPlans = () =>
    navigation.navigate("RolePlans", { lockedTab: "dealer" });
  const openOwnerPlans = () =>
    navigation.navigate("RolePlans", { lockedTab: "owner" });
  const openDealerDetails = () =>
    navigation.navigate("DealerPurchasedLocations");
  const { plans: publishedOwnerPlans } = usePublishedOwnerPlans();
  const [showLocationModal, setShowLocationModal] = useState(false);
  const handleManagePlan = () => (isDealerMode ? openDealerPlans() : openOwnerPlans());
  // Renew: an exhausted/expired plan goes straight to checkout for the same
  // plan; with posting credits still remaining, explain the restriction first.
  const handleRenewPlan = () => {
    // Dealer plans are bought per pincode: renew by picking pincodes again.
    if (isDealerMode) {
      openDealerPlans();
      return;
    }
    if (hasOwnerPlan && !canPurchaseOwnerPlan) {
      setShowActivePlanModal(true);
      return;
    }
    const current = plan?.hasPurchased
      ? publishedOwnerPlans.find(
          (p) => (plan.plan_code && p.code === plan.plan_code) || p.id === plan.id
        )
      : null;
    if (!current) {
      handleManagePlan();
      return;
    }
    navigation.navigate("OwnerPlanConfirm", {
      plan: {
        id: current.id,
        code: current.code,
        ...(isDealerMode ? { kind: "dealer" } : {}),
        name: current.name,
        price: current.price,
        originalPrice: current.originalPrice,
        priceNumeric:
          current.priceNumeric ?? (parseInt(String(current.price).replace(/[^0-9]/g, ""), 10) || 0),
        validity: current.validity,
        listingLimit: current.listingLimit,
        features: current.features,
        renewal: true,
      },
    });
  };
  const { logout, savedLocation, saveUserLocation, removeUserLocation } = useAuth();
  // Server email state for the header (same hook as the buyer profile).
  const { status: emailStatus } = useEmailStatus();
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [showActivePlanModal, setShowActivePlanModal] = useState(false);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);

  // Shared Edit Profile modal (PATCH /users/me for name + verified EmailSettings link).
  const [nameEditorOpen, setNameEditorOpen] = useState(false);

  const openNameEditor = () => {
    setNameEditorOpen(true);
  };

  const handleLogout = async () => {
    setShowLogoutModal(false);
    if (logout) {
      await logout();
    }
    // Sign-out drops the whole stack on the logged-out auth entry route, so
    // no owner screen (and no previous owner's data) stays reachable and
    // Back cannot return to one.
    try {
      navigation.reset({
        index: 0,
        routes: [{ name: "Login" }],
      });
    } catch {
      // The navigator may not be mounted; AuthContext already reset it.
    }
    Alert.alert("Logged Out", "You have been signed out of your owner account.");
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "left", "right"]}>
      <StatusBar barStyle="dark-content" backgroundColor="#F4F5F7" />


      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* PROFILE HEADER (identity comes from the authenticated user) */}
        <View style={styles.profileHeaderCard}>
          <InitialsAvatar
            name={ownerProfile.name}
            uri={ownerProfile.avatar}
            style={styles.avatar}
            iconSize={24}
          />

          <View style={styles.profileInfo}>
            <TouchableOpacity
              style={styles.nameRow}
              onPress={openNameEditor}
              activeOpacity={0.7}
            >
              <Text style={styles.ownerName}>{ownerProfile.name}</Text>
            </TouchableOpacity>

            <Text style={styles.phoneText}>{ownerProfile.phone || "Phone not provided"}</Text>
            <Text style={styles.emailText}>{emailHeaderText(emailStatus, "Email not provided")}</Text>

            {!isDealerMode ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                {(Array.isArray(authUser?.available_roles) && authUser.available_roles.includes("BUYER")) || authUser?.role === "BUYER" ? (
                  <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#DCFCE7", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 }}>
                    <ShieldCheck size={12} color="#16A34A" style={{ marginRight: 4 }} />
                    <Text style={{ fontSize: 11, fontWeight: "700", color: "#16A34A" }}>Buyer</Text>
                  </View>
                ) : null}
                {(Array.isArray(authUser?.available_roles) && authUser.available_roles.includes("OWNER")) || authUser?.role === "OWNER" ? (
                  <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#EFF6FF", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 }}>
                    <ShieldCheck size={12} color="#2563EB" style={{ marginRight: 4 }} />
                    <Text style={{ fontSize: 11, fontWeight: "700", color: "#2563EB" }}>Owner</Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>

        {/* BUYER PLAN SUMMARY (shown alongside Owner Plan in Owner mode) */}
        {!isDealerMode ? (() => {
          const buyerActive = Boolean(buyerSubscription?.active || buyerCredits);
          const buyerName =
            buyerSubscription?.plan_name ||
            buyerCredits?.legacy_plan?.plan_name ||
            (buyerPlanStatus === "loading" ? "Loading..." : "No active plan");
          const bRem = buyerCredits
            ? buyerCredits.total_credits_remaining ??
              ((buyerCredits.free_unlocks_remaining ?? 0) + (buyerCredits.credit_balance ?? 0))
            : null;
          return (
            <View style={styles.menuGroup}>
              <Text style={styles.groupHeading}>BUYER PLAN</Text>
              <View style={styles.planCardItem}>
                <TouchableOpacity
                  style={styles.planSummaryTouchable}
                  onPress={() => navigation.navigate("BuyerPlans")}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                >
                  <View style={styles.planCardTop}>
                    <View style={styles.planTitleCol}>
                      <Text style={styles.planTitleText}>{buyerName}</Text>
                      <Text style={styles.planLimitSub}>
                        {typeof bRem === "number"
                          ? `${bRem} ${bRem === 1 ? "contact credit" : "contact credits"} remaining`
                          : buyerPlanStatus === "loading"
                          ? "Checking Buyer credits..."
                          : "Contact credits"}
                      </Text>
                    </View>
                    <Text style={[styles.planActivePillText, !buyerActive && styles.planInactivePillText]}>
                      {buyerPlanStatus === "loading" ? "Loading" : buyerActive ? "Active" : "Inactive"}
                    </Text>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.managePlanBtn}
                  onPress={() => navigation.navigate("PaymentHistory", { kind: "buyer", view: "history" })}
                  activeOpacity={0.8}
                >
                  <Text style={styles.planRowText}>Buyer Payment History</Text>
                  <ChevronRight size={16} color="#94A3B8" />
                </TouchableOpacity>
              </View>
            </View>
          );
        })() : null}

        {/* MY PLAN */}
        <View style={styles.menuGroup}>
          <Text style={styles.groupHeading}>MY PLAN</Text>

          {planSummary.isLoading ? (
            <View style={[styles.planCardItem, styles.planStatusFeedbackBox]}>
              <ActivityIndicator size="small" color={COLORS.primary} />
              <Text style={styles.planStatusFeedbackText}>Loading your subscription details...</Text>
            </View>
          ) : planSummary.hasError ? (
            <View style={styles.planCardItem}>
              <Text style={styles.planTitleText}>Could not verify plan status</Text>
              <Text style={styles.planLimitSub}>
                Please check your connection and try again to see your active plans.
              </Text>
              <TouchableOpacity
                style={[styles.managePlanBtn, { marginTop: 14 }]}
                onPress={refreshPlans}
                activeOpacity={0.8}
              >
                <Text style={[styles.planRowText, styles.planRowLink]}>Retry</Text>
                <ChevronRight size={16} color={COLORS.primary} />
              </TouchableOpacity>
            </View>
          ) : (
            planSummary.cardOrder.map((cardKind, idx) => {
              const isDealerCard = cardKind === "dealer";
              const cardMargin = idx > 0 ? styles.planCardDivider : null;

              if (isDealerCard) {
                const d = planSummary.dealer;
                return (
                  <View key="plan-card-dealer" style={[styles.planCardItem, cardMargin]}>
                    <TouchableOpacity
                      style={styles.planSummaryTouchable}
                      onPress={d.isActive || d.isExpired ? openDealerDetails : openDealerPlans}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={`Dealer Plan card, ${d.planTitle}, ${d.summary.countLabel}`}
                    >
                      <View style={styles.planCardTop}>
                        <View style={styles.planTitleCol}>
                          <Text style={styles.planTitleText}>{d.planTitle}</Text>
                        </View>
                        <Text style={[styles.planActivePillText, !d.isActive && styles.planInactivePillText]}>
                          {d.badgeText}
                        </Text>
                      </View>

                      <Text style={styles.planLimitSub}>
                        {d.summary.countLabel}
                        {planExpiryText(d)}
                      </Text>

                      {!d.summary.isEmpty ? (
                        <DealerPinPillsRow
                          locations={d.summary.previewLocations}
                          totalCount={d.summary.activeCount}
                          style={styles.dealerPillsWrap}
                        />
                      ) : d.isExpired && d.expiredCount > 0 ? (
                        <Text style={styles.planLimitSub}>
                          {d.expiredCount} expired location subscription{d.expiredCount === 1 ? "" : "s"}
                        </Text>
                      ) : null}
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.managePlanBtn}
                      onPress={openDealerPlans}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                    >
                      <Text style={styles.planRowText}>Manage Plan</Text>
                      <ChevronRight size={16} color="#94A3B8" />
                    </TouchableOpacity>

                    {planSummary.showExploreOwner && (
                      <TouchableOpacity
                        style={styles.managePlanBtn}
                        onPress={openOwnerPlans}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel={CROSS_SELL_COPY.exploreOwner.cta}
                      >
                        <Text style={[styles.planRowText, styles.planRowLink]}>
                          {CROSS_SELL_COPY.exploreOwner.cta.replace(" →", "")}
                        </Text>
                        <ChevronRight size={16} color={COLORS.primary} />
                      </TouchableOpacity>
                    )}
                  </View>
                );
              }

              const o = planSummary.owner;
              return (
                <View key="plan-card-owner" style={[styles.planCardItem, cardMargin]}>
                  <TouchableOpacity
                    style={styles.planSummaryTouchable}
                    onPress={openOwnerPlans}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={`Owner Plan card, ${o.planTitle}`}
                  >
                    <View style={styles.planCardTop}>
                      <View style={styles.planTitleCol}>
                        <Text style={styles.planTitleText}>{o.planTitle}</Text>
                        <Text style={styles.planLimitSub}>
                          {planLimit == null
                            ? `${planUsed} Listings · Unlimited`
                            : (() => {
                                const rem =
                                  typeof subscription?.listingsRemaining === "number"
                                    ? Math.max(0, subscription.listingsRemaining)
                                    : Math.max(0, planLimit - planUsed);
                                return `${planUsed}/${planLimit} Listings${rem > 0 ? ` · ${rem} remaining` : ""}`;
                              })()}
                          {planExpiryText(o)}
                        </Text>
                      </View>

                      <Text style={[styles.planActivePillText, !o.isActive && styles.planInactivePillText]}>
                        {o.badgeText}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.managePlanBtn}
                    onPress={openOwnerPlans}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                  >
                    <Text style={styles.planRowText}>Manage Plan</Text>
                    <ChevronRight size={16} color="#94A3B8" />
                  </TouchableOpacity>

                  {SHOW_DEALER_PLAN_OFFER && planSummary.showExploreDealer && (
                    <TouchableOpacity
                      style={styles.managePlanBtn}
                      onPress={openDealerPlans}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={CROSS_SELL_COPY.exploreDealer.cta}
                    >
                      <Text style={[styles.planRowText, styles.planRowLink]}>
                        {CROSS_SELL_COPY.exploreDealer.cta.replace(" →", "")}
                      </Text>
                      <ChevronRight size={16} color={COLORS.primary} />
                    </TouchableOpacity>
                  )}
                </View>
              );
            })
          )}
        </View>

        {/* 1. ACCOUNT */}
        <View style={styles.menuGroup}>
          <Text style={styles.groupHeading}>ACCOUNT</Text>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomWidth: 0 }]}
            onPress={openNameEditor}
            accessibilityLabel="Edit personal information"
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <User size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Personal Information</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>
        </View>

        {/* 2. SUBSCRIPTION */}
        <View style={styles.menuGroup}>
          <Text style={styles.groupHeading}>SUBSCRIPTION</Text>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={handleRenewPlan}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <Repeat size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Renew Plan</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => navigation.navigate("PaymentHistory", { kind: isDealerMode ? "dealer" : "owner", view: "history" })}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <CreditCard size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Payment History</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomWidth: 0 }]}
            onPress={() => navigation.navigate("PaymentHistory", { kind: isDealerMode ? "dealer" : "owner", view: "invoices" })}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <FileText size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Invoices</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>
        </View>

        {/* 3. SETTINGS & ACCOUNT */}
        <View style={styles.menuGroup}>
          <Text style={styles.groupHeading}>SETTINGS & ACCOUNT</Text>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => navigation.navigate("SwitchAccount")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <User size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Switch Account</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => setShowLocationModal(true)}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <MapPin size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Saved Location</Text>
            </View>
            <View style={styles.badgeRow}>
              <Text style={styles.langText} numberOfLines={1}>
                {formatShortUserLocation(savedLocation) || "Set Location"}
              </Text>
              <ChevronRight size={16} color="#94A3B8" />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => navigation.navigate("Notifications")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <Bell size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Notifications</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>

          {SHOW_EMAIL_AND_LANGUAGE && (
            <>
              <TouchableOpacity
                style={styles.menuRow}
                onPress={() => navigation.navigate("EmailSettings")}
                activeOpacity={0.7}
              >
                <View style={styles.menuLeft}>
                  <Mail size={18} color="#334155" style={styles.menuIcon} />
                  <Text style={styles.menuLabel}>Email & notifications</Text>
                </View>
                <ChevronRight size={16} color="#94A3B8" />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuRow}
                onPress={() => Alert.alert("Language", "Selected: English (India)")}
                activeOpacity={0.7}
              >
                <View style={styles.menuLeft}>
                  <Globe size={18} color="#334155" style={styles.menuIcon} />
                  <Text style={styles.menuLabel}>Language</Text>
                </View>
                <View style={styles.badgeRow}>
                  <Text style={styles.langText}>English</Text>
                  <ChevronRight size={16} color="#94A3B8" />
                </View>
              </TouchableOpacity>
            </>
          )}

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => Alert.alert("Help & Support", "Email: support@restamp.in\nPhone: 1800-RESTAMP")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <HelpCircle size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Help & Support</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => Alert.alert("Terms & Conditions", "RESTAMP Property Owner terms of service.")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <FileCheck size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Terms & Conditions</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => Alert.alert("Privacy Policy", "RESTAMP user privacy and data security policy.")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <Lock size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Privacy Policy</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomWidth: 0 }]}
            onPress={() => setShowDeleteAccountModal(true)}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <Trash2 size={18} color={COLORS.danger} style={styles.menuIcon} />
              <Text style={[styles.menuLabel, { color: COLORS.danger }]}>Delete Account</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>
        </View>

        {/* LOGOUT */}
        <TouchableOpacity
          style={styles.logoutBtn}
          onPress={() => setShowLogoutModal(true)}
          activeOpacity={0.8}
        >
          <LogOut size={18} color={COLORS.danger} style={{ marginRight: 8 }} />
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>

        <View style={{ height: 32 }} />
      </ScrollView>

      {/* Name editor */}
      {/* Shared Edit Profile Modal (Owner & Dealer) */}
      <EditProfileModal
        visible={nameEditorOpen}
        onClose={() => setNameEditorOpen(false)}
        emailStatus={emailStatus}
        currentName={ownerProfile.name}
        phone={ownerProfile.phone}
        onManageEmail={() => {
          setNameEditorOpen(false);
          navigation.navigate("EmailSettings");
        }}
      />

      {/* Confirmation Modal before Logout as required */}
      <ConfirmationModal
        visible={showLogoutModal}
        title="Sign Out"
        message="Are you sure you want to sign out from your RESTAMP Owner account?"
        icon={LogOut}
        confirmText="Logout"
        cancelText="Cancel"
        variant="danger"
        onConfirm={handleLogout}
        onCancel={() => setShowLogoutModal(false)}
      />

      <ConfirmationModal
        visible={showActivePlanModal}
        title="Active Plan"
        message={formatActiveOwnerPlanMessage(remainingOwnerCredits)}
        icon={Crown}
        confirmText="Got it"
        cancelText={null}
        onConfirm={() => setShowActivePlanModal(false)}
        onCancel={() => setShowActivePlanModal(false)}
      />

      <DeleteAccountModal
        visible={showDeleteAccountModal}
        onClose={() => setShowDeleteAccountModal(false)}
        emailStatus={emailStatus}
        onManageEmail={() => {
          setShowDeleteAccountModal(false);
          navigation.navigate("EmailSettings");
        }}
      />

      <LocationCaptureModal
        visible={showLocationModal}
        initialLocation={savedLocation}
        onClose={() => setShowLocationModal(false)}
        onSave={async (payload) => {
          await saveUserLocation(payload);
        }}
        onRemove={async () => {
          await removeUserLocation();
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  planCardItem: {
    paddingTop: 12,
  },
  planCardDivider: {
    borderTopWidth: 1,
    borderTopColor: "#F0F1F3",
    paddingTop: 16,
  },
  planStatusFeedbackBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 16,
  },
  planStatusFeedbackText: {
    fontSize: 13,
    color: "#64748B",
    fontWeight: "500",
  },
  planSummaryTouchable: {
    width: "100%",
    paddingBottom: 14,
  },
  planCardTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  planTitleCol: {
    flex: 1,
    minWidth: 0,
  },
  planTitleText: {
    fontSize: 15.5,
    fontWeight: "600",
    color: "#1F2937",
  },
  planLimitSub: {
    fontSize: 13,
    color: "#6B7280",
    marginTop: 3,
    lineHeight: 18,
  },
  dealerPillsWrap: {
    marginTop: 10,
  },
  // Status is plain coloured text, no pill background.
  planActivePillText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#16A34A",
    lineHeight: 20,
  },
  planInactivePillText: {
    color: "#DC2626",
  },
  managePlanBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: "#F0F1F3",
    paddingVertical: 14,
  },
  planRowText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#1F2937",
  },
  planRowLink: {
    color: COLORS.primary,
  },
  nameModalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  nameModalCard: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 20,
  },
  nameModalTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: COLORS.textPrimary,
    marginBottom: 14,
  },
  nameModalLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.muted,
    marginBottom: 6,
    marginTop: 10,
  },
  nameModalInputLocked: {
    backgroundColor: COLORS.pillGray,
    color: COLORS.muted,
  },
  nameModalHint: {
    fontSize: 11,
    color: COLORS.lightText,
    marginTop: 4,
  },
  nameModalInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  nameModalError: {
    marginTop: 8,
    fontSize: 13,
    color: COLORS.danger,
  },
  nameModalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    marginTop: 18,
  },
  nameModalCancel: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    marginRight: 8,
  },
  nameModalCancelText: {
    fontSize: 15,
    fontWeight: "600",
    color: COLORS.textSecondary,
  },
  nameModalSave: {
    minWidth: 88,
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
  },
  nameModalSaveText: {
    fontSize: 15,
    fontWeight: "700",
    color: COLORS.white,
  },
  safeArea: { flex: 1, backgroundColor: "#F4F5F7" },
  screenHeader: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  screenHeaderTitle: {
    fontSize: 22,
    fontWeight: "500",
    color: COLORS.textDark,
    letterSpacing: -0.3,
  },
  container: { flex: 1, backgroundColor: "#F4F5F7" },
  scrollContent: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 32 },
  profileHeaderCard: { flexDirection: "row", alignItems: "center", backgroundColor: "#FFFFFF", borderRadius: 28, paddingVertical: 16, paddingHorizontal: 18, marginBottom: 16 },
  avatar: { width: 54, height: 54, borderRadius: 27, marginRight: 14, backgroundColor: "#F1F5F9" },
  profileInfo: {
    flex: 1,
    justifyContent: "center",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  ownerName: { fontSize: 17, fontWeight: "600", color: "#111827", letterSpacing: -0.2 },
  pencilIcon: {
    marginLeft: 8,
  },
  phoneText: { fontSize: 13, color: "#6B7280", marginTop: 3, fontWeight: "400" },
  emailText: { fontSize: 13, color: "#6B7280", marginTop: 1, fontWeight: "400" },
  verifiedBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F0FDF4",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    alignSelf: "flex-start",
    marginTop: 6,
  },
  verifiedBadgeText: {
    fontSize: 10,
    fontWeight: "500",
    color: "#16A34A",
  },
  modeSwitchBanner: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#1F1F22", borderRadius: 28, paddingVertical: 18, paddingHorizontal: 18, marginBottom: 16 },
  modeSwitchLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 12,
  },
  modeSwitchIconWrap: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.08)", justifyContent: "center", alignItems: "center", marginRight: 12 },
  modeSwitchTitle: { fontSize: 16, fontWeight: "700", color: "#FFFFFF" },
  modeSwitchSub: { fontSize: 12.5, color: "rgba(255,255,255,0.7)", marginTop: 4, lineHeight: 18, fontWeight: "400" },
  modeSwitchArrow: { paddingHorizontal: 14, height: 36, borderRadius: 18, borderWidth: 1, borderColor: "rgba(255,255,255,0.35)", backgroundColor: "rgba(255,255,255,0.08)", justifyContent: "center", alignItems: "center" },
  menuGroup: { backgroundColor: "#FFFFFF", borderRadius: 28, paddingHorizontal: 20, paddingVertical: 6, marginBottom: 16 },
  groupHeading: { fontSize: 11, fontWeight: "600", color: "#9CA3AF", letterSpacing: 0.8, marginTop: 12, marginBottom: 2 },
  menuRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 18, borderBottomWidth: 1, borderBottomColor: "#F0F1F3" },
  menuLeft: {
    flexDirection: "row",
    alignItems: "center",
  },
  menuIcon: { marginRight: 14 },
  menuLabel: { fontSize: 15.5, fontWeight: "500", color: "#1F2937" },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  planBadge: {
    fontSize: 12,
    fontWeight: "500",
    color: "#2563EB",
    marginRight: 6,
  },
  langText: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginRight: 6,
    fontWeight: "400",
  },
  logoutBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF", borderRadius: 28, height: 56, marginTop: 4 },
  logoutText: {
    fontSize: 14,
    fontWeight: "500",
    color: COLORS.danger,
  },
});
