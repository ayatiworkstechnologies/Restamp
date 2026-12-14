import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  StatusBar,
  TouchableOpacity,
  Image,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  User,
  ShieldCheck,
  MapPin,
  Building2,
  Users,
  Crown,
  CreditCard,
  FileText,
  Bell,
  Mail,
  Globe,
  HelpCircle,
  ChevronRight,
  LogOut,
  Sparkles,
  ArrowRight,
  Search,
  Pencil,
  RotateCcw,
  Settings as SettingsIcon,
  Wallet,
  Trash2,
} from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import InitialsAvatar from "../../../shared/components/InitialsAvatar.js";
import { useAgent } from "../context/DealerAreaContext.js";
import { planAllowance } from "../utils/dealerAreaCore.js";
import ConfirmationModal from "../../owner/components/ConfirmationModal.js";
import DeleteAccountModal from "../../../shared/components/DeleteAccountModal.js";
import { useEmailStatus } from "../../../shared/data/useEmailStatus.js";
import { emailHeaderText } from "../../../shared/data/emailCore.js";

export default function AgentProfileScreen({ navigation }) {
  const {
    agentProfile,
    agentPlan,
    selectedLocalities,
    localityProperties,
    leads,
    hasActivePlan,
    isPlanExpired,
  } = useAgent();
  const allowance = planAllowance(agentPlan, selectedLocalities, { hasActivePlan, isPlanExpired });
  // Server-confirmed contact email (same hook as the buyer and owner profiles).
  const { status: emailStatus } = useEmailStatus();

  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);

  const handleManagePlan = () => {
    navigation.navigate("RolePlans", { lockedTab: "agent" });
  };

  const handleManageLocations = () => {
    navigation.navigate("AgentLocationSelect", {
      selectedLocalities,
      plan: agentPlan,
    });
  };

  const handleLogout = () => {
    setShowLogoutModal(false);
    navigation.reset({
      index: 0,
      routes: [{ name: "MainTabs" }],
    });
    Alert.alert("Logged Out", "You have been signed out of your dealer account.");
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "left", "right"]}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* TOP BRAND HEADER */}

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* HEADER: AGENT AVATAR, NAME, PHONE, EMAIL, VERIFICATION STATUS */}
        <View style={styles.profileHeaderCard}>
          {/* Real photo or the agent's initials — never a stock person. */}
          <InitialsAvatar
            name={agentProfile?.name}
            uri={agentProfile?.avatar}
            style={styles.avatar}
            iconSize={24}
          />

          <View style={styles.profileInfo}>
            <View style={styles.nameRow}>
              <Text style={styles.agentName}>
                {agentProfile ? agentProfile.name || "Add your name" : "Dealer profile unavailable"}
              </Text>
              <Pencil size={14} color="#475569" style={styles.pencilIcon} />
            </View>

            <Text style={styles.phoneText}>{agentProfile?.phone || "No phone on file"}</Text>
            {emailStatus && emailStatus.email ? <Text style={styles.emailText}>{emailHeaderText(emailStatus)}</Text> : null}

            <View style={styles.verifiedBadge}>
              <ShieldCheck size={12} color="#16A34A" style={{ marginRight: 4 }} />
              <Text style={styles.verifiedBadgeText}>
                {agentProfile?.kycStatus || "Verified"} Agent Partner
              </Text>
            </View>
          </View>
        </View>

        {/* 1. MY PLAN */}
        <View style={styles.menuGroup}>
          <Text style={styles.groupHeading}>MY PLAN</Text>

          <View style={styles.planCardItem}>
            <View style={styles.planCardTop}>
              <View style={styles.planTitleCol}>
                <Text style={styles.planTitleText}>{agentPlan?.name || "No active plan"}</Text>
                <Text style={styles.planLimitSub}>
                  {selectedLocalities.length}/{agentPlan?.locationLimit || selectedLocalities.length} Locations
                  {allowance.remaining > 0 ? ` · ${allowance.remaining} remaining` : ""}
                </Text>
              </View>

              <View style={styles.planActivePill}>
                <Text style={styles.planActivePillText}>
                  {agentPlan?.status === "active" ? "Active" : "Expired"}
                </Text>
              </View>
            </View>

            <View style={styles.planExpiryRow}>
              <Text style={styles.planExpiryLabel}>Expiry Date:</Text>
              <Text style={styles.planExpiryVal}>{agentPlan?.expiryDate || "—"}</Text>
            </View>

            <TouchableOpacity
              style={styles.managePlanBtn}
              onPress={handleManagePlan}
              activeOpacity={0.8}
            >
              <Sparkles size={14} color={COLORS.primary} style={{ marginRight: 6 }} />
              <Text style={styles.managePlanBtnText}>Manage Plan</Text>
              <ChevronRight size={14} color={COLORS.primary} style={{ marginLeft: "auto" }} />
            </TouchableOpacity>

            {!agentPlan?.isDealer && (
              <TouchableOpacity
                style={[styles.managePlanBtn, { marginTop: 8 }]}
                onPress={() => navigation.navigate("RolePlans", { lockedTab: "dealer" })}
                activeOpacity={0.8}
              >
                <Building2 size={14} color={COLORS.primary} style={{ marginRight: 6 }} />
                <Text style={styles.managePlanBtnText}>Change Plan · Upgrade to Dealer</Text>
                <ChevronRight size={14} color={COLORS.primary} style={{ marginLeft: "auto" }} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* 2. MY LOCATIONS */}
        <View style={styles.menuGroup}>
          <View style={styles.groupHeaderRow}>
            <Text style={styles.groupHeading}>MY LOCATIONS</Text>
            <TouchableOpacity onPress={handleManageLocations} activeOpacity={0.7}>
              <Text style={styles.groupActionLink}>Manage Locations</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.locationsCoverageBox}>
            <Text style={styles.locationsCoverageNotice}>
              Subscription coverage management — you receive properties & buyer leads exclusively in these areas:
            </Text>

            <View style={styles.locationsChipsGrid}>
              {selectedLocalities.map((loc) => (
                <View key={loc} style={styles.locationChip}>
                  <MapPin size={11} color={COLORS.primary} style={{ marginRight: 4 }} />
                  <Text style={styles.locationChipText}>{loc}</Text>
                </View>
              ))}
            </View>

            {allowance.active ? (
              <Text style={styles.locationsCoverageNotice}>
                {allowance.used} of {allowance.limit} locations used
                {allowance.remaining > 0
                  ? ` · ${allowance.remaining} more included in your plan (no extra payment)`
                  : " · plan limit reached"}
              </Text>
            ) : null}

            <TouchableOpacity
              style={styles.manageLocationsBtn}
              onPress={handleManageLocations}
              activeOpacity={0.8}
            >
              <Text style={styles.manageLocationsBtnText}>Manage Locations</Text>
              <ChevronRight size={14} color={COLORS.primary} />
            </TouchableOpacity>
          </View>
        </View>

        {/* 3. MY ACTIVITY */}
        <View style={styles.menuGroup}>
          <Text style={styles.groupHeading}>MY ACTIVITY</Text>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => navigation.navigate("Properties")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <Building2 size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Available Properties</Text>
            </View>
            <View style={styles.badgeRow}>
              <View style={styles.countBadge}>
                <Text style={styles.countText}>{localityProperties.length}</Text>
              </View>
              <ChevronRight size={16} color="#94A3B8" />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => navigation.navigate("Activity")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <Users size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>My Leads</Text>
            </View>
            <View style={styles.badgeRow}>
              <View style={styles.countBadge}>
                <Text style={styles.countText}>{leads.length}</Text>
              </View>
              <ChevronRight size={16} color="#94A3B8" />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomWidth: 0 }]}
            onPress={() => navigation.navigate("AgentEarnings")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <Wallet size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Earnings & Commission</Text>
            </View>
            <View style={styles.badgeRow}>
              <View style={[styles.countBadge, { backgroundColor: "#F0FDF4" }]}>
                <Text style={[styles.countText, { color: "#16A34A" }]}>
                  ₹2.4L
                </Text>
              </View>
              <ChevronRight size={16} color="#94A3B8" />
            </View>
          </TouchableOpacity>
        </View>

        {/* 4. KYC / VERIFICATION */}
        <View style={styles.menuGroup}>
          <Text style={styles.groupHeading}>KYC / VERIFICATION</Text>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomWidth: 0 }]}
            onPress={() =>
              Alert.alert(
                "KYC Status",
                `Dealer RERA ID: ${agentProfile?.reraNumber || "Not provided"}\nStatus: VERIFIED & ACTIVE`
              )
            }
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <ShieldCheck size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>RERA & Identity Verification</Text>
            </View>
            <View style={styles.badgeRow}>
              <Text style={styles.kycStatusText}>Verified</Text>
              <ChevronRight size={16} color="#94A3B8" />
            </View>
          </TouchableOpacity>
        </View>

        {/* 5. PAYMENTS */}
        <View style={styles.menuGroup}>
          <Text style={styles.groupHeading}>PAYMENTS</Text>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() =>
              Alert.alert(
                "Payment History",
                "Transactions:\n• 06 Sep 2026 - ₹6,999 (Dealer Pro 10 Loc) - Success\n• 06 Aug 2026 - ₹6,999 - Success"
              )
            }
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
            onPress={() => Alert.alert("Invoices", "No invoice is available.")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <FileText size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Tax Invoices</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>
        </View>

        {/* 6. NOTIFICATIONS */}
        <View style={styles.menuGroup}>
          <Text style={styles.groupHeading}>NOTIFICATIONS</Text>

          {/* The old switch here was local-only (nothing was saved). Email
              preferences are real and server-backed on the shared screen. */}
          <TouchableOpacity
            style={[styles.menuRow, { borderBottomWidth: 0 }]}
            onPress={() => navigation.navigate("EmailSettings")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <Mail size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Email & notifications</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>
        </View>

        {/* 7. HELP & SUPPORT */}
        <View style={styles.menuGroup}>
          <Text style={styles.groupHeading}>HELP & SUPPORT</Text>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() =>
              Alert.alert("Dealer Concierge", "Contact RESTAMP Dealer Relationship Manager at 1800-420-RESTAMP")
            }
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <HelpCircle size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>{agentPlan?.isDealer ? "Dealer Support Desk" : "Dealer Support Desk"}</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomWidth: 0 }]}
            onPress={() => Alert.alert("FAQs", "Dealer platform rules, lead SLAs & commission guidelines.")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <Globe size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>FAQs & Tutorials</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>
        </View>

        {/* 8. SETTINGS */}
        <View style={styles.menuGroup}>
          <Text style={styles.groupHeading}>SETTINGS</Text>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => Alert.alert("Settings", "Dealer studio preferences.")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <SettingsIcon size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Account Preferences</Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => Alert.alert("Legal", "Terms of Service and Privacy Policy for RESTAMP Dealers.")}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <FileText size={18} color="#334155" style={styles.menuIcon} />
              <Text style={styles.menuLabel}>Terms of Service</Text>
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

        {/* 9. LOGOUT */}
        <View style={styles.menuGroup}>
          <TouchableOpacity
            style={[styles.menuRow, { borderBottomWidth: 0 }]}
            onPress={() => setShowLogoutModal(true)}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <LogOut size={18} color="#DC2626" style={styles.menuIcon} />
              <Text style={[styles.menuLabel, { color: "#DC2626", fontWeight: "600" }]}>
                Logout
              </Text>
            </View>
            <ChevronRight size={16} color="#94A3B8" />
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* LOGOUT CONFIRMATION MODAL */}
      <ConfirmationModal
        visible={showLogoutModal}
        title={agentPlan?.isDealer ? "Logout" : "Logout of Dealer Studio"}
        message="Are you sure you want to log out? Your active subscription and leads will remain securely saved."
        confirmText="Log Out"
        cancelText="Cancel"
        variant="danger"
        icon={LogOut}
        onConfirm={handleLogout}
        onCancel={() => setShowLogoutModal(false)}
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
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 100,
    gap: 16,
  },
  profileHeaderCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#EEF2F6",
    padding: 16,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#E2E8F0",
    marginRight: 14,
  },
  profileInfo: {
    flex: 1,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  agentName: {
    fontSize: 17,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.3,
  },
  pencilIcon: {
    marginLeft: 6,
  },
  phoneText: {
    fontSize: 12.5,
    color: "#64748B",
    marginTop: 2,
  },
  emailText: {
    fontSize: 12.5,
    color: "#64748B",
    marginTop: 1,
  },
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
    fontSize: 11,
    fontWeight: "600",
    color: "#16A34A",
  },
  modeSwitchBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: 16,
    padding: 14,
  },
  modeSwitchLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 10,
  },
  modeSwitchIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  modeSwitchTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.primary,
  },
  modeSwitchSub: {
    fontSize: 11.5,
    color: "#475569",
    marginTop: 1,
  },
  menuGroup: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#EEF2F6",
    padding: 14,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.02,
    shadowRadius: 4,
    elevation: 1,
  },
  groupHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  groupHeading: {
    fontSize: 11.5,
    fontWeight: "700",
    color: "#64748B",
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  groupActionLink: {
    fontSize: 12,
    fontWeight: "700",
    color: COLORS.primary,
    marginBottom: 8,
  },
  planCardItem: {
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  planCardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  planTitleCol: {
    flex: 1,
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
  planActivePill: {
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  planActivePillText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#166534",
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
  locationsCoverageBox: {
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  locationsCoverageNotice: {
    fontSize: 12,
    color: "#64748B",
    lineHeight: 17,
    marginBottom: 10,
  },
  locationsChipsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 12,
  },
  locationChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  locationChipText: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#334155",
  },
  manageLocationsBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#DBEAFE",
    paddingVertical: 9,
    borderRadius: 10,
    gap: 4,
  },
  manageLocationsBtnText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: COLORS.primary,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  menuLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  menuIcon: {
    marginRight: 10,
  },
  menuLabel: {
    fontSize: 13.5,
    color: "#1E293B",
    fontWeight: "500",
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  countBadge: {
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  countText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#475569",
  },
  kycStatusText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#16A34A",
  },
});
