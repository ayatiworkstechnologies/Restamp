// "Find a Property | My Properties" switch shown above the search bar on the
// Buyer Home and the Owner Home.
import React, { useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import COLORS from "../constants/colors.js";
import { useAuth } from "../../features/auth/context/AuthContext.js";
import { useRequireAuth } from "../../features/auth/useRequireAuth.js";
import { enterBuyerFlow, enterOwnerFlow } from "../api/users.js";

const TABS = [
  { mode: "buyer", label: "Find a Property" },
  { mode: "owner", label: "My Properties" },
];

export default function HomeModeTabs({ mode, navigation }) {
  const auth = useAuth();
  const requireAuth = useRequireAuth(navigation);
  // Highlights the tapped tab at once, while the server confirms the role.
  const [pendingMode, setPendingMode] = useState(null);
  const activeMode = pendingMode || mode;

  const switchTo = async (target) => {
    setPendingMode(target);
    try {
      if (target === "owner") await enterOwnerFlow(navigation, auth, "Home");
      else await enterBuyerFlow(navigation, auth);
    } finally {
      // On failure the flow helpers show the error and this page stays open.
      setPendingMode(null);
    }
  };

  const handlePress = (target) => {
    if (pendingMode || target === mode) return;
    requireAuth(() => switchTo(target));
  };

  return (
    <View style={styles.wrapper}>
      <View style={styles.track} accessibilityRole="tablist">
        {TABS.map(({ mode: tabMode, label }) => {
          const isActive = activeMode === tabMode;
          return (
            <TouchableOpacity
              key={tabMode}
              style={[styles.tab, isActive && styles.tabActive]}
              activeOpacity={0.85}
              onPress={() => handlePress(tabMode)}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
            >
              <Text style={[styles.label, isActive && styles.labelActive]} numberOfLines={1}>
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
  },
  track: {
    flexDirection: "row",
    backgroundColor: COLORS.pillGray,
    borderRadius: 27,
    height: 54,
    padding: 4,
    gap: 4,
  },
  tab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    height: 46,
    borderRadius: 23,
  },
  tabActive: {
    backgroundColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 2,
  },
  label: { fontSize: 13.5, fontWeight: "600", color: COLORS.muted, letterSpacing: -0.2 },
  labelActive: { color: COLORS.textDark },
});
