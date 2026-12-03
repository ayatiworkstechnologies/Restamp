/**
 * Property detail "Location" section for buyers and dealers.
 *
 * Shows exactly what the backend returned:
 * - exact pin present (signed-in buyer; dealer inside their plan area): the
 *   Google address, a map preview and an "Open in Google Maps" action;
 * - guest: the public address only, plus a login prompt — the backend never
 *   sends guests coordinates, and nothing is approximated here;
 * - signed in but no pin (legacy listing, or an agent outside their plan
 *   area): the public address with an honest "not available" note.
 * Also reused by the owner's own property detail (title/emptyMessage props).
 */
import React from "react";
import { Alert, Linking, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { MapPin } from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import PropertyLocationMap from "../../../shared/components/PropertyLocationMap";
import { googleMapsUrl, normalizeLocation } from "../../../shared/utils/propertyLocationCore.js";

export default function PropertyLocationSection({
  location,
  address,
  isGuest,
  loading = false,
  onLoginPress,
  onLayout,
  title = "Location",
  emptyMessage = "The exact map location is not available for this property.",
}) {
  const loc = normalizeLocation(location);
  const url = googleMapsUrl(loc);
  const shownAddress = (loc && loc.formattedAddress) || address || "";

  const openInMaps = () => {
    if (!url) return;
    Linking.openURL(url).catch(() => {
      Alert.alert("Google Maps Unavailable", "Could not open Google Maps on this device.");
    });
  };

  return (
    <View style={styles.section} onLayout={onLayout}>
      {title ? <Text style={styles.title}>{title}</Text> : null}
      {shownAddress ? (
        <View style={styles.addressRow}>
          <MapPin size={15} color={COLORS.primary} style={{ marginRight: 6, marginTop: 2 }} />
          <Text style={styles.address}>{shownAddress}</Text>
        </View>
      ) : null}

      {loc ? (
        <>
          <PropertyLocationMap location={loc} height={180} style={styles.map} />
          <TouchableOpacity style={styles.openBtn} onPress={openInMaps} activeOpacity={0.85} testID="open-in-google-maps">
            <MapPin size={16} color={COLORS.white} style={{ marginRight: 6 }} />
            <Text style={styles.openBtnText}>Open in Google Maps</Text>
          </TouchableOpacity>
        </>
      ) : isGuest ? (
        <View style={styles.note}>
          <Text style={styles.noteText}>Log in to view the exact property location on the map.</Text>
          {onLoginPress ? (
            <TouchableOpacity onPress={onLoginPress} activeOpacity={0.8}>
              <Text style={styles.link}>Log in</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : loading ? (
        <View style={styles.note}>
          <Text style={styles.noteText}>Loading property map location…</Text>
        </View>
      ) : (
        <View style={styles.note}>
          <Text style={styles.noteText}>{emptyMessage}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {},
  title: { fontSize: 16, fontWeight: "700", color: COLORS.textDark, marginBottom: 8 },
  addressRow: { flexDirection: "row", alignItems: "flex-start", marginBottom: 10 },
  address: { flex: 1, fontSize: 14, color: COLORS.textSecondary, lineHeight: 20 },
  map: { marginTop: 2 },
  openBtn: {
    marginTop: 10,
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  openBtnText: { color: COLORS.white, fontSize: 14, fontWeight: "700" },
  note: {
    backgroundColor: COLORS.pageBackground,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    borderRadius: 12,
    padding: 12,
  },
  noteText: { fontSize: 13, color: COLORS.muted, lineHeight: 18 },
  link: { color: COLORS.primary, fontSize: 13, fontWeight: "700", marginTop: 6 },
});
