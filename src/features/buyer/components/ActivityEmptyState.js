// Empty, no-result and error states of the Activity tabs. The small picture
// shows the action that fills the tab, so someone with an empty tab sees
// what to do: tap the heart, call, send an enquiry, request a visit.
import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import {
  AlertCircle,
  Calendar,
  Check,
  Eye,
  Heart,
  Home,
  Phone,
  Search,
  Send,
} from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";

// A sketched property card with the button that matters highlighted on it.
function CardArt({ icon: Icon, color, fill = "none" }) {
  return (
    <View style={styles.card}>
      <View style={styles.cardPhoto}>
        <Home size={30} color="#93B4F5" strokeWidth={1.6} />
      </View>
      <View style={[styles.line, { width: "72%" }]} />
      <View style={[styles.line, styles.lineShort]} />
      <View style={styles.cardBadge}>
        <Icon size={20} color={color} fill={fill} strokeWidth={2} />
      </View>
    </View>
  );
}

function ChatArt() {
  return (
    <View style={styles.chat}>
      <View style={[styles.bubble, styles.bubbleMine]}>
        <Text style={styles.bubbleMineText}>Is this still available?</Text>
      </View>
      <View style={[styles.bubble, styles.bubbleOwner]}>
        <Text style={styles.bubbleOwnerText}>Yes, come and see it</Text>
      </View>
    </View>
  );
}

const VISIT_STEPS = [
  { label: "Request", icon: Send },
  { label: "Confirmed", icon: Calendar },
  { label: "Visit", icon: Check, done: true },
];

function VisitArt() {
  return (
    <View style={styles.steps}>
      {VISIT_STEPS.map(({ label, icon: Icon, done }, index) => (
        <React.Fragment key={label}>
          {index > 0 ? <View style={styles.stepLine} /> : null}
          <View style={styles.step}>
            <View style={[styles.stepIcon, done && styles.stepIconDone]}>
              <Icon size={20} color={done ? COLORS.success : COLORS.primary} strokeWidth={2} />
            </View>
            <Text style={styles.stepLabel}>{label}</Text>
          </View>
        </React.Fragment>
      ))}
    </View>
  );
}

function IconArt({ icon: Icon, color, bg }) {
  return (
    <View style={[styles.iconCircle, { backgroundColor: bg }]}>
      <Icon size={28} color={color} strokeWidth={1.8} />
    </View>
  );
}

const ART = {
  wishlist: () => <CardArt icon={Heart} color="#DC2626" fill="#DC2626" />,
  call: () => <CardArt icon={Phone} color={COLORS.primary} />,
  viewed: () => <CardArt icon={Eye} color={COLORS.primary} />,
  messages: () => <ChatArt />,
  visits: () => <VisitArt />,
  calendar: () => <IconArt icon={Calendar} color="#64748B" bg="#F1F5F9" />,
  search: () => <IconArt icon={Search} color="#64748B" bg="#F1F5F9" />,
  error: () => <IconArt icon={AlertCircle} color={COLORS.danger} bg={COLORS.errorBg} />,
};

export default function ActivityEmptyState({ art, title, text, actionLabel, onAction, secondary = false }) {
  const Art = ART[art] || ART.search;
  return (
    <View style={styles.container}>
      {/* Decorative: the title and text say the same thing. */}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.artWrap}>
        <Art />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.text}>{text}</Text>
      {actionLabel ? (
        <TouchableOpacity
          style={[styles.button, secondary && styles.buttonSecondary]}
          activeOpacity={0.85}
          onPress={onAction}
          accessibilityRole="button"
        >
          <Text style={[styles.buttonText, secondary && styles.buttonTextSecondary]}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    paddingHorizontal: 24,
    paddingVertical: 32,
    marginTop: 6,
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  artWrap: { alignSelf: "stretch", alignItems: "center", marginBottom: 22 },
  card: {
    width: 148,
    padding: 8,
    paddingBottom: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: "#FFFFFF",
  },
  cardPhoto: {
    height: 76,
    borderRadius: 10,
    backgroundColor: COLORS.primaryLight,
    alignItems: "center",
    justifyContent: "center",
  },
  line: { height: 7, borderRadius: 4, backgroundColor: "#E2E8F0", marginTop: 10 },
  lineShort: { width: "46%", marginTop: 6, backgroundColor: "#EEF2F6" },
  cardBadge: {
    position: "absolute",
    top: -10,
    right: -14,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  chat: { width: 230, gap: 8 },
  bubble: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 16 },
  bubbleMine: { alignSelf: "flex-end", backgroundColor: COLORS.primary, borderBottomRightRadius: 4 },
  bubbleMineText: { fontSize: 13, fontWeight: "500", color: "#FFFFFF" },
  bubbleOwner: { alignSelf: "flex-start", backgroundColor: "#F1F5F9", borderBottomLeftRadius: 4 },
  bubbleOwnerText: { fontSize: 13, fontWeight: "500", color: COLORS.textDark },
  steps: { flexDirection: "row", alignItems: "flex-start", justifyContent: "center", alignSelf: "stretch" },
  step: { width: 72, alignItems: "center" },
  stepIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.primaryLight,
    alignItems: "center",
    justifyContent: "center",
  },
  stepIconDone: { backgroundColor: COLORS.successBg },
  stepLabel: { fontSize: 12.5, fontWeight: "600", color: COLORS.textSecondary, marginTop: 8 },
  stepLine: { flex: 1, maxWidth: 36, height: 2, borderRadius: 1, marginTop: 21, backgroundColor: COLORS.border },
  iconCircle: { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center" },
  title: {
    fontSize: 17,
    fontWeight: "700",
    color: COLORS.textDark,
    textAlign: "center",
    letterSpacing: -0.2,
  },
  text: {
    fontSize: 14,
    lineHeight: 20,
    color: "#64748B",
    textAlign: "center",
    marginTop: 6,
    maxWidth: 290,
  },
  button: {
    height: 44,
    paddingHorizontal: 22,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 20,
  },
  buttonSecondary: { backgroundColor: "#FFFFFF", borderColor: COLORS.primaryBorder },
  buttonText: { fontSize: 14, fontWeight: "600", color: "#FFFFFF" },
  buttonTextSecondary: { color: COLORS.primary },
});
