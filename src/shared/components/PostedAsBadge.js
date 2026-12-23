import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { ShieldCheck, Users } from "./HugeIcon.js";
import {
  formatPostedByBadge,
  isMediatorListing,
  MEDIATOR_DISCLOSURE_TEXT,
} from "../utils/propertyClassification.js";

export function PostedAsBadge({ postedAs, compact = false, style }) {
  const mediator = isMediatorListing(postedAs);
  const label = formatPostedByBadge(postedAs);

  return (
    <View
      style={[
        styles.badge,
        mediator ? styles.badgeMediator : styles.badgeOwner,
        compact && styles.badgeCompact,
        style,
      ]}
    >
      {mediator ? (
        <Users size={compact ? 10 : 12} color="#B45309" />
      ) : (
        <ShieldCheck size={compact ? 10 : 12} color="#047857" />
      )}
      <Text
        style={[
          styles.badgeText,
          mediator ? styles.textMediator : styles.textOwner,
          compact && styles.textCompact,
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}

export function MediatorDisclosureBanner({ postedAs, style }) {
  if (!isMediatorListing(postedAs)) return null;

  return (
    <View style={[styles.disclosureBox, style]}>
      <Users size={15} color="#B45309" style={{ marginTop: 1 }} />
      <Text style={styles.disclosureText}>{MEDIATOR_DISCLOSURE_TEXT}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  badgeCompact: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    gap: 4,
  },
  badgeOwner: {
    backgroundColor: "#ECFDF5",
    borderColor: "#A7F3D0",
  },
  badgeMediator: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
  },
  badgeText: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  textCompact: {
    fontSize: 9.5,
  },
  textOwner: {
    color: "#065F46",
  },
  textMediator: {
    color: "#92400E",
  },
  disclosureBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  disclosureText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: "#78350F",
    fontWeight: "500",
  },
});

export default PostedAsBadge;
