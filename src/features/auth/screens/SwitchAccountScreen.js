import React, { useEffect, useMemo, useRef, useState } from "react";
import { StatusBar, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../context/AuthContext.js";
import { reconcileSwitchAccountSelection, resolveSwitchAccountState } from "../loginRouting.js";
import { switchAccountRole } from "../../../shared/api/users.js";
import RoleSelectionView from "../components/RoleSelectionView.js";

const CARD_MAX_WIDTH = 480;

/**
 * Shared role-switching screen reachable from Buyer, Owner, and Dealer Profile
 * ("Settings & Account" -> "Switch Account"). Reuses the post-login
 * RoleSelectionView design and switches the authenticated mode without logout
 * or OTP re-verification.
 */
export default function SwitchAccountScreen({ navigation }) {
  const auth = useAuth();
  const { user, refreshMe } = auth;

  const { availableRoles, currentRole, defaultRole } = useMemo(
    () => resolveSwitchAccountState(user),
    [user]
  );

  const [selectedRole, setSelectedRole] = useState(defaultRole);
  const [busy, setBusy] = useState(false);
  const userTouchedRef = useRef(false);
  const prevSyncedRoleRef = useRef(defaultRole);
  const latestDefaultRoleRef = useRef(defaultRole);
  latestDefaultRoleRef.current = defaultRole;

  // Always reset selection to the authoritative active role on entry/focus
  // and refresh `/auth/me` without disturbing tokens.
  useEffect(() => {
    const resetToActiveRole = () => {
      userTouchedRef.current = false;
      prevSyncedRoleRef.current = latestDefaultRoleRef.current;
      setSelectedRole(latestDefaultRoleRef.current);
      refreshMe?.().catch?.(() => {});
    };

    resetToActiveRole();
    const unsubscribe = navigation?.addListener?.("focus", resetToActiveRole);
    return typeof unsubscribe === "function" ? unsubscribe : undefined;
  }, [navigation, refreshMe]);

  useEffect(() => {
    setSelectedRole((prev) =>
      reconcileSwitchAccountSelection({
        prevSelected: prev,
        defaultRole,
        availableRoles,
        prevSyncedRole: prevSyncedRoleRef.current,
        userTouched: userTouchedRef.current,
      })
    );
    prevSyncedRoleRef.current = defaultRole;
  }, [availableRoles, defaultRole]);

  const handleSelectRole = (roleCode) => {
    userTouchedRef.current = true;
    setSelectedRole(roleCode);
  };

  const handleBack = () => {
    if (navigation?.canGoBack?.()) {
      navigation.goBack();
    }
  };

  const handleContinue = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await switchAccountRole({
        navigation,
        auth,
        selectedRole,
        currentRole,
        availableRoles,
      });
      if (result?.reason === "unavailable_role") {
        userTouchedRef.current = false;
        setSelectedRole(defaultRole);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <View style={styles.wrapper}>
        <RoleSelectionView
          title="Switch Account"
          subtitle="Which RESTAMP experience would you like to continue with?"
          roles={availableRoles}
          selectedRole={selectedRole}
          onSelectRole={handleSelectRole}
          onBack={handleBack}
          onContinue={handleContinue}
          busy={busy}
          busyLabel="Switching..."
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  wrapper: {
    flex: 1,
    maxWidth: CARD_MAX_WIDTH,
    width: "100%",
    alignSelf: "center",
    backgroundColor: "#FFFFFF",
  },
});

