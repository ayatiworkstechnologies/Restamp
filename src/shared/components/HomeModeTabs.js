// "Find a Property | My Properties" sliding role switch shown above the
// search bar on Buyer Home and Owner Home.
// Preserves the two-segment sliding pill interaction with smooth native
// Animated thumb transition, synchronous double-tap ref guard, busy/disabled
// accessibility state, entitlement pre-check, and rollback on API failure.
import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Animated,
  ActivityIndicator,
  Alert,
} from "react-native";
import COLORS from "../constants/colors.js";
import { useAuth } from "../../features/auth/context/AuthContext.js";
import { useRequireAuth } from "../../features/auth/useRequireAuth.js";
import { enterBuyerFlow, enterOwnerFlow } from "../api/users.js";

const TABS = [
  { mode: "buyer", role: "BUYER", label: "Find a Property" },
  { mode: "owner", role: "OWNER", label: "My Properties" },
];

const TRACK_PADDING = 4;

export default function HomeModeTabs({ mode, navigation }) {
  const auth = useAuth();
  const requireAuth = useRequireAuth(navigation);
  // Highlights/slides to the tapped tab while the server confirms the role.
  const [pendingMode, setPendingMode] = useState(null);
  const switchingRef = useRef(false);
  const [trackWidth, setTrackWidth] = useState(0);
  const activeMode = pendingMode || (mode === "owner" ? "owner" : "buyer");
  const activeIndex = activeMode === "owner" ? 1 : 0;

  const slideAnim = useRef(new Animated.Value(activeIndex)).current;

  useEffect(() => {
    Animated.spring(slideAnim, {
      toValue: activeIndex,
      useNativeDriver: true,
      tension: 210,
      friction: 22,
    }).start();
  }, [activeIndex, slideAnim]);

  const segmentWidth =
    trackWidth > TRACK_PADDING * 2 ? (trackWidth - TRACK_PADDING * 2) / 2 : 0;
  const thumbTranslateX = slideAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, segmentWidth],
  });

  const switchTo = async (target) => {
    if (switchingRef.current) return;
    const targetRole = target === "owner" ? "OWNER" : "BUYER";
    const avail = auth?.user?.available_roles;
    if (Array.isArray(avail) && avail.length > 0 && !avail.includes(targetRole)) {
      Alert.alert(
        "Role Unavailable",
        `Your account does not currently have ${targetRole === "OWNER" ? "Owner" : "Buyer"} access enabled.`
      );
      return;
    }

    switchingRef.current = true;
    setPendingMode(target);
    try {
      const ok =
        target === "owner"
          ? await enterOwnerFlow(navigation, auth, "Home")
          : await enterBuyerFlow(navigation, auth);
      if (!ok) {
        // Flow helper already showed the backend error; slide thumb back.
        setPendingMode(null);
      }
    } catch {
      Alert.alert(
        "Role Switch Failed",
        "Could not switch modes right now. Please try again."
      );
      setPendingMode(null);
    } finally {
      switchingRef.current = false;
      setPendingMode(null);
    }
  };

  const handlePress = (target) => {
    if (switchingRef.current || pendingMode || target === mode) return;
    requireAuth(() => switchTo(target));
  };

  return (
    <View style={styles.wrapper}>
      <View
        style={styles.track}
        accessibilityRole="tablist"
        onLayout={(e) => {
          const w = e?.nativeEvent?.layout?.width || 0;
          if (w > 0 && Math.abs(w - trackWidth) > 0.5) {
            setTrackWidth(w);
          }
        }}
      >
        {segmentWidth > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.thumb,
              {
                width: segmentWidth,
                transform: [{ translateX: thumbTranslateX }],
              },
            ]}
          />
        ) : null}
        {TABS.map(({ mode: tabMode, label }) => {
          const isActive = activeMode === tabMode;
          const isBusy = pendingMode === tabMode;
          const isDisabled = Boolean(pendingMode);
          return (
            <TouchableOpacity
              key={tabMode}
              style={[
                styles.tab,
                segmentWidth === 0 && isActive && styles.tabActiveFallback,
              ]}
              activeOpacity={0.85}
              disabled={isDisabled}
              onPress={() => handlePress(tabMode)}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityHint={
                isActive
                  ? `Currently viewing ${label}`
                  : `Switch to ${label}`
              }
              accessibilityState={{
                selected: isActive,
                disabled: isDisabled,
                busy: isBusy,
              }}
            >
              {isBusy ? (
                <View style={styles.busyRow}>
                  <ActivityIndicator size="small" color={COLORS.textDark} />
                  <Text style={[styles.label, styles.labelActive]} numberOfLines={1}>
                    {label}
                  </Text>
                </View>
              ) : (
                <Text
                  style={[styles.label, isActive && styles.labelActive]}
                  numberOfLines={1}
                >
                  {label}
                </Text>
              )}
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
    position: "relative",
    backgroundColor: COLORS.pillGray,
    borderRadius: 27,
    height: 54,
    padding: TRACK_PADDING,
  },
  thumb: {
    position: "absolute",
    top: TRACK_PADDING,
    left: TRACK_PADDING,
    height: 46,
    borderRadius: 23,
    backgroundColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 2,
  },
  tab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    height: 46,
    borderRadius: 23,
    zIndex: 1,
  },
  tabActiveFallback: {
    backgroundColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 2,
  },
  busyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  label: {
    fontSize: 13.5,
    fontWeight: "600",
    color: COLORS.muted,
    letterSpacing: -0.2,
  },
  labelActive: { color: COLORS.textDark },
});
