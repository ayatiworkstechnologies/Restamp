import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  Pressable,
  Switch,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Settings,
  Check,
  Pencil,
  Building2,
  FileText,
  Award,
  Bell,
  MapPin,
  Banknote,
  CreditCard,
  HelpCircle,
  LogOut,
  ChevronRight,
} from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import { useWishlist } from "../context/WishlistContext.js";
import { usePushState } from "../../../shared/data/usePushNotifications.js";
import {
  areAnyPushPreferencesEnabled,
  toggleAllPushPreferences,
} from "../../../shared/data/pushCore.js";
import {
  refreshPushStatus,
  registerCurrentPushDevice,
  updatePushPreferences,
} from "../../../shared/data/pushStore.js";

export default function AccountScreen() {
  const { isAuthenticated, logout } = useAuth();
  const { wishlist } = useWishlist();
  const pushState = usePushState();
  const [locationEnabled, setLocationEnabled] = useState(true);
  const [currency, setCurrency] = useState("INR (₹)");
  const [pushError, setPushError] = useState(null);

  const notificationsEnabled = areAnyPushPreferencesEnabled(pushState.preferences);

  useEffect(() => {
    if (isAuthenticated) {
      refreshPushStatus({ silent: true }).catch(() => {});
    }
  }, [isAuthenticated]);

  const handleTogglePushNotifications = async (nextValue) => {
    setPushError(null);
    if (!isAuthenticated) {
      Alert.alert("Sign in required", "Please log in to manage push notification preferences.");
      return;
    }
    const res = await updatePushPreferences(toggleAllPushPreferences(nextValue));
    if (!res.ok) {
      const msg = res.error || "Couldn't update push notification preferences.";
      setPushError(msg);
      Alert.alert("Push Notifications", msg);
      return;
    }
    if (nextValue) {
      const reg = await registerCurrentPushDevice({ promptIfNeeded: true });
      if (reg && reg.reason === "permission_denied") {
        Alert.alert(
          "Notifications disabled in settings",
          "Preferences are saved, but OS notifications are disabled for RESTAMP on this device."
        );
      }
    }
  };

  const currencies = ["INR (₹)", "USD ($)", "EUR (€)", "AED (د.إ)"];

  const handleCurrencyChange = () => {
    const currentIndex = currencies.indexOf(currency);
    const nextIndex = (currentIndex + 1) % currencies.length;
    setCurrency(currencies[nextIndex]);
  };

  const handleLogout = () => {
    Alert.alert("Log Out", "Are you sure you want to sign out of RESTAMP?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Log Out",
        style: "destructive",
        onPress: () => {
          logout?.().catch?.(() => {});
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Account</Text>
          <Pressable
            style={styles.settingsIconBtn}
            onPress={() => Alert.alert("Settings", "App version 1.0.0 (RESTAMP Pro)")}
          >
            <Settings size={18} color={COLORS.textPrimary} />
          </Pressable>
        </View>

        {/* Profile Card */}
        <View style={styles.profileCard}>
          <View style={styles.profileTopRow}>
            <View style={styles.avatarWrapper}>
                <Image source={{ uri: null }} style={styles.avatar} />
              <View style={styles.verifiedBadge}>
                <Check size={10} color={COLORS.white} />
              </View>
            </View>

            <View style={styles.profileInfo}>
              <View style={styles.nameRow}>
                <Text style={styles.name}>Alex Morgan</Text>
                <View style={styles.proPill}>
                  <Text style={styles.proPillText}>Verified Buyer</Text>
                </View>
              </View>
              <Text style={styles.email}>alex.morgan@restamp.app</Text>
              <Text style={styles.bio}>Active property buyer & real estate investor 🏡</Text>
            </View>
          </View>

          <Pressable
            style={styles.editProfileBtn}
            onPress={() => Alert.alert("Edit Profile", "Profile editing opened.")}
          >
            <Pencil size={14} color={COLORS.primary} />
            <Text style={styles.editProfileText}>Edit Profile</Text>
          </Pressable>
        </View>

        {/* Quick Stats Banner (P2 honesty: no sample counts. Saved is the
            honest wishlist length; visits/enquiries have no data source here
            so they show unknown instead of fabricated totals.) */}
        <View style={styles.statsCard}>
          <View style={styles.statItem}>
            <Text style={styles.statNumber}>–</Text>
            <Text style={styles.statLabel}>Site Visits</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statNumber}>{wishlist.length}</Text>
            <Text style={styles.statLabel}>Saved Properties</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statNumber}>–</Text>
            <Text style={styles.statLabel}>Enquiries</Text>
          </View>
        </View>

        {/* Section 1: Property Activity */}
        <View style={styles.section}>
          <Text style={styles.sectionHeader}>Property Activity</Text>
          <View style={styles.cardGroup}>
            <Pressable
              style={styles.rowItem}
              onPress={() =>
                Alert.alert(
                  "Scheduled Site Visits",
                  "You have no scheduled site visits."
                )
              }
            >
              <View style={[styles.iconBox, { backgroundColor: COLORS.primaryLight }]}>
                <Building2 size={18} color={COLORS.primary} />
              </View>
              <Text style={styles.rowTitle}>Scheduled Site Visits</Text>
              <ChevronRight size={16} color={COLORS.muted} />
            </Pressable>

            <View style={styles.rowDivider} />

            <Pressable
              style={styles.rowItem}
              onPress={() =>
                Alert.alert("Property Documents", "No property documents available.")
              }
            >
              <View style={[styles.iconBox, { backgroundColor: COLORS.primaryLight }]}>
                <FileText size={18} color={COLORS.primary} />
              </View>
              <Text style={styles.rowTitle}>Property Documents</Text>
              <ChevronRight size={16} color={COLORS.muted} />
            </Pressable>

            <View style={styles.rowDivider} />

            <Pressable
              style={styles.rowItem}
              onPress={() =>
                Alert.alert(
                  "RESTAMP Prime",
                  "Prime Tier Member: Priority access to new project launches and 0% Restamp platform fee benefits."
                )
              }
            >
              <View style={[styles.iconBox, { backgroundColor: COLORS.primaryLight }]}>
                <Award size={18} color={COLORS.primary} />
              </View>
              <Text style={styles.rowTitle}>RESTAMP Prime</Text>
              <Text style={styles.rowValue}>Prime Member</Text>
              <ChevronRight size={16} color={COLORS.muted} />
            </Pressable>
          </View>
        </View>

        {/* Section 2: Preferences */}
        <View style={styles.section}>
          <Text style={styles.sectionHeader}>Preferences</Text>
          <View style={styles.cardGroup}>
            <View style={styles.rowItem}>
              <View style={[styles.iconBox, { backgroundColor: COLORS.primaryLight }]}>
                <Bell size={18} color={COLORS.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>Push Notifications</Text>
                {pushError ? (
                  <Text style={styles.rowErrorSub}>{pushError}</Text>
                ) : pushState.permissionStatus === "denied" ? (
                  <Text style={styles.rowSub}>OS permission denied on this device</Text>
                ) : null}
              </View>
              <Switch
                value={notificationsEnabled}
                onValueChange={handleTogglePushNotifications}
                disabled={pushState.savingPrefs || pushState.registering}
                trackColor={{ false: "#D9D9D9", true: COLORS.primary }}
                thumbColor={COLORS.white}
              />
            </View>

            <View style={styles.rowDivider} />

            <View style={styles.rowItem}>
              <View style={[styles.iconBox, { backgroundColor: COLORS.primaryLight }]}>
                <MapPin size={18} color={COLORS.primary} />
              </View>
              <Text style={styles.rowTitle}>Location Services</Text>
              <Switch
                value={locationEnabled}
                onValueChange={setLocationEnabled}
                trackColor={{ false: "#D9D9D9", true: COLORS.primary }}
                thumbColor={COLORS.white}
              />
            </View>

            <View style={styles.rowDivider} />

            <Pressable style={styles.rowItem} onPress={handleCurrencyChange}>
              <View style={[styles.iconBox, { backgroundColor: COLORS.primaryLight }]}>
                <Banknote size={18} color={COLORS.primary} />
              </View>
              <Text style={styles.rowTitle}>Preferred Currency</Text>
              <Text style={styles.rowValue}>{currency}</Text>
              <ChevronRight size={16} color={COLORS.muted} />
            </Pressable>
          </View>
        </View>

        {/* Section 3: Support & Security */}
        <View style={styles.section}>
          <Text style={styles.sectionHeader}>Support & Security</Text>
          <View style={styles.cardGroup}>
            <Pressable
              style={styles.rowItem}
              onPress={() => Alert.alert("Payment Methods", "No payment methods added.")}
            >
              <View style={[styles.iconBox, { backgroundColor: COLORS.primaryLight }]}>
                <CreditCard size={18} color={COLORS.primary} />
              </View>
              <Text style={styles.rowTitle}>Payment Methods</Text>
              <Text style={styles.rowValue}>–</Text>
              <ChevronRight size={16} color={COLORS.muted} />
            </Pressable>

            <View style={styles.rowDivider} />

            <Pressable
              style={styles.rowItem}
              onPress={() =>
                Alert.alert("Help Center", "Connecting to RESTAMP 24/7 Property Support...")
              }
            >
              <View style={[styles.iconBox, { backgroundColor: COLORS.primaryLight }]}>
                <HelpCircle size={18} color={COLORS.primary} />
              </View>
              <Text style={styles.rowTitle}>Help Center & FAQ</Text>
              <ChevronRight size={16} color={COLORS.muted} />
            </Pressable>
          </View>
        </View>

        {/* Log Out Button */}
        <Pressable style={styles.logoutBtn} onPress={handleLogout}>
          <LogOut size={18} color={COLORS.danger} />
          <Text style={styles.logoutText}>Log Out</Text>
        </Pressable>

        <Text style={styles.appVersion}>RESTAMP v1.0.0 • Built with Expo SDK 57</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 36,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: "700",
    color: COLORS.textPrimary,
  },
  settingsIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  profileCard: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: "#EEF2F6",
    marginBottom: 14,
  },
  profileTopRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
  },
  avatarWrapper: {
    position: "relative",
    marginRight: 14,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.cardBg,
  },
  verifiedBadge: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.primary,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: COLORS.white,
  },
  profileInfo: {
    flex: 1,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 2,
  },
  name: {
    fontSize: 17,
    fontWeight: "700",
    color: COLORS.textPrimary,
  },
  proPill: {
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  proPillText: {
    fontSize: 10.5,
    fontWeight: "600",
    color: COLORS.primary,
  },
  email: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginBottom: 3,
  },
  bio: {
    fontSize: 11.5,
    color: COLORS.muted,
  },
  editProfileBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: "#EFF6FF",
    gap: 6,
  },
  editProfileText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: COLORS.primary,
  },
  statsCard: {
    flexDirection: "row",
    backgroundColor: COLORS.white,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: "#EEF2F6",
    marginBottom: 20,
    alignItems: "center",
  },
  statItem: {
    flex: 1,
    alignItems: "center",
  },
  statNumber: {
    fontSize: 17,
    fontWeight: "700",
    color: COLORS.textPrimary,
    marginBottom: 2,
  },
  statLabel: {
    fontSize: 11,
    color: COLORS.textSecondary,
    fontWeight: "500",
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: COLORS.border,
  },
  section: {
    marginBottom: 20,
  },
  sectionHeader: {
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.textSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: 10,
    marginLeft: 4,
  },
  cardGroup: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },
  rowItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  rowTitle: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: "500",
    color: COLORS.textPrimary,
  },
  rowSub: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  rowErrorSub: {
    fontSize: 11,
    color: COLORS.danger,
    marginTop: 2,
  },
  rowValue: {
    fontSize: 12.5,
    color: COLORS.textSecondary,
    marginRight: 6,
  },
  upcomingBadge: {
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    marginRight: 6,
  },
  upcomingBadgeText: {
    fontSize: 10.5,
    fontWeight: "600",
    color: COLORS.primary,
  },
  rowDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginLeft: 58,
  },
  logoutBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.white,
    borderRadius: 14,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: "#FFCCC7",
    gap: 8,
    marginTop: 6,
    marginBottom: 16,
  },
  logoutText: {
    fontSize: 14,
    fontWeight: "600",
    color: COLORS.danger,
  },
  appVersion: {
    fontSize: 11,
    color: COLORS.muted,
    textAlign: "center",
  },
});