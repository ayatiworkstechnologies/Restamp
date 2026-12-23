import React from "react";
import { StatusBar, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ShieldAlert, LogOut, RefreshCw } from "lucide-react-native";
import { useAuth } from "../../auth/context/AuthContext.js";
import { resolveSwitchAccountState } from "../../auth/loginRouting.js";
import { DEALER_UNAVAILABLE_MESSAGE } from "../../../shared/constants/features.js";
import COLORS from "../../../shared/constants/colors.js";

/**
 * Shown when an existing Dealer (BROKER) account signs in or navigates to a
 * Dealer route while DEALER_ENABLED is false. Preserves the account and its
 * historical role/records without silently converting it to Buyer or Owner.
 */
export default function DealerUnavailableScreen({ navigation }) {
  const { user, logout } = useAuth();
  const { availableRoles } = resolveSwitchAccountState(user);
  const canSwitchToOtherRole = availableRoles.some((r) => r === "BUYER" || r === "OWNER");

  const handleSwitch = () => {
    navigation?.navigate?.("SwitchAccount");
  };

  const handleLogout = async () => {
    await logout?.();
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <View style={styles.card} accessibilityRole="alert">
        <View style={styles.iconCircle}>
          <ShieldAlert size={30} color="#D97706" />
        </View>
        <Text style={styles.title}>Dealer Services Unavailable</Text>
        <Text style={styles.body}>{DEALER_UNAVAILABLE_MESSAGE}</Text>

        {canSwitchToOtherRole ? (
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={handleSwitch}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <RefreshCw size={16} color="#FFFFFF" />
            <Text style={styles.primaryBtnText}>Switch Account Role</Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          style={styles.secondaryBtn}
          onPress={handleLogout}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <LogOut size={16} color="#334155" />
          <Text style={styles.secondaryBtnText}>Sign Out</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#FDE68A",
    padding: 28,
    alignItems: "center",
    shadowColor: "#0F172A",
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "#FFFBEB",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: "800",
    color: "#0F172A",
    textAlign: "center",
    marginBottom: 10,
  },
  body: {
    fontSize: 14,
    lineHeight: 21,
    color: "#475569",
    textAlign: "center",
    marginBottom: 24,
  },
  primaryBtn: {
    width: "100%",
    height: 46,
    borderRadius: 14,
    backgroundColor: COLORS.primary || "#087ED9",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginBottom: 10,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  secondaryBtn: {
    width: "100%",
    height: 46,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#334155",
  },
});
