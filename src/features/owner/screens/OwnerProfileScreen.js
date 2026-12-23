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
  Building2,
  Users,
  Calendar,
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
  Sparkles,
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

export default function OwnerProfileScreen({ navigation, route }) {
  const isDealerMode = route?.params?.mode === "dealer";
  const {
    ownerProfile,
    subscription,
    ownerPlanStatus,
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
          </View>
        </View>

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
                style={[styles.managePlanBtn, { marginTop: 10 }]}
                onPress={refreshPlans}
                activeOpacity={0.8}
              >
                <Text style={styles.managePlanBtnText}>Retry</Text>
                <ChevronRight size={14} color={COLORS.primary} style={{ marginLeft: "auto" }} />
              </TouchableOpacity>
            </View>
          ) : (
            planSummary.cardOrder.map((cardKind, idx) => {
              const isDealerCard = cardKind === "dealer";
              const cardMargin = idx > 0 ? { marginTop: 12 } : null;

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
                        <View style={[styles.planActivePill, !d.isActive && styles.planInactivePill]}>
                          <Text style={[styles.planActivePillText, !d.isActive && styles.planInactivePillText]}>
                            {d.badgeText}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.dealerLocationsCount}>{d.summary.countLabel}</Text>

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

                      <View style={styles.planExpiryRow}>
                        <Text style={styles.planExpiryLabel}>Expiry Date:</Text>
                        <Text style={styles.planExpiryVal}>{d.expiryDateLabel}</Text>
                      </View>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.managePlanBtn}
                      onPress={openDealerPlans}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                    >
                      <Sparkles size={14} color={COLORS.primary} style={{ marginRight: 6 }} />
                      <Text style={styles.managePlanBtnText}>Manage Plan</Text>
                      <ChevronRight size={14} color={COLORS.primary} style={{ marginLeft: "auto" }} />
                    </TouchableOpacity>

                    {planSummary.showExploreOwner && (
                      <TouchableOpacity
                        style={styles.crossSellCard}
                        onPress={openOwnerPlans}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel={CROSS_SELL_COPY.exploreOwner.cta}
                      >
                        <User size={14} color={COLORS.primary} style={styles.crossSellIcon} />
                        <View style={styles.crossSellBody}>
                          <Text style={styles.crossSellTitle}>{CROSS_SELL_COPY.exploreOwner.title}</Text>
                          <Text style={styles.crossSellSub}>{CROSS_SELL_COPY.exploreOwner.subtitle}</Text>
                          <View style={styles.crossSellCtaRow}>
                            <Text style={styles.managePlanBtnText}>{CROSS_SELL_COPY.exploreOwner.cta}</Text>
                            <ChevronRight size={14} color={COLORS.primary} />
                          </View>
                        </View>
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
                            : `${planUsed}/${planLimit} Listings${planLimit - planUsed > 0 ? ` · ${planLimit - planUsed} remaining` : ""}`}
                        </Text>
                      </View>

                      <View style={[styles.planActivePill, !o.isActive && styles.planInactivePill]}>
                        <Text style={[styles.planActivePillText, !o.isActive && styles.planInactivePillText]}>
                          {o.badgeText}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.planExpiryRow}>
                      <Text style={styles.planExpiryLabel}>Expiry Date:</Text>
                      <Text style={styles.planExpiryVal}>{o.expiryDateLabel}</Text>
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.managePlanBtn}
                    onPress={openOwnerPlans}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                  >
                    <Sparkles size={14} color={COLORS.primary} style={{ marginRight: 6 }} />
                    <Text style={styles.managePlanBtnText}>Manage Plan</Text>
                    <ChevronRight size={14} color={COLORS.primary} style={{ marginLeft: "auto" }} />
                  </TouchableOpacity>

                  {planSummary.showExploreDealer && (
                    <TouchableOpacity
                      style={styles.crossSellCard}
                      onPress={openDealerPlans}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={CROSS_SELL_COPY.exploreDealer.cta}
                    >
                      <Building2 size={14} color={COLORS.primary} style={styles.crossSellIcon} />
                      <View style={styles.crossSellBody}>
                        <Text style={styles.crossSellTitle}>{CROSS_SELL_COPY.exploreDealer.title}</Text>
                        <Text style={styles.crossSellSub}>{CROSS_SELL_COPY.exploreDealer.subtitle}</Text>
                        <View style={styles.crossSellCtaRow}>
                          <Text style={styles.managePlanBtnText}>{CROSS_SELL_COPY.exploreDealer.cta}</Text>
                          <ChevronRight size={14} color={COLORS.primary} />
                        </View>
                      </View>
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

        {/* 2. MY ACTIVITY */}
        <View style={styles.menuGroup}>
          <Text style={styles.groupHeading}>MY ACTIVITY</Text>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => {
              if (isDealerMode) navigation.navigate("AreaProperties");
              else navigation.navigate("Properties");
            }}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <Building2 size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>{isDealerMode ? "Available Properties" : "My Properties"}</Text>
            </View>
            <View style={styles.badgeRow}>
              <ChevronRight size={16} color="#94A3B8" />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, isDealerMode && { borderBottomWidth: 0 }]}
            onPress={() => navigation.navigate("Leads")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <Users size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>My Leads</Text>
            </View>
            <View style={styles.badgeRow}>
              <ChevronRight size={16} color="#94A3B8" />
            </View>
          </TouchableOpacity>

          {!isDealerMode && (
            <TouchableOpacity
              style={[styles.menuRow, { borderBottomWidth: 0 }]}
              onPress={() => navigation.navigate("OwnerVisits")}
              activeOpacity={0.7}
            >
              <View style={styles.menuLeft}>
                <Calendar size={18} color="#334155" style={styles.menuIcon} />
                <Text style={styles.menuLabel}>Site Visits</Text>
              </View>
              <View style={styles.badgeRow}>
                <ChevronRight size={16} color="#94A3B8" />
              </View>
            </TouchableOpacity>
          )}
        </View>

        {/* 3. SUBSCRIPTION */}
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

        {/* 4. SETTINGS & ACCOUNT */}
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
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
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
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
  },
  planLimitSub: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 2,
  },
  dealerLocationsCount: {
    fontSize: 13.5,
    fontWeight: "700",
    color: "#0F172A",
    marginTop: 8,
  },
  dealerPillsWrap: {
    marginTop: 8,
  },
  planActivePill: {
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    flexShrink: 0,
  },
  planActivePillText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#166534",
  },
  planInactivePill: {
    backgroundColor: "#FEE2E2",
  },
  planInactivePillText: {
    color: "#991B1B",
  },
  planExpiryRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 10,
    marginBottom: 10,
  },
  planExpiryLabel: {
    fontSize: 12,
    color: "#64748B",
    marginRight: 6,
  },
  planExpiryVal: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#0F172A",
  },
  managePlanBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#DBEAFE",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  managePlanBtnText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: COLORS.primary,
  },
  crossSellCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#DBEAFE",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 8,
  },
  crossSellIcon: {
    marginRight: 8,
    marginTop: 2,
  },
  crossSellBody: {
    flex: 1,
    minWidth: 0,
  },
  crossSellTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#1E40AF",
  },
  crossSellSub: {
    fontSize: 12,
    color: "#475569",
    lineHeight: 17,
    marginTop: 2,
  },
  crossSellCtaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 6,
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
