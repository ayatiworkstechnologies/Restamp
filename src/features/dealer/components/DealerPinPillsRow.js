import React from "react";
import { View, Text, StyleSheet } from "react-native";
import COLORS from "../../../shared/constants/colors.js";
import { extractDealerPincode } from "../data/dealerPlans.js";

/**
 * Shared PIN-code pill row matching the Dealer Dashboard purchased-locations
 * card: renders up to `maxVisible` (default 5) 6-digit PINs in rounded
 * light-blue pills with natural flex wrapping, plus a `more...` indicator when
 * additional active PINs exist.
 */
export default function DealerPinPillsRow({
  locations = [],
  totalCount = null,
  maxVisible = 5,
  style = null,
}) {
  const items = Array.isArray(locations) ? locations : [];
  const count = typeof totalCount === "number" ? totalCount : items.length;
  const visibleItems = items.slice(0, maxVisible);
  const hasMore = count > maxVisible || items.length > maxVisible;

  if (!visibleItems.length) return null;

  return (
    <View style={[pinPillStyles.row, style]}>
      {visibleItems.map((loc, idx) => {
        const pinLabel =
          extractDealerPincode(loc) ||
          (typeof loc === "object"
            ? String(loc?.pincode || "").trim() || loc?.display_name
            : String(loc || "").trim());
        const key =
          typeof loc === "object"
            ? loc?.subscription_record_id || loc?.group_id || loc?.pincode || idx
            : `${pinLabel}-${idx}`;
        return (
          <View key={`pin-pill-${key}`} style={pinPillStyles.pill}>
            <Text style={pinPillStyles.pillText}>{pinLabel}</Text>
          </View>
        );
      })}
      {hasMore && <Text style={pinPillStyles.moreText}>more...</Text>}
    </View>
  );
}

export const pinPillStyles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  pill: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#DBEAFE",
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  pillText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#1E40AF",
  },
  moreText: {
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.primary,
    paddingHorizontal: 4,
  },
});
