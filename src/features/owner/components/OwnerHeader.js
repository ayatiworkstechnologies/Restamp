import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Bell, ArrowLeft } from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import InitialsAvatar from "../../../shared/components/InitialsAvatar.js";
import { useOwner } from "../context/OwnerContext.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import { enterBuyerFlow } from "../../../shared/api/users.js";
import { useNavigation } from "@react-navigation/native";
import { useNotificationBadge } from "../../../shared/data/useNotifications.js";

export default function OwnerHeader({
  title,
  subtitle,
  greeting = false,
  showBack = false,
  showBuyerBack = false,
  onBack,
  rightAction,
  unreadCount: unreadCountProp,
}) {
  const { ownerProfile } = useOwner();
  const auth = useAuth();
  const navigation = useNavigation();
  // Real server unread count (no placeholder number); an explicit prop wins.
  const liveUnreadCount = useNotificationBadge();
  const unreadCount = typeof unreadCountProp === "number" ? unreadCountProp : liveUnreadCount;

  const handleProfilePress = () => {
    navigation.navigate("Profile");
  };

  const handleBackToBuyer = async () => {
    await enterBuyerFlow(navigation, auth);
  };

  return (
    <View style={styles.container}>
      <View style={styles.leftContainer}>
        {showBack ? (
          <TouchableOpacity
            style={styles.backButton}
            onPress={onBack || (() => navigation.goBack())}
            activeOpacity={0.7}
          >
            <ArrowLeft size={22} color={COLORS.textDark} />
          </TouchableOpacity>
        ) : showBuyerBack ? (
          <TouchableOpacity
            style={styles.buyerBackButton}
            onPress={handleBackToBuyer}
            activeOpacity={0.75}
          >
            <ArrowLeft size={16} color={COLORS.primary} strokeWidth={2.4} />
            <Text style={styles.buyerBackText}>Buyer</Text>
          </TouchableOpacity>
        ) : null}

        <View style={styles.titleWrapper}>

          {greeting ? (
            <>
              <Text style={styles.greetingText}>
                Good Morning{ownerProfile.firstName ? `, ${ownerProfile.firstName}` : ""} 👋
              </Text>
              <Text style={styles.subGreetingText}>RESTAMP Owner Partner</Text>
            </>
          ) : (
            <>
              <Text style={styles.titleText}>{title}</Text>
              {subtitle && <Text style={styles.subtitleText}>{subtitle}</Text>}
            </>
          )}
        </View>
      </View>

      <View style={styles.rightContainer}>
        {rightAction ? (
          rightAction
        ) : (
          <View style={styles.actionsRow}>
            <TouchableOpacity
              style={styles.iconBtn}
              activeOpacity={0.75}
              onPress={() => navigation.navigate("Notifications")}
            >
              <Bell size={20} color={COLORS.textDark} />
              {unreadCount > 0 && (
                <View style={styles.unreadBadge}>
                  <Text style={styles.unreadText}>{unreadCount > 99 ? "99+" : unreadCount}</Text>
                </View>
              )}
            </TouchableOpacity>

              <TouchableOpacity
                style={styles.avatarBtn}
                activeOpacity={0.8}
                onPress={handleProfilePress}
              >
                <InitialsAvatar
                  name={ownerProfile.name}
                  uri={ownerProfile.avatar}
                  style={styles.avatarImg}
                  iconSize={18}
                />
                <View style={styles.onlineDot} />
              </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  leftContainer: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "#F8FAFC",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  buyerBackButton: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    marginRight: 12,
  },
  buyerBackText: {
    fontSize: 12,
    fontWeight: "500",
    color: COLORS.primary,
    marginLeft: 3,
  },
  titleWrapper: {

    flex: 1,
  },
  greetingText: {
    fontSize: 20,
    fontWeight: "500",
    color: COLORS.textDark,
    letterSpacing: -0.3,
  },
  subGreetingText: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
    fontWeight: "400",
  },
  titleText: {
    fontSize: 20,
    fontWeight: "500",
    color: COLORS.textDark,
    letterSpacing: -0.3,
  },
  subtitleText: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
    fontWeight: "400",
  },
  rightContainer: {
    marginLeft: 12,
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#F8FAFC",
    justifyContent: "center",
    alignItems: "center",
    position: "relative",
  },
  unreadBadge: {
    position: "absolute",
    top: 6,
    right: 6,
    backgroundColor: COLORS.danger,
    borderRadius: 6,
    minWidth: 14,
    height: 14,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 2,
  },
  unreadText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "500",
  },
  avatarBtn: {
    position: "relative",
  },
  avatarImg: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: COLORS.primaryLight,
  },
  onlineDot: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.success,
    borderWidth: 1.5,
    borderColor: "#FFFFFF",
  },
});
