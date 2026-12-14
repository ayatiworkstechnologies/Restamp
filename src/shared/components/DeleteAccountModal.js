/**
 * Shared Delete Account modal across Buyer, Owner, and Dealer profiles.
 *
 * Matches Restamp's existing modal design (`EditProfileModal` & `ConfirmationModal`)
 * while enforcing multi-step confirmation:
 * 1. Review permanent deletion consequences & statutory financial retention.
 * 2. Verify identity via backend 6-digit email OTP (`POST /auth/delete-account/request`)
 *    + explicit typed "DELETE" confirmation (`POST /auth/delete-account/confirm`).
 * 3. Show confirmed deletion status & reference, then clear local credentials and
 *    navigate to Login (`completeDeletedAccountSession`).
 */
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { AlertTriangle, Check, ShieldCheck, Trash2, X } from "./HugeIcon.js";
import COLORS from "../constants/colors.js";
import { useAuth } from "../../features/auth/context/AuthContext.js";
import {
  confirmAuthenticatedAccountDeletion,
  requestAuthenticatedAccountDeletion,
} from "../../features/auth/api/auth.js";
import {
  ACCOUNT_DELETION_DELETED_ITEMS,
  ACCOUNT_DELETION_RESEND_SECONDS,
  ACCOUNT_DELETION_RETAINED_ITEMS,
  formatAccountDeletionError,
  isPermanentDeletionResult,
  isValidDeletionConfirmWord,
  isValidDeletionOtp,
  sanitizeOtpCode,
} from "../utils/accountDeletion.js";

export default function DeleteAccountModal({
  visible,
  onClose,
  onManageEmail,
  emailStatus = null,
}) {
  const { user: authUser, completeDeletedAccountSession } = useAuth();
  const hasVerifiedEmail =
    emailStatus != null
      ? Boolean(emailStatus.email && emailStatus.verified === true)
      : Boolean(authUser && authUser.email && authUser.email_verified === true);

  const [step, setStep] = useState("review"); // "review" | "verify" | "completed"
  const [busy, setBusy] = useState(null); // null | "request" | "confirm"
  const [error, setError] = useState(null);
  const [requestRef, setRequestRef] = useState(null);
  const [maskedEmail, setMaskedEmail] = useState(null);
  const [otpCode, setOtpCode] = useState("");
  const [confirmWord, setConfirmWord] = useState("");
  const [completionInfo, setCompletionInfo] = useState(null);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [clock, setClock] = useState(() => Date.now());

  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (visible) {
      setStep("review");
      setBusy(null);
      setError(null);
      setRequestRef(null);
      setMaskedEmail(null);
      setOtpCode("");
      setConfirmWord("");
      setCompletionInfo(null);
      setCooldownUntil(0);
      inFlightRef.current = false;
    }
  }, [visible]);

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return undefined;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [cooldownUntil]);

  const cooldownLeft = Math.max(0, Math.ceil((cooldownUntil - clock) / 1000));

  const handleClose = () => {
    if (busy) return;
    if (step === "completed") {
      void handleFinishDeleted();
      return;
    }
    onClose?.();
  };

  const handleFinishDeleted = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      onClose?.();
      await completeDeletedAccountSession();
    } finally {
      if (mountedRef.current) {
        inFlightRef.current = false;
      }
    }
  };

  const sendOtpChallenge = async () => {
    if (inFlightRef.current || busy) return;
    inFlightRef.current = true;
    setBusy("request");
    setError(null);
    try {
      const res = await requestAuthenticatedAccountDeletion({ channel: "EMAIL" });
      if (!mountedRef.current) return;
      setRequestRef(res?.request_ref || null);
      setMaskedEmail(res?.masked_destination || null);
      setCooldownUntil(Date.now() + ACCOUNT_DELETION_RESEND_SECONDS * 1000);
      setClock(Date.now());
      setStep("verify");
    } catch (e) {
      if (!mountedRef.current) return;
      setError(formatAccountDeletionError(e, "request"));
      if (e && e.status === 429) {
        setCooldownUntil(Date.now() + ACCOUNT_DELETION_RESEND_SECONDS * 1000);
        setClock(Date.now());
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setBusy(null);
      }
    }
  };

  const handleConfirmDelete = async () => {
    if (inFlightRef.current || busy) return;
    if (!isValidDeletionOtp(otpCode)) {
      setError("Enter the 6-digit verification code sent to your email.");
      return;
    }
    if (!isValidDeletionConfirmWord(confirmWord)) {
      setError("Type DELETE in uppercase to confirm permanent account deletion.");
      return;
    }

    inFlightRef.current = true;
    setBusy("confirm");
    setError(null);
    try {
      const res = await confirmAuthenticatedAccountDeletion({
        code: otpCode,
        confirmationText: confirmWord,
        requestRef,
      });
      if (!mountedRef.current) return;
      if (!isPermanentDeletionResult(res)) {
        setError("Account deletion could not be verified. Your account has not been deleted.");
        return;
      }
      setCompletionInfo(res);
      setStep("completed");
    } catch (e) {
      if (!mountedRef.current) return;
      setError(formatAccountDeletionError(e, "confirm"));
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setBusy(null);
      }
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
            <View style={styles.titleRow}>
              <View
                style={[
                  styles.iconBadge,
                  step === "completed" ? styles.iconBadgeSuccess : styles.iconBadgeDanger,
                ]}
              >
                {step === "completed" ? (
                  <Check size={18} color={COLORS.success} />
                ) : (
                  <Trash2 size={18} color={COLORS.danger} />
                )}
              </View>
              <Text style={styles.title}>
                {step === "completed" ? "Account Deleted" : "Delete Account"}
              </Text>
            </View>
            {step !== "completed" ? (
              <TouchableOpacity
                onPress={handleClose}
                disabled={Boolean(busy)}
                style={styles.closeBtn}
                accessibilityLabel="Close delete account modal"
                activeOpacity={0.7}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            ) : null}
          </View>

          <ScrollView
            style={styles.bodyScroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {step === "review" ? (
              <View>
                <View style={styles.warningBox}>
                  <AlertTriangle size={16} color={COLORS.danger} style={{ marginTop: 2 }} />
                  <Text style={styles.warningBoxText}>
                    This action permanently deletes your RESTAMP account and cannot be undone.
                  </Text>
                </View>

                <Text style={styles.sectionHeading}>What will be deleted or removed</Text>
                {ACCOUNT_DELETION_DELETED_ITEMS.map((item) => (
                  <View key={item} style={styles.bulletRow}>
                    <Text style={styles.bulletDot}>•</Text>
                    <Text style={styles.bulletText}>{item}</Text>
                  </View>
                ))}

                <Text style={[styles.sectionHeading, { marginTop: 14 }]}>
                  What may be anonymized or legally retained
                </Text>
                {ACCOUNT_DELETION_RETAINED_ITEMS.map((item) => (
                  <View key={item} style={styles.bulletRow}>
                    <Text style={styles.bulletDot}>•</Text>
                    <Text style={styles.bulletText}>{item}</Text>
                  </View>
                ))}

                {!hasVerifiedEmail ? (
                  <View style={styles.infoBox}>
                    <Text style={styles.infoBoxText}>
                      Add and verify an email address on your account first so we can send a security verification code to authorize deleting your account.
                    </Text>
                    {onManageEmail ? (
                      <TouchableOpacity
                        style={styles.linkBtn}
                        onPress={() => {
                          onClose?.();
                          onManageEmail();
                        }}
                        activeOpacity={0.75}
                      >
                        <Text style={styles.linkBtnText}>Go to Email & Notifications</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}

                {error ? <Text style={styles.errorText}>{error}</Text> : null}

                <View style={styles.btnRow}>
                  <TouchableOpacity
                    style={styles.cancelBtn}
                    onPress={handleClose}
                    disabled={Boolean(busy)}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.cancelText}>Cancel</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.dangerBtn,
                      (!hasVerifiedEmail || Boolean(busy)) && styles.btnDisabled,
                    ]}
                    onPress={sendOtpChallenge}
                    disabled={!hasVerifiedEmail || Boolean(busy)}
                    activeOpacity={0.8}
                  >
                    {busy === "request" ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.dangerText}>Send OTP</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            ) : step === "verify" ? (
              <View>
                <View style={styles.otpBanner}>
                  <ShieldCheck size={16} color={COLORS.primary} style={{ marginTop: 1 }} />
                  <Text style={styles.otpBannerText}>
                    {maskedEmail
                      ? `We sent a 6-digit verification code to ${maskedEmail}. Enter it below to confirm.`
                      : "Enter the 6-digit verification code sent to your registered email."}
                  </Text>
                </View>

                <View style={styles.inputGroup}>
                  <View style={styles.labelRow}>
                    <Text style={styles.inputLabel}>6-Digit Verification Code</Text>
                    <TouchableOpacity
                      onPress={sendOtpChallenge}
                      disabled={cooldownLeft > 0 || Boolean(busy)}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.resendLink,
                          (cooldownLeft > 0 || Boolean(busy)) && styles.resendLinkDisabled,
                        ]}
                      >
                        {cooldownLeft > 0 ? `Resend in ${cooldownLeft}s` : "Resend OTP"}
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <TextInput
                    style={styles.textInput}
                    value={otpCode}
                    onChangeText={(text) => {
                      setOtpCode(sanitizeOtpCode(text));
                      if (error) setError(null);
                    }}
                    placeholder="Enter 6-digit OTP"
                    placeholderTextColor="#94A3B8"
                    keyboardType="number-pad"
                    maxLength={6}
                    editable={!busy}
                    underlineColorAndroid="transparent"
                  />
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.inputLabel}>Type DELETE to confirm</Text>
                  <TextInput
                    style={styles.textInput}
                    value={confirmWord}
                    onChangeText={(text) => {
                      setConfirmWord(text);
                      if (error) setError(null);
                    }}
                    placeholder="DELETE"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="characters"
                    autoCorrect={false}
                    editable={!busy}
                    underlineColorAndroid="transparent"
                  />
                </View>

                {error ? <Text style={styles.errorText}>{error}</Text> : null}

                <View style={styles.btnRow}>
                  <TouchableOpacity
                    style={styles.cancelBtn}
                    onPress={() => {
                      if (busy) return;
                      setError(null);
                      setStep("review");
                    }}
                    disabled={Boolean(busy)}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.cancelText}>Back</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.dangerBtn,
                      (Boolean(busy) ||
                        !isValidDeletionOtp(otpCode) ||
                        !isValidDeletionConfirmWord(confirmWord)) &&
                        styles.btnDisabled,
                    ]}
                    onPress={handleConfirmDelete}
                    disabled={
                      Boolean(busy) ||
                      !isValidDeletionOtp(otpCode) ||
                      !isValidDeletionConfirmWord(confirmWord)
                    }
                    activeOpacity={0.8}
                  >
                    {busy === "confirm" ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.dangerText}>Delete Forever</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View>
                <Text style={styles.completedText}>
                  Your RESTAMP account has been permanently deleted. Personal profile details, login identities, push tokens, and active sessions have been erased or anonymized.
                </Text>
                {completionInfo?.request_ref ? (
                  <View style={styles.refBox}>
                    <Text style={styles.refLabel}>Request Reference</Text>
                    <Text style={styles.refValue}>{completionInfo.request_ref}</Text>
                    <Text style={styles.refStatus}>Status: {completionInfo.status}</Text>
                  </View>
                ) : null}

                <TouchableOpacity
                  style={[styles.primaryDoneBtn, { marginTop: 14 }]}
                  onPress={handleFinishDeleted}
                  activeOpacity={0.85}
                >
                  <Text style={styles.dangerText}>Done</Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  sheet: {
    width: "100%",
    maxWidth: 420,
    maxHeight: "88%",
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
    marginBottom: 16,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  iconBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBadgeDanger: {
    backgroundColor: "#FEE2E2",
  },
  iconBadgeSuccess: {
    backgroundColor: "#DCFCE7",
  },
  title: {
    fontSize: 18,
    fontWeight: "600",
    color: COLORS.textDark,
  },
  closeBtn: {
    padding: 4,
  },
  bodyScroll: {
    flexGrow: 0,
  },
  warningBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  warningBoxText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "500",
    color: "#991B1B",
  },
  sectionHeading: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.textDark,
    marginBottom: 6,
  },
  bulletRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 4,
  },
  bulletDot: {
    fontSize: 13,
    color: "#64748B",
    marginRight: 6,
    lineHeight: 18,
  },
  bulletText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    color: "#475569",
  },
  infoBox: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: 12,
    padding: 12,
    marginTop: 12,
  },
  infoBoxText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: "#1E3A8A",
  },
  linkBtn: {
    marginTop: 8,
    alignSelf: "flex-start",
  },
  linkBtnText: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.primary,
  },
  otpBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  otpBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    color: "#1E3A8A",
  },
  inputGroup: {
    marginBottom: 14,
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
  resendLink: {
    fontSize: 12.5,
    fontWeight: "600",
    color: COLORS.primary,
    marginBottom: 6,
  },
  resendLinkDisabled: {
    color: "#94A3B8",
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
  errorText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.danger,
    marginTop: 4,
    marginBottom: 10,
  },
  btnRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 10,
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
  dangerBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: COLORS.danger,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryDoneBtn: {
    width: "100%",
    height: 44,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  btnDisabled: {
    opacity: 0.5,
  },
  dangerText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  completedText: {
    fontSize: 13.5,
    lineHeight: 20,
    color: "#334155",
    marginBottom: 12,
  },
  refBox: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  refLabel: {
    fontSize: 11.5,
    color: "#64748B",
    textTransform: "uppercase",
    fontWeight: "600",
  },
  refValue: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.textDark,
  },
  refStatus: {
    fontSize: 12.5,
    color: COLORS.success,
    fontWeight: "600",
  },
});
