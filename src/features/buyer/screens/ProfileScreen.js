import React, { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  TouchableOpacity,
  Alert,
  Platform,
} from "react-native";
import { ScrollView } from "../../../shared/components/KeyboardSafe.js";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  User,
  ShieldCheck,
  MapPin,
  Building2,
  Bell,
  Mail,
  Globe,
  HelpCircle,
  FileCheck,
  Lock,
  ChevronRight,
  LogOut,
  ArrowRight,
  X,
  Check,
  Crown,
  CreditCard,
  FileText,
  Briefcase,
  Calendar,
  Sparkles,
  Pencil,
  Trash2,
} from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import InitialsAvatar from "../../../shared/components/InitialsAvatar.js";
import Svg, { Defs, LinearGradient as SvgLinearGradient, RadialGradient, Stop, Rect } from "react-native-svg";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { useOwner } from "../../owner/context/OwnerContext.js";
import { useAgent } from "../../dealerArea/context/DealerAreaContext.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import { getAuthTokenSync } from "../../../shared/api/client.js";
import { enterDealerFlow, enterOwnerFlow } from "../../../shared/api/users.js";
import { useRequireAuth } from "../../auth/useRequireAuth.js";
import { BUYER_PLANS_ROUTE } from "../../../shared/api/buyerPlans.js";
import { fetchContactCredits } from "../../../shared/api/contact.js";
import { linkGoogleAccount } from "../../auth/api/auth.js";
// No ".js" extension so Metro picks GoogleSignInButton.web.js on web.
import GoogleSignInButton from "../../auth/components/GoogleSignInButton";
import ConfirmationModal from "../../owner/components/ConfirmationModal.js";
import EditProfileModal from "../../../shared/components/EditProfileModal.js";
import DeleteAccountModal from "../../../shared/components/DeleteAccountModal.js";
import { AGENT_MODULE_ENABLED, AGENT_ROLE_VISIBLE, DEALER_ENABLED } from "../../../shared/constants/features.js";
import { useEmailStatus } from "../../../shared/data/useEmailStatus.js";
import { emailHeaderText } from "../../../shared/data/emailCore.js";
import LocationCaptureModal from "../../location/LocationCaptureModal.js";
import { formatShortUserLocation } from "../../../shared/api/userLocation.js";

// "Email & notifications" and "Language" rows are hidden for now; set to true to
// show them. Email stays reachable from Personal Information.
const SHOW_EMAIL_AND_LANGUAGE = false;

export default function ProfileScreen({ navigation }) {
  const nav = useNavigation() || navigation;
  const {
    subscription,
    ownerPlanStatus,
    hasOwnerPlan: hasActiveOwnerPlan,
    remainingOwnerCredits,
    buyerSubscription,
    buyerCredits,
    refreshPlans,
  } = useOwner();
  const { agentPlan, hasActivePlan, selectedLocalities } = useAgent();
  const { user: authUser, logout, refreshMe, savedLocation, saveUserLocation, removeUserLocation } = useAuth();
  const [showLocationModal, setShowLocationModal] = useState(false);
  const { status: emailStatus } = useEmailStatus();
  const authForOwnerEntry = { user: authUser, refreshMe };
  const [switchingOwner, setSwitchingOwner] = useState(false);
  // Owner entry is protected (Change 2): guests log in first, then resume.
  const requireAuth = useRequireAuth(nav);

  const hasOwnerPlan = Boolean(
    subscription?.hasPurchased ||
    subscription?.planName ||
    authUser?.role === "OWNER"
  );
  const hasAgentPlan =
    AGENT_MODULE_ENABLED &&
    AGENT_ROLE_VISIBLE &&
    Boolean(
      hasActivePlan &&
      (agentPlan?.hasPurchased ||
        agentPlan?.name ||
        authUser?.role === "BROKER" ||
        authUser?.role === "AGENT")
    );

  const handleSwitchToAgent = () => {
    if (!DEALER_ENABLED || !AGENT_MODULE_ENABLED) return;
    enterDealerFlow(nav, authForOwnerEntry, "Dashboard");
  };

  const handleManageOwnerPlan = () => {
    nav.navigate("OwnerPlans");
  };

  const handleManageAgentPlan = () => {
    if (!DEALER_ENABLED || !AGENT_MODULE_ENABLED) return;
    nav.navigate("AgentLocationSelect", {
      selectedLocalities,
      plan: agentPlan,
    });
  };

  const handleExploreAgentPlans = () => {
    if (!DEALER_ENABLED || !AGENT_MODULE_ENABLED) return;
    nav.navigate("AgentPlanConfirm");
  };

  // Live role + contact credits, refreshed whenever Profile gains focus.
  // Buyer endpoints (contact credits) are only called while the account
  // holds the BUYER role — otherwise they would 403. Everyone else keeps the
  // existing local behavior. The role comes from the backend (never the
  // stale JWT claim) so the badge below always reflects the live role.
  const [authed, setAuthed] = useState(false);
  // Contact credits balance (3 lifetime free + purchased balance; never expires).
  const [contactCredits, setContactCredits] = useState(null);
  const isBuyerRole = authUser?.role === "BUYER";
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const token = !!getAuthTokenSync();
      setAuthed(token);
      if (!token) {
        return undefined;
      }
      refreshMe().catch(() => {});
      refreshPlans?.();
      if (isBuyerRole) {
        fetchContactCredits().then(
          (cc) => {
            if (!cancelled) setContactCredits(cc || null);
          },
          () => {}
        );
      } else if (!cancelled) {
        setContactCredits(null);
      }
      return () => {
        cancelled = true;
      };
    }, [refreshMe, refreshPlans, isBuyerRole])
  );

  const [userProfile, setUserProfile] = useState({
    // Identity comes from the authenticated user only. A logged-out visitor
    // has no identity: the fields stay empty instead of showing another
    // (mock) person's name, phone or email.
    name: authUser?.name || "",
    phone: authUser?.phone || "",
    email: authUser?.email || "",
    avatar: authUser?.avatar || null,
    verified: !!authUser?.verified,
  });

  const [isEditing, setIsEditing] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);

  // Google account linking (web-only GIS button; phone session JWT is sent
  // automatically by the API client — the user_id is never chosen client-side).
  const googleLinked = (authUser?.providers || []).includes("google");
  const [showGoogleLink, setShowGoogleLink] = useState(false);
  const [linkingGoogle, setLinkingGoogle] = useState(false);

  const handleGoogleLinkCredential = async (idToken) => {
    if (linkingGoogle) return;
    setLinkingGoogle(true);
    try {
      await linkGoogleAccount(idToken);
      await refreshMe();
      setShowGoogleLink(false);
      Alert.alert(
        "Google Account Linked",
        "Google account linked successfully. You can now sign in with Google."
      );
    } catch (e) {
      if (e && e.status === 409) {
        Alert.alert(
          "Already Linked Elsewhere",
          "This Google account is already linked to another Restamp account."
        );
      } else if (e && (e.status === 401 || e.kind === "login")) {
        Alert.alert(
          "Session Expired",
          "Your session has expired. Please log in again."
        );
      } else {
        Alert.alert(
          "Linking Failed",
          "Could not link your Google account. Please try again."
        );
      }
    } finally {
      setLinkingGoogle(false);
    }
  };

  React.useEffect(() => {
    if (authUser) {
      setUserProfile((prev) => ({
        ...prev,
        name: authUser.name || "",
        phone: authUser.phone || "",
        email: authUser.email || "",
        avatar: authUser.avatar || null,
        verified: !!authUser.verified,
      }));
    } else {
      // Signed out: drop the previous account's identity entirely, so the
      // next account never inherits it.
      setUserProfile({
        name: "",
        phone: "",
        email: "",
        avatar: null,
        verified: false,
      });
    }
  }, [authUser]);

  // P0 fix: backend requires the OWNER role for /owner/* endpoints.
  // Switch the backend role first (real POST /users/me/role, token
  // preserved), and only then navigate. Never logs out, never touches OTP.
  const doSwitchToOwner = async () => {
    if (switchingOwner) return;
    setSwitchingOwner(true);
    try {
      await enterOwnerFlow(nav, authForOwnerEntry, "Dashboard");
    } finally {
      setSwitchingOwner(false);
    }
  };

  const handleSwitchToOwner = () => {
    requireAuth(doSwitchToOwner);
  };

  const handleLogout = async () => {
    setShowLogoutModal(false);
    // Clear the session, the account-scoped cached data and the navigation
    // stack in one step (AuthContext owns the first two).
    await logout();
    try {
      nav.reset({
        index: 0,
        routes: [{ name: "Login" }],
      });
    } catch {
      // The navigator may not be mounted; AuthContext already reset it.
    }
  };

  // Signed-out experience: no previous account's identity, no account data —
  // just the existing auth entry point.
  if (!authUser) {
    return (
      <SafeAreaView style={styles.safeArea} edges={["top", "left", "right"]}>
        <StatusBar barStyle="dark-content" backgroundColor="#F4F5F7" />

        <ScrollView
          style={styles.container}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.loggedOutCard}>
            {/* Fanned-cards illustration */}
            <View style={styles.loggedOutArt}>
              <View style={[styles.loggedOutSheet, styles.loggedOutSheetLeft]}>
                <View style={styles.loggedOutSheetLine} />
                <View style={[styles.loggedOutSheetLine, { width: "55%" }]} />
              </View>
              <View style={[styles.loggedOutSheet, styles.loggedOutSheetRight]}>
                <View style={styles.loggedOutSheetLine} />
                <View style={[styles.loggedOutSheetLine, { width: "55%" }]} />
              </View>
              <View style={[styles.loggedOutSheet, styles.loggedOutSheetCenter]}>
                <User size={28} color="#94A3B8" />
              </View>
            </View>
            <Text style={styles.loggedOutTitle}>You're not signed in</Text>
            <Text style={styles.loggedOutText}>
              Log in to see your profile, saved properties, enquiries and visits.
            </Text>
            <TouchableOpacity
              style={styles.loggedOutBtn}
              onPress={() => {
                try {
                  nav.navigate("Login");
                } catch {
                  // navigation unavailable; the Home Login action still works
                }
              }}
              activeOpacity={0.85}
            >
              <Text style={styles.loggedOutBtnText}>Login</Text>
              <ArrowRight size={18} color="#FFFFFF" style={{ marginLeft: 8 }} />
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "left", "right"]}>
      <StatusBar barStyle="dark-content" backgroundColor="#F4F5F7" />

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Profile Header Card */}
        <View style={styles.profileHeaderCard}>
          {/* Real photo when present, else initials (never a blank image). */}
          <InitialsAvatar
            name={userProfile.name}
            uri={userProfile.avatar}
            style={styles.avatar}
            iconSize={22}
          />

          <View style={styles.profileInfo}>
            <TouchableOpacity
              style={styles.nameRow}
              onPress={() => setIsEditing(true)}
              activeOpacity={0.7}
            >
              <Text style={styles.ownerName}>{userProfile.name}</Text>
            </TouchableOpacity>

            {userProfile.phone ? (
              <Text style={styles.phoneText}>{userProfile.phone}</Text>
            ) : (
              <Text style={styles.phoneText}>Phone not available</Text>
            )}
            <Text style={styles.emailText}>{emailHeaderText(emailStatus, "Email not available")}</Text>

            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
              {(Array.isArray(authUser?.available_roles) && authUser.available_roles.includes("BUYER")) || authUser?.role === "BUYER" ? (
                <View style={styles.verifiedBadge}>
                  <ShieldCheck size={12} color="#16A34A" style={{ marginRight: 4 }} />
                  <Text style={styles.verifiedBadgeText}>Buyer</Text>
                </View>
              ) : null}
              {(Array.isArray(authUser?.available_roles) && authUser.available_roles.includes("OWNER")) || authUser?.role === "OWNER" ? (
                <View style={[styles.verifiedBadge, { backgroundColor: "#EFF6FF" }]}>
                  <ShieldCheck size={12} color="#2563EB" style={{ marginRight: 4 }} />
                  <Text style={[styles.verifiedBadgeText, { color: "#2563EB" }]}>Owner</Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {/* DUAL ROLE PLAN SUMMARY (Buyer + Owner shown independently) */}
        {authed ? (() => {
          const buyerPlanName = buyerSubscription?.plan_name || (buyerCredits?.legacy_plan?.plan_name ?? "No active plan");
          const buyerStatus = buyerSubscription?.active ? "Active" : buyerCredits ? "Active" : "Inactive";
          const ownerPlanTitle = hasActiveOwnerPlan
            ? subscription?.planName || subscription?.name || "Owner Plan"
            : ownerPlanStatus === "loading"
            ? "Loading..."
            : "No active plan";
          const ownerStatus = hasActiveOwnerPlan
            ? "Active"
            : ownerPlanStatus === "loading"
            ? "Loading"
            : "Inactive";
          const ownerRemainingLabel =
            subscription?.listingLimit === Infinity
              ? "Unlimited posts"
              : typeof remainingOwnerCredits === "number"
              ? `${remainingOwnerCredits} ${remainingOwnerCredits === 1 ? "post" : "posts"} remaining`
              : null;
          const bCredits = contactCredits || buyerCredits;
          const bRemaining = bCredits
            ? bCredits.total_credits_remaining ??
              ((bCredits.free_unlocks_remaining ?? 0) + (bCredits.credit_balance ?? 0))
            : null;
          return (
            <View style={styles.menuGroup}>
              <Text style={styles.groupHeading}>MY PLANS</Text>
              <View style={styles.menuRow}>
                <View style={styles.menuLeft}>
                  <Crown size={18} color="#16A34A" style={styles.menuIcon} />
                  <View>
                    <Text style={styles.menuLabel}>Buyer Plan: {buyerPlanName}</Text>
                    {typeof bRemaining === "number" ? (
                      <Text style={{ fontSize: 12, color: "#64748B", marginTop: 2 }}>
                        {bRemaining} {bRemaining === 1 ? "credit" : "credits"} remaining
                      </Text>
                    ) : null}
                  </View>
                </View>
                <Text style={{ fontSize: 12, fontWeight: "700", color: buyerStatus === "Active" ? "#16A34A" : "#64748B" }}>
                  {buyerStatus}
                </Text>
              </View>
              <View style={[styles.menuRow, { borderBottomWidth: 0 }]}>
                <View style={styles.menuLeft}>
                  <Crown size={18} color="#2563EB" style={styles.menuIcon} />
                  <View>
                    <Text style={styles.menuLabel}>Owner Plan: {ownerPlanTitle}</Text>
                    {ownerRemainingLabel ? (
                      <Text style={{ fontSize: 12, color: "#64748B", marginTop: 2 }}>
                        {ownerRemainingLabel}
                      </Text>
                    ) : null}
                  </View>
                </View>
                <Text style={{ fontSize: 12, fontWeight: "700", color: ownerStatus === "Active" ? "#16A34A" : "#64748B" }}>
                  {ownerStatus}
                </Text>
              </View>
            </View>
          );
        })() : null}


        {/* CONTACT CREDITS BALANCE (non-expiring 3 lifetime free + purchased) */}
        {authed && isBuyerRole && contactCredits ? (() => {
          const legacy = contactCredits.legacy_plan;
          const unlimited = Boolean(legacy && legacy.lead_limit == null);
          const freeRem = contactCredits.free_unlocks_remaining ?? 0;
          const paidRem = contactCredits.credit_balance ?? 0;
          const remaining = contactCredits.total_credits_remaining ?? (freeRem + paidRem);
          const granted =
            contactCredits.total_credits_granted ??
            ((contactCredits.free_unlocks_total ?? 3) + (contactCredits.purchased_credits_total ?? 0));
          const used =
            contactCredits.total_credits_used ??
            ((contactCredits.free_unlocks_used ?? 0) + (contactCredits.purchased_credits_used ?? 0));
          const pct = unlimited || !granted ? 1 : Math.max(0, Math.min(1, remaining / granted));
          return (
            <View style={styles.menuGroup}>
              <Text style={styles.groupHeading}>CONTACT CREDITS</Text>
              <View style={styles.balanceRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.balanceBig}>
                    {unlimited ? "Unlimited" : `${remaining} ${remaining === 1 ? "credit" : "credits"} left`}
                  </Text>
                  <Text style={styles.balanceSub}>
                    {unlimited
                      ? `owner numbers · ${legacy.plan_name}`
                      : `${freeRem} free · ${paidRem} purchased`}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.balanceBtn}
                  onPress={() => nav.navigate(BUYER_PLANS_ROUTE)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.balanceBtnText}>
                    {!unlimited && remaining === 0 ? "Get more" : "Plans"}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={styles.balanceTrack}>
                <View style={[styles.balanceFill, { width: `${Math.round(pct * 100)}%` }, !unlimited && remaining === 0 && styles.balanceFillEmpty]} />
              </View>
              <Text style={styles.balanceMeta}>
                {unlimited
                  ? `${legacy.leads_used ?? 0} used`
                  : `${used} used · ${contactCredits.purchased_credits_total ?? 0} purchased total · Credits never expire`}
              </Text>
            </View>
          );
        })() : null}

        {/* 1. ACCOUNT */}
        <View style={styles.menuGroup}>
          <Text style={styles.groupHeading}>ACCOUNT</Text>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => setIsEditing(true)}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <User size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Personal Information</Text>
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
              <Text style={{ fontSize: 12, color: "#64748B", maxWidth: 140 }} numberOfLines={1}>
                {formatShortUserLocation(savedLocation) || "Set Location"}
              </Text>
              <ChevronRight size={16} color="#94A3B8" />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => nav.navigate("ActiveMemberships")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <Crown size={18} color="#2563EB" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Active Memberships & Plans</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => nav.navigate("PaymentHistory", { kind: "buyer", view: "history" })}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <CreditCard size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Buyer Payment History</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomWidth: 0 }]}
            onPress={() => nav.navigate("PaymentHistory", { kind: "buyer", view: "invoices" })}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <FileText size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Buyer Invoices</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>
        </View>

        {/* 1b. LINKED ACCOUNTS — hidden from the buyer profile */}
        {false && (
        <View style={styles.menuGroup}>
          <Text style={styles.groupHeading}>LINKED ACCOUNTS</Text>

          {googleLinked ? (
            <View style={[styles.menuRow, { borderBottomWidth: 0 }]}>
              <View style={styles.menuLeft}>
                <Globe size={18} color="#334155" style={styles.menuIcon} />
                <Text style={styles.menuLabel}>Google</Text>
              </View>
              <View style={styles.badgeRow}>
                <Check size={15} color="#16A34A" />
                <Text style={styles.linkedText}>Linked ✓</Text>
              </View>
            </View>
          ) : Platform.OS === "web" ? (
            <View>
              <TouchableOpacity
                style={[{ borderBottomWidth: 0 }, styles.menuRow]}
                onPress={() => setShowGoogleLink((v) => !v)}
                activeOpacity={0.7}
                disabled={linkingGoogle}
              >
                <View style={styles.menuLeft}>
                  <Globe size={18} color="#334155" style={styles.menuIcon} />
                  <Text style={styles.menuLabel}>Link Google Account</Text>
                </View>
                <ChevronRight size={16} color="#94A3B8" />
              </TouchableOpacity>
              {showGoogleLink ? (
                <View style={styles.googleLinkBody}>
                  <Text style={styles.googleLinkHint}>
                    {linkingGoogle
                      ? "Linking your Google account…"
                      : "Choose the Google account to link. It will be used for future Google sign-ins."}
                  </Text>
                  <GoogleSignInButton
                    compact
                    onCredential={handleGoogleLinkCredential}
                    onError={() =>
                      Alert.alert(
                        "Google Sign-In Failed",
                        "Could not start Google Sign-In. Please try again."
                      )
                    }
                  />
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
        )}

        {/* 2. SETTINGS */}
        <View style={styles.menuGroup}>
          <Text style={styles.groupHeading}>SETTINGS & ACCOUNT</Text>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => nav.navigate("SwitchAccount")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <User size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>
                Switch Account
              </Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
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
            onPress={() =>
              Alert.alert(
                "Help & Support",
                "Email: support@restamp.in\nPhone: 1800-RESTAMP"
              )
            }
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
            onPress={() =>
              Alert.alert(
                "Terms & Conditions",
                "RESTAMP terms of service and property seeker guidelines."
              )
            }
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
            onPress={() =>
              Alert.alert(
                "Privacy Policy",
                "RESTAMP user privacy and data security policy."
              )
            }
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

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Confirmation Modal before Logout */}
      <ConfirmationModal
        visible={showLogoutModal}
        title="Sign Out"
        message="Are you sure you want to sign out from your RESTAMP account?"
        icon={LogOut}
        confirmText="Logout"
        cancelText="Cancel"
        variant="danger"
        onConfirm={handleLogout}
        onCancel={() => setShowLogoutModal(false)}
      />

      {/* Shared Edit Profile Modal */}
      <EditProfileModal
        visible={isEditing}
        onClose={() => setIsEditing(false)}
        emailStatus={emailStatus}
        currentName={userProfile.name}
        phone={userProfile.phone}
        onManageEmail={() => {
          setIsEditing(false);
          navigation.navigate("EmailSettings");
        }}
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
  loggedOutCard: {
    alignItems: "center",
    paddingTop: 48,
    paddingBottom: 24,
    paddingHorizontal: 8,
  },
  loggedOutArt: {
    width: 200,
    height: 150,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 28,
  },
  loggedOutSheet: {
    position: "absolute",
    width: 96,
    height: 124,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 14,
    paddingTop: 22,
    gap: 8,
  },
  loggedOutSheetLeft: {
    transform: [{ translateX: -44 }, { rotate: "-10deg" }],
    backgroundColor: "#F8FAFC",
  },
  loggedOutSheetRight: {
    transform: [{ translateX: 44 }, { rotate: "10deg" }],
    backgroundColor: "#F8FAFC",
  },
  loggedOutSheetCenter: {
    width: 104,
    height: 134,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 0,
  },
  loggedOutSheetLine: {
    height: 6,
    width: "80%",
    borderRadius: 3,
    backgroundColor: "#E2E8F0",
  },
  loggedOutTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.4,
    textAlign: "center",
  },
  loggedOutText: {
    fontSize: 14,
    color: "#64748B",
    textAlign: "center",
    lineHeight: 21,
    marginTop: 8,
    marginBottom: 28,
    maxWidth: 300,
  },
  loggedOutBtn: {
    flexDirection: "row",
    alignSelf: "stretch",
    height: 52,
    borderRadius: 100,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  loggedOutBtnText: {
    fontSize: 16,
    fontWeight: "700",
    color: "#FFFFFF",
  },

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
  modeSwitchGradient: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 18,
    overflow: "hidden",
  },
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
  balanceRow: { flexDirection: "row", alignItems: "center", marginTop: 2 },
  balanceBig: { fontSize: 22, fontWeight: "700", color: "#0F172A", letterSpacing: -0.4 },
  balanceSub: { fontSize: 12.5, color: "#64748B", marginTop: 2 },
  balanceBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  balanceBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" },
  balanceTrack: { height: 6, borderRadius: 3, backgroundColor: "#E2E8F0", marginTop: 12, overflow: "hidden" },
  balanceFill: { height: 6, borderRadius: 3, backgroundColor: COLORS.primary },
  balanceFillEmpty: { backgroundColor: "#DC2626" },
  balanceMeta: { fontSize: 12, color: "#64748B", marginTop: 8, marginBottom: 6 },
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
  linkedText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#16A34A",
    marginLeft: 4,
  },
  googleLinkBody: {
    paddingVertical: 6,
    alignItems: "center",
  },
  googleLinkHint: {
    fontSize: 12,
    color: COLORS.textSecondary,
    textAlign: "center",
    marginBottom: 4,
    lineHeight: 17,
  },
  kycStatusText: {
    fontSize: 12,
    fontWeight: "500",
    color: COLORS.success,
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalSheet: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 22,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 18,
    elevation: 10,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: COLORS.textDark,
  },
  modalCloseBtn: {
    padding: 4,
  },
  inputGroup: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: "500",
    color: COLORS.textDark,
    marginBottom: 6,
  },
  textInput: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.textDark,
    outlineStyle: "none",
    outlineWidth: 0,
    outlineColor: "transparent",
  },
  emailManageBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  emailManageValue: {
    flex: 1,
    fontSize: 14,
    color: COLORS.textDark,
    marginRight: 10,
  },
  emailManageAction: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.primary,
  },
  modalBtnRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 10,
  },
  modalCancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  modalCancelText: {
    fontSize: 14,
    fontWeight: "500",
    color: COLORS.textDark,
  },
  modalSaveBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  modalSaveText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  // Subscriptions & Memberships Section Styles
  subscriptionsSection: {
    marginBottom: 20,
  },
  sectionHeadingRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
    paddingHorizontal: 2,
  },
  sectionHeadingIcon: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: "#DBEAFE",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
  },
  sectionHeadingText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#1E293B",
    letterSpacing: 0.5,
  },
  sectionSubHeadingText: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 1,
  },
  // Ticket Design Styles (matching user reference)
  ticketCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    padding: 20,
    marginBottom: 16,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 14,
    elevation: 2,
  },
  ticketTopRow: {
    flexDirection: "column",
    alignItems: "stretch",
    marginBottom: 10,
  },
  ticketTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.3,
  },
  ticketHeaderButtons: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: 6,
  },
  ticketDraftBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6.5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  ticketDraftBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#0F172A",
  },
  ticketSaveBtn: {
    paddingHorizontal: 13,
    paddingVertical: 6.5,
    borderRadius: 8,
    backgroundColor: "#0284FE",
    alignItems: "center",
    justifyContent: "center",
  },
  ticketSaveBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  ticketStatusPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    marginBottom: 12,
  },
  ticketCheckCircle: {
    width: 13,
    height: 13,
    borderRadius: 6.5,
    backgroundColor: "#16A34A",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 5,
  },
  ticketStatusText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: 0.3,
  },
  ticketDivider: {
    height: 1,
    backgroundColor: "#F1F5F9",
    marginTop: 14,
    marginBottom: 16,
  },
  ticketGrid: {
    marginBottom: 16,
  },
  ticketGridRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  ticketGridCol: {
    flex: 1,
    paddingRight: 8,
  },
  ticketGridLabel: {
    fontSize: 13,
    color: "#94A3B8",
    fontWeight: "500",
    marginBottom: 6,
  },
  ticketGridValue: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
  },
  ticketGridSub: {
    fontSize: 11.5,
    color: "#64748B",
    marginTop: 2,
    fontWeight: "500",
  },
  ticketQuotaBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 2,
  },
  ticketQuotaText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0F172A",
    marginRight: 8,
  },
  ticketManagerRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  ticketManagerAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    marginRight: 8,
  },
  ticketManagerName: {
    fontSize: 14.5,
    fontWeight: "600",
    color: "#0F172A",
  },
  ticketAvatarsRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  ticketAssigneeAvatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },
  ticketTimelineRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  ticketTimelineText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#0F172A",
  },
  ticketTabsRow: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    marginTop: 8,
    marginBottom: 14,
  },
  ticketTabItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    marginRight: 22,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  ticketTabItemActive: {
    borderBottomColor: "#F59E0B",
  },
  ticketTabText: {
    fontSize: 14,
    color: "#64748B",
    fontWeight: "500",
  },
  ticketTabTextActive: {
    color: "#0F172A",
    fontWeight: "700",
  },
  ticketTabBadge: {
    backgroundColor: "#EF4444",
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 6,
  },
  ticketTabBadgeText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  ticketCommentCard: {
    marginTop: 4,
  },
  ticketCommentHeader: {
    flexDirection: "row",
    alignItems: "center",
  },
  ticketCommentAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  ticketCommentAuthor: {
    fontSize: 14.5,
    fontWeight: "700",
    color: "#0F172A",
  },
  ticketCommentMeta: {
    fontSize: 12,
    color: "#94A3B8",
    marginTop: 2,
  },
  ticketSpeechBubble: {
    backgroundColor: "#F8FAFC",
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 13,
    marginTop: 12,
    borderWidth: 1,
    borderColor: "#F1F5F9",
  },
  ticketSpeechBubbleText: {
    fontSize: 14,
    color: "#1E293B",
    lineHeight: 20,
  },
  ticketReplyBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    alignSelf: "flex-start",
    marginTop: 12,
  },
  ticketReplyBtnText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0F172A",
  },
  ticketTabBox: {
    paddingVertical: 6,
  },
  ticketDetailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#F8FAFC",
  },
  ticketDetailLabel: {
    fontSize: 13,
    color: "#64748B",
    fontWeight: "500",
  },
  ticketDetailValue: {
    fontSize: 13.5,
    color: "#0F172A",
    fontWeight: "600",
  },
  ticketAttachmentItem: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
    marginTop: 4,
  },
  ticketAttachmentName: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0F172A",
  },
  ticketAttachmentSize: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 2,
  },
  planCardOwner: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: "#FDE68A",
    padding: 16,
    marginBottom: 12,
    shadowColor: "#D97706",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },
  planCardAgent: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: "#BFDBFE",
    padding: 16,
    marginBottom: 12,
    shadowColor: "#2563EB",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },
  planCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
  },
  planCardIconWrapOwner: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  planCardIconWrapAgent: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  planTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.3,
  },
  planSubtitle: {
    fontSize: 11.5,
    color: "#64748B",
    marginTop: 2,
    fontWeight: "500",
  },
  activeStatusPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#16A34A",
    marginRight: 5,
  },
  activeStatusText: {
    fontSize: 10.5,
    fontWeight: "700",
    color: "#15803D",
    letterSpacing: 0.4,
  },
  statsGrid: {
    flexDirection: "row",
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: "#F1F5F9",
    marginBottom: 12,
  },
  statBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  statBoxBorder: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: "#E2E8F0",
  },
  statLabel: {
    fontSize: 9.5,
    fontWeight: "600",
    color: "#64748B",
    marginBottom: 3,
    letterSpacing: 0.4,
    textAlign: "center",
  },
  statValue: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#0F172A",
    textAlign: "center",
  },
  metaInfoRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  metaItem: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  metaItemText: {
    fontSize: 11.5,
    color: "#15803D",
    fontWeight: "500",
  },
  metaItemRef: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "500",
  },
  expiryNoticeRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    marginBottom: 12,
  },
  expiryNoticeText: {
    fontSize: 11,
    color: "#475569",
    fontWeight: "400",
  },
  planActionsRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
    marginBottom: 16,
  },
  primaryPlanBtn: {
    flex: 1.4,
    height: 42,
    borderRadius: 10,
    backgroundColor: "#2563EB",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    shadowColor: "#2563EB",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 2,
  },
  primaryPlanBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },
  secondaryPlanBtn: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.2,
    borderColor: "#E2E8F0",
    paddingHorizontal: 8,
  },
  secondaryPlanBtnText: {
    color: "#334155",
    fontSize: 12.5,
    fontWeight: "600",
  },
  localitiesPreviewWrap: {
    marginBottom: 10,
  },
  localitiesPreviewTitle: {
    fontSize: 11,
    fontWeight: "600",
    color: "#475569",
    marginBottom: 6,
  },
  localitiesChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  localityChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  localityChipText: {
    fontSize: 11,
    color: "#2563EB",
    fontWeight: "500",
  },
  localityMoreChip: {
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  localityMoreChipText: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "600",
  },
  emptyPlanCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: "#BFDBFE",
    padding: 18,
    alignItems: "center",
    marginBottom: 12,
    backgroundColor: "#F8FAFC",
  },
  emptyPlanIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#DBEAFE",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  emptyPlanTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
    textAlign: "center",
    marginBottom: 4,
  },
  emptyPlanSubtitle: {
    fontSize: 12,
    color: "#64748B",
    textAlign: "center",
    lineHeight: 17,
    marginBottom: 14,
    paddingHorizontal: 12,
  },
  emptyPlanButtonsRow: {
    flexDirection: "row",
    gap: 8,
    width: "100%",
  },
  emptyOwnerBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: 12,
    height: 42,
    paddingHorizontal: 8,
  },
  emptyOwnerBtnText: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#B45309",
  },
  emptyAgentBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EEF2FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: 12,
    height: 42,
    paddingHorizontal: 8,
  },
  emptyAgentBtnText: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#4338CA",
  },
  addOtherPlanRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 12,
    marginTop: 2,
    marginBottom: 6,
  },
  addOtherLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 10,
  },
  addOtherTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0F172A",
  },
  addOtherSub: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 2,
  },
});
