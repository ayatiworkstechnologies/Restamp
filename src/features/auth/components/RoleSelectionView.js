import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { ScrollView } from "../../../shared/components/KeyboardSafe.js";
import { ChevronLeft } from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import { ROLE_OPTION_META } from "../loginRouting.js";

/**
 * Shared role-selection view used by post-login multi-role selection
 * ("Choose how to continue") and Profile -> Switch Account.
 */
export default function RoleSelectionView({
  title,
  subtitle,
  roles = [],
  selectedRole,
  onSelectRole,
  onBack,
  onContinue,
  busy = false,
  busyLabel = "Opening...",
  continueLabel = "Continue",
}) {
  const canSubmit = Boolean(selectedRole && roles.includes(selectedRole) && !busy);

  return (
    <View style={styles.flowContainer}>
      <View style={styles.flowTopBar}>
        {typeof onBack === "function" ? (
          <TouchableOpacity
            onPress={onBack}
            style={styles.backButton}
            activeOpacity={0.7}
            accessibilityLabel="Go back"
          >
            <ChevronLeft size={26} color="#0F172A" />
          </TouchableOpacity>
        ) : (
          <View style={styles.backButton} />
        )}
        <View style={{ flex: 1 }} />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.lgFlowBody}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.lgTitle}>{title}</Text>
        <Text style={styles.lgSub}>{subtitle}</Text>

        <View style={{ marginTop: 22 }}>
          {roles.map((roleCode) => {
            const meta = ROLE_OPTION_META[roleCode];
            if (!meta) return null;
            const on = selectedRole === roleCode;
            return (
              <TouchableOpacity
                key={roleCode}
                style={[styles.lgRoleCard, on && styles.lgRoleCardOn]}
                onPress={() => onSelectRole?.(roleCode)}
                activeOpacity={0.85}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
              >
                <View style={[styles.lgRadio, on && styles.lgRadioOn]}>
                  {on ? <View style={styles.lgRadioDot} /> : null}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.lgRoleTitle}>{meta.title}</Text>
                  <Text style={styles.lgRoleSub}>{meta.sub}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>

      <View style={styles.lgFooter}>
        <TouchableOpacity
          style={[styles.lgPrimaryBtn, !canSubmit && styles.lgPrimaryBtnDisabled]}
          onPress={onContinue}
          disabled={!canSubmit}
          activeOpacity={0.88}
        >
          <Text style={styles.lgPrimaryBtnText}>
            {busy ? busyLabel : continueLabel}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flowContainer: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    justifyContent: "space-between",
  },
  flowTopBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 8,
    height: 52,
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  lgFlowBody: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 18,
    paddingBottom: 24,
  },
  lgTitle: {
    fontSize: 31,
    lineHeight: 38,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.6,
  },
  lgSub: {
    fontSize: 15.5,
    lineHeight: 22,
    color: "#475569",
    marginTop: 10,
  },
  lgRoleCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 12,
    backgroundColor: "#FFFFFF",
  },
  lgRoleCardOn: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
  },
  lgRadio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: "#94A3B8",
    alignItems: "center",
    justifyContent: "center",
  },
  lgRadioOn: {
    borderColor: COLORS.primary,
  },
  lgRadioDot: {
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: COLORS.primary,
  },
  lgRoleTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#0F172A",
  },
  lgRoleSub: {
    fontSize: 13.5,
    color: "#475569",
    marginTop: 2,
  },
  lgFooter: {
    paddingHorizontal: 24,
    paddingBottom: 14,
  },
  lgPrimaryBtn: {
    height: 54,
    borderRadius: 100,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 24,
  },
  lgPrimaryBtnDisabled: {
    opacity: 0.45,
  },
  lgPrimaryBtnText: {
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "600",
  },
});

