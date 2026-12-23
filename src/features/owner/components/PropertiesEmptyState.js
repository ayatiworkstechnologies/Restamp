// Empty states of the My Properties tabs. Each tab says what it is for and
// offers the next step that fits, instead of one generic message.
import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import {
  Building2,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Home,
  Plus,
  Search,
  Send,
} from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";

const TONES = {
  primary: { color: COLORS.primary, bg: COLORS.primaryLight },
  success: { color: COLORS.success, bg: COLORS.successBg },
  neutral: { color: "#64748B", bg: "#F1F5F9" },
};

const LISTING_STEPS = [
  { label: "Submitted", icon: Send, tone: "primary" },
  { label: "In review", icon: Clock, tone: "primary" },
  { label: "Live", icon: Check, tone: "success" },
];

const ADD = { type: "add", label: "Add Property" };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Copy + action for one tab. `counts` = { all, active, pending }. */
function contentFor(tab, counts) {
  const seeActive =
    counts.active > 0
      ? { type: "tab", tab: "Active", label: `View ${plural(counts.active, "active property", "active properties")}` }
      : null;
  const seeAll = counts.all > 0 ? { type: "tab", tab: "All", label: "View all properties" } : null;

  switch (tab) {
    case "Pending":
      return {
        steps: true,
        title: "Nothing waiting for review",
        description: "New properties stay here while we review them, then move to Active.",
        action: seeActive || ADD,
      };
    case "Active":
      return {
        icon: Home,
        tone: "primary",
        title: "No live properties",
        description: "Properties that buyers can see right now appear here.",
        action:
          counts.pending > 0
            ? { type: "tab", tab: "Pending", label: `View ${counts.pending} in review` }
            : ADD,
      };
    case "Rejected":
      return {
        icon: CheckCircle2,
        tone: "success",
        title: "No rejected properties",
        description: "If a property isn't approved, it appears here so you can edit and resubmit it.",
        action: seeAll,
      };
    case "Expired":
      return {
        icon: Clock,
        tone: "neutral",
        title: "No expired properties",
        description: "Properties whose listing period has ended appear here.",
        action: seeAll,
      };
    case "Closed":
      return {
        icon: Building2,
        tone: "neutral",
        title: "No closed properties",
        description: "Once a property is sold, rented or closed, it is kept here.",
        action: seeAll,
      };
    case "Draft":
      return {
        icon: FileText,
        tone: "primary",
        title: "No saved drafts",
        description: "Not ready to post? Tap Save Draft while adding a property and finish it later from here.",
        action: ADD,
      };
    default:
      return {
        icon: Building2,
        tone: "primary",
        title: "Post your first property",
        description: "Add the details and photos. Once approved, buyers can find it and contact you.",
        action: ADD,
      };
  }
}

function ListingSteps() {
  return (
    <View style={styles.steps} accessible accessibilityLabel="Submitted, then in review, then live">
      {LISTING_STEPS.map(({ label, icon: Icon, tone }, index) => (
        <React.Fragment key={label}>
          {index > 0 ? <View style={styles.stepLine} /> : null}
          <View style={styles.step}>
            <View style={[styles.stepIcon, { backgroundColor: TONES[tone].bg }]}>
              <Icon size={20} color={TONES[tone].color} strokeWidth={2} />
            </View>
            <Text style={styles.stepLabel}>{label}</Text>
          </View>
        </React.Fragment>
      ))}
    </View>
  );
}

export default function PropertiesEmptyState({
  tab,
  query = "",
  counts,
  onAdd,
  onShowTab,
  onClearSearch,
}) {
  const search = query.trim();
  const content = search
    ? {
        icon: Search,
        tone: "neutral",
        title: `No results for “${search}”`,
        description:
          tab === "All"
            ? "Check the spelling, or try the title, locality or address."
            : `Nothing in ${tab} matches. Check the spelling or look in another tab.`,
        action: { type: "clear", label: "Clear search" },
      }
    : contentFor(tab, counts);
  const { icon: Icon, tone, steps, title, description, action } = content;
  const isAdd = action?.type === "add";

  const handleAction = () => {
    if (action.type === "add") onAdd();
    else if (action.type === "clear") onClearSearch();
    else onShowTab(action.tab);
  };

  return (
    <View style={styles.container}>
      {steps ? (
        <ListingSteps />
      ) : (
        <View style={[styles.iconCircle, { backgroundColor: TONES[tone].bg }]}>
          <Icon size={28} color={TONES[tone].color} strokeWidth={1.8} />
        </View>
      )}

      <Text style={styles.title}>{title}</Text>
      <Text style={styles.description}>{description}</Text>

      {action ? (
        <TouchableOpacity
          style={[styles.button, isAdd && styles.buttonPrimary]}
          onPress={handleAction}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          {isAdd ? <Plus size={16} color="#FFFFFF" strokeWidth={2.4} /> : null}
          <Text style={[styles.buttonText, isAdd && styles.buttonTextPrimary]}>{action.label}</Text>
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
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },
  steps: {
    flexDirection: "row",
    alignItems: "flex-start",
    alignSelf: "stretch",
    justifyContent: "center",
    marginBottom: 24,
  },
  step: { width: 72, alignItems: "center" },
  stepIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  stepLabel: { fontSize: 12.5, fontWeight: "600", color: COLORS.textSecondary, marginTop: 8 },
  // Centred on the 44px step icons.
  stepLine: { flex: 1, maxWidth: 36, height: 2, borderRadius: 1, marginTop: 21, backgroundColor: COLORS.border },
  title: {
    fontSize: 17,
    fontWeight: "700",
    color: COLORS.textDark,
    textAlign: "center",
    letterSpacing: -0.2,
  },
  description: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textSecondary,
    textAlign: "center",
    marginTop: 6,
    maxWidth: 290,
  },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 44,
    paddingHorizontal: 20,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    backgroundColor: "#FFFFFF",
    marginTop: 20,
  },
  buttonPrimary: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  buttonText: { fontSize: 14, fontWeight: "600", color: COLORS.primary },
  buttonTextPrimary: { color: "#FFFFFF" },
});
