import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Switch,
  ActivityIndicator,
  Alert,
  StatusBar,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import { ScrollView } from "../../../shared/components/KeyboardSafe.js";
import { ArrowLeft, Mail, ShieldCheck, Bell } from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import {
  fetchEmailStatus,
  removeEmailAddress,
  requestEmailChange,
  saveEmailPreferences,
  verifyEmailChange,
} from "../../../shared/api/email.js";
import {
  EMAIL_PREFERENCE_ITEMS,
  MANDATORY_EMAIL_NOTE,
  RESEND_COOLDOWN_SECONDS,
  emailErrorMessage,
  emailStatusLabel,
  isCodeShape,
  normalizeEmailInput,
  toEmailStatus,
  validateNewEmailChange,
} from "../../../shared/data/emailCore.js";

/**
 * Email & notifications — ONE screen shared by Buyer, Owner and Dealer profiles.
 *
 * - Email updates use a real 2-step SMTP OTP verification flow:
 *   1. Enter new email -> POST /users/me/email/change/request (queues SMTP OTP to new email)
 *   2. Enter 6-digit OTP -> POST /users/me/email/change/verify (updates email only after verification)
 * - Existing email remains unchanged until verification succeeds.
 * - Development OTP codes are never requested, accepted, or displayed here.
 */
export default function EmailSettingsScreen({ navigation }) {
  const { user, isAuthenticated, refreshMe } = useAuth();
  const userId = isAuthenticated && user ? user.id : null;

  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [emailInput, setEmailInput] = useState("");
  const [pendingNewEmail, setPendingNewEmail] = useState(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(null); // "change_request" | "change_resend" | "change_verify" | "prefs" | "remove"
  const [notice, setNotice] = useState(null); // { type: "success" | "error", text }
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [clock, setClock] = useState(() => Date.now());

  // Bumped when the account changes: results of older requests are dropped.
  const accountEpoch = useRef(0);
  const loadSeq = useRef(0);

  useEffect(() => {
    accountEpoch.current += 1;
    setStatus(null);
    setEmailInput("");
    setPendingNewEmail(null);
    setCode("");
    setNotice(null);
    setBusy(null);
    setCooldownUntil(0);
    setLoading(true);
  }, [userId]);

  const apply = useCallback((raw) => {
    const next = toEmailStatus(raw);
    setStatus(next);
    return next;
  }, []);

  const load = useCallback(() => {
    if (userId == null) return;
    const epoch = accountEpoch.current;
    const seq = ++loadSeq.current;
    setLoadError(null);
    fetchEmailStatus().then(
      (raw) => {
        if (accountEpoch.current !== epoch || loadSeq.current !== seq) return;
        apply(raw);
        setLoading(false);
      },
      (e) => {
        if (accountEpoch.current !== epoch || loadSeq.current !== seq) return;
        setLoadError(emailErrorMessage(e, "load"));
        setLoading(false);
      }
    );
  }, [userId, apply]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // Resend cooldown ticker (the server enforces the real limit).
  useEffect(() => {
    if (cooldownUntil <= Date.now()) return undefined;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [cooldownUntil]);
  const cooldownLeft = Math.max(0, Math.ceil((cooldownUntil - clock) / 1000));

  const startCooldown = () => {
    setClock(Date.now());
    setCooldownUntil(Date.now() + RESEND_COOLDOWN_SECONDS * 1000);
  };

  const run = async (action, request, onSuccess) => {
    if (busy) return;
    const epoch = accountEpoch.current;
    setBusy(action);
    setNotice(null);
    try {
      const raw = await request();
      if (accountEpoch.current !== epoch) return;
      await onSuccess(raw);
    } catch (e) {
      if (accountEpoch.current !== epoch) return;
      setNotice({ type: "error", text: emailErrorMessage(e, action) });
      if (
        e &&
        e.status === 429 &&
        (action === "change_request" || action === "change_resend")
      ) {
        startCooldown();
      }
    } finally {
      if (accountEpoch.current === epoch) setBusy(null);
    }
  };

  const currentEmail = (status && status.email) || (user && user.email) || null;
  const currentVerified = Boolean(status && status.verified);
  const validation = validateNewEmailChange({
    currentEmail,
    newEmail: emailInput,
    isCurrentVerified: currentVerified,
  });

  const onRequestChange = () => {
    if (!validation.valid) {
      setNotice({ type: "error", text: validation.message });
      return;
    }
    const targetEmail = validation.normalizedEmail;
    run("change_request", () => requestEmailChange(targetEmail), (raw) => {
      const confirmedNewEmail =
        (raw && typeof raw.new_email === "string" && raw.new_email) || targetEmail;
      setPendingNewEmail(confirmedNewEmail);
      setCode("");
      startCooldown();
      setNotice({
        type: "success",
        text: "We've sent a verification code to your new email address.",
      });
    });
  };

  const onResendChangeOtp = () => {
    if (!pendingNewEmail) return;
    run("change_resend", () => requestEmailChange(pendingNewEmail), () => {
      startCooldown();
      setCode("");
      setNotice({
        type: "success",
        text: "We've sent a verification code to your new email address.",
      });
    });
  };

  const onVerifyChange = () => {
    if (!pendingNewEmail) return;
    const value = String(code || "").trim();
    if (!isCodeShape(value)) {
      setNotice({ type: "error", text: "Enter the 6-digit code from the email." });
      return;
    }
    run("change_verify", () => verifyEmailChange(pendingNewEmail, value), async (raw) => {
      apply(raw);
      setPendingNewEmail(null);
      setEmailInput("");
      setCode("");
      setCooldownUntil(0);
      try {
        await refreshMe();
      } catch {
        // Updated email already confirmed cleanly on server
      }
      setNotice({
        type: "success",
        text: "Your email address has been updated successfully.",
      });
    });
  };

  const onTogglePreference = (key, value) => {
    if (!status || !status.email) return;
    const next = { ...status.preferences, [key]: value };
    run("prefs", () => saveEmailPreferences(next), (raw) => {
      apply(raw);
    });
  };

  const onRemove = () => {
    Alert.alert(
      "Remove email address?",
      "RESTAMP will stop sending emails to this address.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () =>
            run("remove", removeEmailAddress, async () => {
              setStatus(toEmailStatus({ delivery_available: status ? status.deliveryAvailable : false }));
              setPendingNewEmail(null);
              setEmailInput("");
              setCode("");
              try {
                await refreshMe();
              } catch {
                // ignore
              }
              setNotice({ type: "success", text: "Your email address was removed." });
            }),
        },
      ]
    );
  };

  const label = emailStatusLabel(status);

  const renderBody = () => {
    if (loading && !status) {
      return (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.centerText}>Loading email settings…</Text>
        </View>
      );
    }
    if (loadError && !status) {
      return (
        <View style={styles.centerBox}>
          <Text style={styles.centerTitle}>Couldn't load email settings</Text>
          <Text style={styles.centerText}>{loadError}</Text>
          <TouchableOpacity style={styles.primaryBtn} onPress={load} activeOpacity={0.85}>
            <Text style={styles.primaryBtnText}>Try again</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return (
      <>
        {notice ? (
          <View style={[styles.notice, notice.type === "error" ? styles.noticeError : styles.noticeSuccess]}>
            <Text style={[styles.noticeText, notice.type === "error" ? styles.noticeTextError : styles.noticeTextSuccess]}>
              {notice.text}
            </Text>
          </View>
        ) : null}

        {/* EMAIL ADDRESS */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.cardIcon}>
              <Mail size={18} color={COLORS.primary} />
            </View>
            <View style={styles.cardHeaderText}>
              <Text style={styles.cardTitle}>Email address</Text>
              <Text style={styles.cardSubtitle}>Used only for RESTAMP notifications about your account.</Text>
            </View>
            <View
              style={[
                styles.badge,
                status && status.verified ? styles.badgeVerified : status && status.email ? styles.badgePending : styles.badgeNone,
              ]}
            >
              <Text
                style={[
                  styles.badgeText,
                  status && status.verified
                    ? styles.badgeTextVerified
                    : status && status.email
                      ? styles.badgeTextPending
                      : styles.badgeTextNone,
                ]}
              >
                {label}
              </Text>
            </View>
          </View>

          {!pendingNewEmail ? (
            <>
              <Text style={styles.fieldLabel}>Current email</Text>
              <View style={styles.currentEmailBox}>
                <Text style={styles.currentEmailText} numberOfLines={1}>
                  {currentEmail || "No email address added"}
                </Text>
              </View>

              <Text style={[styles.fieldLabel, { marginTop: 14 }]}>New email address</Text>
              <TextInput
                style={styles.input}
                value={emailInput}
                onChangeText={(t) => {
                  setEmailInput(t);
                  setNotice(null);
                }}
                placeholder="Enter new email address"
                placeholderTextColor="#94A3B8"
                keyboardType="email-address"
                inputMode="email"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                maxLength={254}
                editable={busy !== "change_request"}
                accessibilityLabel="New email address"
              />
              {status && !status.deliveryAvailable ? (
                <Text style={styles.warnText}>
                  Email verification service is unavailable right now, so codes cannot be sent yet.
                </Text>
              ) : null}
              <TouchableOpacity
                style={[styles.primaryBtn, (!validation.valid || !!busy) && styles.btnDisabled]}
                onPress={onRequestChange}
                disabled={!validation.valid || !!busy}
                activeOpacity={0.85}
              >
                {busy === "change_request" ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>Send verification code</Text>
                )}
              </TouchableOpacity>
            </>
          ) : (
            <View style={styles.verifyBox}>
              <Text style={styles.verifyTitle}>Verify new email</Text>
              <Text style={styles.verifyText}>
                We've sent a verification code to your new email address.
              </Text>
              <Text style={styles.pendingEmailText}>{pendingNewEmail}</Text>
              <TouchableOpacity
                onPress={() => {
                  if (busy) return;
                  setPendingNewEmail(null);
                  setCode("");
                  setNotice(null);
                }}
                activeOpacity={0.7}
                style={styles.changeTargetLink}
              >
                <Text style={styles.changeTargetText}>Use a different email</Text>
              </TouchableOpacity>
              <TextInput
                style={[styles.input, styles.codeInput]}
                value={code}
                onChangeText={(t) => setCode(t.replace(/[^0-9]/g, "").slice(0, 6))}
                placeholder="6-digit code"
                placeholderTextColor="#94A3B8"
                keyboardType="number-pad"
                maxLength={6}
                accessibilityLabel="Verification code"
              />
              <View style={styles.row}>
                <TouchableOpacity
                  style={[styles.primaryBtn, styles.flexBtn, (!isCodeShape(code) || !!busy) && styles.btnDisabled]}
                  onPress={onVerifyChange}
                  disabled={!isCodeShape(code) || !!busy}
                  activeOpacity={0.85}
                >
                  {busy === "change_verify" ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Verify</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.secondaryBtn, styles.flexBtn, (cooldownLeft > 0 || !!busy) && styles.btnDisabled]}
                  onPress={onResendChangeOtp}
                  disabled={cooldownLeft > 0 || !!busy}
                  activeOpacity={0.85}
                >
                  {busy === "change_resend" ? (
                    <ActivityIndicator size="small" color={COLORS.primary} />
                  ) : (
                    <Text style={styles.secondaryBtnText}>
                      {cooldownLeft > 0 ? `Resend in ${cooldownLeft}s` : "Resend code"}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          )}

          {status && status.email && !pendingNewEmail ? (
            <TouchableOpacity onPress={onRemove} disabled={!!busy} activeOpacity={0.7} style={styles.removeBtn}>
              <Text style={styles.removeText}>Remove email address</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* EMAIL NOTIFICATIONS */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.cardIcon}>
              <Bell size={18} color={COLORS.primary} />
            </View>
            <View style={styles.cardHeaderText}>
              <Text style={styles.cardTitle}>Email notifications</Text>
              <Text style={styles.cardSubtitle}>
                {status && status.email
                  ? status.verified
                    ? "Choose which updates you also get by email."
                    : "Emails start once your address is verified."
                  : "Add an email address to choose email notifications."}
              </Text>
            </View>
            {busy === "prefs" ? <ActivityIndicator size="small" color={COLORS.primary} /> : null}
          </View>
          {EMAIL_PREFERENCE_ITEMS.map((item) => (
            <View key={item.key} style={styles.prefRow}>
              <View style={styles.prefText}>
                <Text style={styles.prefLabel}>{item.label}</Text>
                <Text style={styles.prefHint}>{item.hint}</Text>
              </View>
              <Switch
                value={!!(status && status.preferences[item.key])}
                onValueChange={(v) => onTogglePreference(item.key, v)}
                disabled={!status || !status.email || !!busy}
                trackColor={{ false: "#CBD5E1", true: COLORS.primaryBorder }}
                thumbColor={status && status.preferences[item.key] ? COLORS.primary : "#F1F5F9"}
                accessibilityLabel={item.label}
              />
            </View>
          ))}
          <View style={styles.mandatoryRow}>
            <ShieldCheck size={16} color="#64748B" />
            <Text style={styles.mandatoryText}>{MANDATORY_EMAIL_NOTE}</Text>
          </View>
        </View>
      </>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()} activeOpacity={0.7}>
          <ArrowLeft size={20} color="#0F172A" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Email & notifications</Text>
      </View>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {renderBody()}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#FFFFFF" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#F3F4F6",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  headerTitle: { fontSize: 22, fontWeight: "700", color: "#0F172A", letterSpacing: -0.4 },
  container: { flex: 1, backgroundColor: "#F6F7F9" },
  scrollContent: { padding: 16, paddingBottom: 40, gap: 14 },
  centerBox: { alignItems: "center", justifyContent: "center", paddingVertical: 70, paddingHorizontal: 30 },
  centerTitle: { fontSize: 18, fontWeight: "700", color: "#0F172A", marginBottom: 6, textAlign: "center" },
  centerText: { fontSize: 14, color: "#64748B", textAlign: "center", lineHeight: 20, marginTop: 10 },
  notice: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12 },
  noticeError: { backgroundColor: COLORS.errorBg },
  noticeSuccess: { backgroundColor: COLORS.successBg },
  noticeText: { fontSize: 13, lineHeight: 18 },
  noticeTextError: { color: COLORS.danger },
  noticeTextSuccess: { color: COLORS.success },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#EEF0F3",
  },
  cardHeader: { flexDirection: "row", alignItems: "center", marginBottom: 14 },
  cardIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.primaryLight,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  cardHeaderText: { flex: 1, marginRight: 8 },
  cardTitle: { fontSize: 15, fontWeight: "700", color: "#0F172A" },
  cardSubtitle: { fontSize: 12.5, color: "#64748B", marginTop: 2, lineHeight: 17 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 100 },
  badgeVerified: { backgroundColor: COLORS.successBg },
  badgePending: { backgroundColor: COLORS.warningBg },
  badgeNone: { backgroundColor: "#F1F5F9" },
  badgeText: { fontSize: 11.5, fontWeight: "700" },
  badgeTextVerified: { color: COLORS.success },
  badgeTextPending: { color: COLORS.warning },
  badgeTextNone: { color: "#64748B" },
  input: {
    height: 48,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 15,
    color: "#0F172A",
    backgroundColor: "#FFFFFF",
  },
  codeInput: { letterSpacing: 6, fontSize: 18, fontWeight: "600", marginTop: 12 },
  primaryBtn: {
    marginTop: 12,
    height: 46,
    borderRadius: 100,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  primaryBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "600" },
  secondaryBtn: {
    marginTop: 12,
    height: 46,
    borderRadius: 100,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    backgroundColor: COLORS.primaryLight,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  secondaryBtnText: { color: COLORS.primary, fontSize: 14, fontWeight: "600" },
  btnDisabled: { opacity: 0.5 },
  row: { flexDirection: "row", gap: 10 },
  flexBtn: { flex: 1 },
  verifyBox: { marginTop: 6, paddingTop: 14, borderTopWidth: 1, borderTopColor: "#F1F5F9" },
  verifyTitle: { fontSize: 14, fontWeight: "700", color: "#0F172A" },
  verifyText: { fontSize: 13, color: "#64748B", marginTop: 4, lineHeight: 18 },
  pendingEmailText: { fontSize: 14, fontWeight: "700", color: "#0F172A", marginTop: 8 },
  changeTargetLink: { alignSelf: "flex-start", marginTop: 6 },
  changeTargetText: { fontSize: 12.5, fontWeight: "600", color: COLORS.primary },
  fieldLabel: { fontSize: 12.5, fontWeight: "600", color: "#475569", marginBottom: 6 },
  currentEmailBox: {
    height: 46,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: "#F8FAFC",
    justifyContent: "center",
  },
  currentEmailText: { fontSize: 14.5, color: "#334155", fontWeight: "500" },
  warnText: { fontSize: 12.5, color: COLORS.warning, marginTop: 8, lineHeight: 17 },
  removeBtn: { marginTop: 14, alignSelf: "flex-start" },
  removeText: { fontSize: 13, fontWeight: "600", color: COLORS.danger },
  prefRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  prefText: { flex: 1, marginRight: 12 },
  prefLabel: { fontSize: 14, fontWeight: "600", color: "#0F172A" },
  prefHint: { fontSize: 12, color: "#64748B", marginTop: 2 },
  mandatoryRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginTop: 6,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  mandatoryText: { flex: 1, fontSize: 12, color: "#64748B", lineHeight: 17 },
});
