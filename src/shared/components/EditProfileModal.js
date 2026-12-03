/**
 * Shared Edit Profile modal across Buyer, Owner, and Dealer roles.
 *
 * - Full Name: validates against backend constraints (trimmed 1..255 chars)
 *   and saves via AuthContext.saveProfileName (PATCH /users/me). Errors stay
 *   visible inside the modal; the modal only closes once the server confirms.
 * - Phone Number: strictly read-only here (phone identities require OTP).
 * - Email Address: preserves real server verification state (/users/me/email)
 *   and links directly to the shared EmailSettings verification flow.
 */
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Lock, ShieldCheck, X } from "./HugeIcon.js";
import COLORS from "../constants/colors.js";
import { useAuth } from "../../features/auth/context/AuthContext.js";
import {
  PROFILE_NAME_MAX_LENGTH,
  formatProfileEmailSummary,
  formatProfileSaveError,
  initialProfileNameDraft,
  submitProfileNameEdit,
} from "../utils/profileEdit.js";

export default function EditProfileModal({
  visible,
  onClose,
  onManageEmail,
  emailStatus = null,
  currentName,
  phone,
}) {
  const { user: authUser, saveProfileName } = useAuth();
  const resolvedPhone = phone ?? authUser?.phone ?? "";
  const resolvedName = currentName ?? authUser?.name ?? "";

  const [fullName, setFullName] = useState("");
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setFullName(initialProfileNameDraft(resolvedName, resolvedPhone));
      setError(null);
      setSaving(false);
    }
  }, [visible, resolvedName, resolvedPhone]);

  const emailSummary = formatProfileEmailSummary(emailStatus, authUser);

  const handleClose = () => {
    if (saving) return;
    onClose?.();
  };

  const handleSave = async () => {
    if (saving) return;
    setError(null);
    setSaving(true);
    try {
      const outcome = await submitProfileNameEdit({
        draft: fullName,
        saveProfileName,
      });
      if (!outcome.ok) {
        setError(outcome.error);
        return;
      }
      onClose?.();
    } catch (e) {
      setError(formatProfileSaveError(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={Boolean(visible)}
      animationType="fade"
      transparent={true}
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "padding"}
        style={styles.backdrop}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Edit Profile</Text>
            <TouchableOpacity
              onPress={handleClose}
              disabled={saving}
              style={styles.closeBtn}
              accessibilityLabel="Close edit profile"
              activeOpacity={0.7}
            >
              <X size={20} color="#64748B" />
            </TouchableOpacity>
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Full Name</Text>
            <TextInput
              style={styles.textInput}
              value={fullName}
              onChangeText={(text) => {
                setFullName(text);
                if (error) setError(null);
              }}
              placeholder="Enter your full name"
              placeholderTextColor="#94A3B8"
              maxLength={PROFILE_NAME_MAX_LENGTH}
              autoFocus
              editable={!saving}
              returnKeyType="done"
              onSubmitEditing={handleSave}
              underlineColorAndroid="transparent"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Phone Number</Text>
            <View style={[styles.textInput, styles.lockedBox]}>
              <Text
                style={[
                  styles.lockedValue,
                  !resolvedPhone && styles.placeholderText,
                ]}
                numberOfLines={1}
              >
                {resolvedPhone || "No phone number"}
              </Text>
              <Lock size={15} color="#64748B" />
            </View>
            <Text style={styles.helperText}>
              Verified login number — phone changes require OTP verification.
            </Text>
          </View>

          <View style={styles.inputGroup}>
            <View style={styles.labelRow}>
              <Text style={styles.inputLabelInline}>Email Address</Text>
              {emailSummary.email ? (
                <View
                  style={[
                    styles.statusPill,
                    emailSummary.verified
                      ? styles.statusPillVerified
                      : styles.statusPillPending,
                  ]}
                >
                  {emailSummary.verified ? (
                    <ShieldCheck size={11} color="#15803D" style={{ marginRight: 3 }} />
                  ) : null}
                  <Text
                    style={[
                      styles.statusPillText,
                      emailSummary.verified
                        ? styles.statusPillTextVerified
                        : styles.statusPillTextPending,
                    ]}
                  >
                    {emailSummary.statusLabel}
                  </Text>
                </View>
              ) : null}
            </View>

            <TouchableOpacity
              style={[styles.textInput, styles.emailManageBox]}
              onPress={() => {
                if (saving || typeof onManageEmail !== "function") return;
                onManageEmail();
              }}
              disabled={saving || typeof onManageEmail !== "function"}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Manage email address"
            >
              <Text
                style={[
                  styles.emailManageValue,
                  !emailSummary.email && styles.placeholderText,
                ]}
                numberOfLines={1}
              >
                {emailSummary.email || "Not added"}
              </Text>
              {typeof onManageEmail === "function" ? (
                <Text style={styles.emailManageAction}>
                  {emailSummary.actionLabel}
                </Text>
              ) : null}
            </TouchableOpacity>
          </View>

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <View style={styles.btnRow}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={handleClose}
              disabled={saving}
              activeOpacity={0.8}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
              onPress={handleSave}
              disabled={saving}
              activeOpacity={0.85}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.saveText}>Save Changes</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  sheet: {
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
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 20,
  },
  title: {
    fontSize: 18,
    fontWeight: "600",
    color: COLORS.textDark,
  },
  closeBtn: {
    padding: 4,
  },
  inputGroup: {
    marginBottom: 16,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: "500",
    color: COLORS.textDark,
    marginBottom: 6,
  },
  inputLabelInline: {
    fontSize: 13,
    fontWeight: "500",
    color: COLORS.textDark,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  statusPillVerified: {
    backgroundColor: "#DCFCE7",
  },
  statusPillPending: {
    backgroundColor: "#FEF3C7",
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: "600",
  },
  statusPillTextVerified: {
    color: "#15803D",
  },
  statusPillTextPending: {
    color: "#B45309",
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
  lockedBox: {
    backgroundColor: "#F1F5F9",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  lockedValue: {
    flex: 1,
    fontSize: 14,
    color: "#475569",
    marginRight: 8,
  },
  helperText: {
    fontSize: 11.5,
    color: "#64748B",
    marginTop: 5,
    lineHeight: 16,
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
  placeholderText: {
    color: "#94A3B8",
  },
  emailManageAction: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.primary,
  },
  errorText: {
    fontSize: 13,
    color: COLORS.danger || "#DC2626",
    marginBottom: 10,
  },
  btnRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 6,
  },
  cancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: {
    fontSize: 14,
    fontWeight: "500",
    color: COLORS.textDark,
  },
  saveBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtnDisabled: {
    opacity: 0.75,
  },
  saveText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#FFFFFF",
  },
});
