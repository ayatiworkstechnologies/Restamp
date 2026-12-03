/**
 * Property location picker: Google Places search -> pick a result -> view it
 * on a Google map -> drag the marker (or tap the map) to the exact spot ->
 * confirm.
 *
 * Returns via onConfirm({ latitude, longitude, googlePlaceId,
 * formattedAddress }). Rules:
 * - No default coordinate and no GPS auto-fill: the map appears only once a
 *   real place is picked, or when an existing saved location is reopened.
 * - Moving the pin (drag / map tap) keeps the new coordinates, CLEARS the
 *   old place id + address and reverse-geocodes the new spot through the
 *   backend. Confirm is disabled while that lookup runs, so a stale address
 *   can never be confirmed as the new one; a failed lookup is shown with a
 *   Retry and the location can only be confirmed as "coordinates only".
 * - Search goes through the RESTAMP backend (/owner/places/*); the app holds
 *   no Places key. Failures are shown honestly; nothing is invented.
 */
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MapPin, Compass, X } from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import PropertyLocationMap from "../../../shared/components/PropertyLocationMap";
import {
  autocompletePlaces,
  fetchPlaceLocation,
  newSessionToken,
  reverseGeocode,
} from "../../../shared/api/googlePlaces.js";
import { requestCurrentDeviceLocation } from "../../../shared/utils/currentLocation.js";
import {
  formatCoordinates,
  normalizeLocation,
  withCoordinates,
  applyReverseGeocode,
} from "../../../shared/utils/propertyLocationCore.js";

const SEARCH_DEBOUNCE_MS = 350;

// Native GPS comes only from expo-location (React Native has no
// navigator.geolocation). Loaded lazily so the module is touched only when the
// owner taps the button; web keeps the browser geolocation path.
const loadExpoLocation = Platform.OS === "web" ? null : () => import("expo-location");

export default function LocationPickerModal({ visible, initialLocation, initialQuery = "", onConfirm, onClose }) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState(null);
  // True only when location permission is permanently blocked, so the error
  // can offer a shortcut to the app's system settings.
  const [gpsBlocked, setGpsBlocked] = useState(false);
  const [addressError, setAddressError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [pickedMeta, setPickedMeta] = useState(null);
  // Address lookup state for the current pin:
  // "ok" (address belongs to this pin) | "resolving" | "failed" | "none".
  const [addressStatus, setAddressStatus] = useState("ok");
  const sessionRef = useRef(null);
  const reqSeq = useRef(0);
  const pickSeq = useRef(0);
  const geocodeSeq = useRef(0);
  // Writing the picked place's name into the search box must not start a
  // new search (the results list would cover the map).
  const skipSearchRef = useRef(false);

  // Fresh state each time the picker opens; an existing location is shown
  // as-is so the owner can adjust it (never replaced by a default).
  useEffect(() => {
    if (!visible) return;
    setSelected(normalizeLocation(initialLocation));
    setPickedMeta(null);
    setQuery(initialQuery || "");
    setResults([]);
    setError(null);
    setGpsBlocked(false);
    setAddressError(null);
    setLocating(false);
    setResolving(false);
    setAddressStatus("ok");
    reqSeq.current += 1;
    pickSeq.current += 1;
    geocodeSeq.current += 1; // drop any lookup from a previous opening
    sessionRef.current = newSessionToken();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  useEffect(() => {
    if (!visible) return undefined;
    if (skipSearchRef.current) {
      skipSearchRef.current = false;
      return undefined;
    }
    const text = query.trim();
    if (text.length < 2) {
      reqSeq.current += 1;
      setResults([]);
      setSearching(false);
      if (text.length === 0) setError(null);
      return undefined;
    }
    const seq = ++reqSeq.current;
    setSearching(true);
    const t = setTimeout(() => {
      autocompletePlaces(text, { sessionToken: sessionRef.current })
        .then((items) => {
          if (seq !== reqSeq.current) return;
          setResults(items);
          setError(items.length === 0 ? "No matching places found. Try a different search." : null);
        })
        .catch((e) => {
          if (seq !== reqSeq.current) return;
          setResults([]);
          setError(e?.message || "Location search failed. Please try again.");
        })
        .finally(() => {
          if (seq === reqSeq.current) setSearching(false);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query, visible]);

  const pickResult = async (item) => {
    const seq = ++pickSeq.current;
    setResolving(true);
    setError(null);
    setAddressError(null);
    try {
      const place = await fetchPlaceLocation(item.placeId, { sessionToken: sessionRef.current });
      if (seq !== pickSeq.current) return;
      const loc = normalizeLocation(place);
      if (!loc) throw new Error("Google Maps did not return a valid location for this place.");
      geocodeSeq.current += 1; // a newer selection wins over any pending lookup
      setSelected(loc);
      setPickedMeta(place);
      setAddressStatus(loc.formattedAddress ? "ok" : "none");
      setResults([]);
      reqSeq.current += 1; // ignore any in-flight autocomplete response
      setSearching(false);
      skipSearchRef.current = true;
      setQuery(item.fullText || item.primaryText || "");
      // A details call ends the billing session; start a new one for any
      // further search.
      sessionRef.current = newSessionToken();
    } catch (e) {
      if (seq !== pickSeq.current) return;
      setError(e?.message || "Could not load that place. Please try again.");
    } finally {
      if (seq === pickSeq.current) setResolving(false);
    }
  };

  // Pin moved: keep the new coordinates, clear the old place's id/address
  // immediately, then resolve the new spot. Only the response for the
  // latest pin position is applied.
  const lookupAddress = (lat, lng) => {
    const seq = ++geocodeSeq.current;
    setAddressStatus("resolving");
    setAddressError(null);
    reverseGeocode(lat, lng)
      .then((res) => {
        if (seq !== geocodeSeq.current) return;
        setSelected((prev) => applyReverseGeocode(prev, res));
        setPickedMeta(res);
        setAddressStatus(res.formattedAddress ? "ok" : "none");
      })
      .catch((e) => {
        if (seq !== geocodeSeq.current) return;
        setAddressError(e?.message || null);
        setAddressStatus("failed");
      });
  };

  const movePin = (lat, lng) => {
    const next = withCoordinates(selected, lat, lng);
    if (!next || (selected && next.latitude === selected.latitude && next.longitude === selected.longitude)) return;
    setSelected(next);
    setPickedMeta(null);
    lookupAddress(next.latitude, next.longitude);
  };

  // Optional current-GPS shortcut: only runs when explicitly tapped; never
  // auto-confirms the location as the property's pin without user action.
  const handleUseCurrentLocation = async () => {
    if (locating || resolving) return;
    setLocating(true);
    setError(null);
    setGpsBlocked(false);
    setAddressError(null);
    try {
      const coords = await requestCurrentDeviceLocation({
        expoLocationLoader: loadExpoLocation,
        platformOS: Platform.OS,
      });
      const next = withCoordinates(null, coords.latitude, coords.longitude);
      if (!next) {
        throw new Error("Could not read a valid coordinate from GPS.");
      }
      pickSeq.current += 1;
      reqSeq.current += 1;
      setSearching(false);
      setResults([]);
      skipSearchRef.current = true;
      setQuery("");
      setSelected(next);
      lookupAddress(next.latitude, next.longitude);
    } catch (e) {
      setError(e?.message || "Could not get your current location. Please search manually.");
      setGpsBlocked(e?.kind === "blocked" && Platform.OS !== "web");
    } finally {
      setLocating(false);
    }
  };

  const confirm = () => {
    if (addressStatus === "resolving") return; // never confirm a stale address
    if (locating || resolving) return;
    const loc = normalizeLocation(selected);
    if (!loc) {
      setError("Search for the property and pick a result first.");
      return;
    }
    const confirmed = pickedMeta
      ? {
          ...loc,
          establishmentName: pickedMeta.establishmentName || null,
          streetAddress: pickedMeta.streetAddress || null,
          locality: pickedMeta.locality || null,
          subLocality: pickedMeta.subLocality || null,
          city: pickedMeta.city || null,
          district: pickedMeta.district || null,
          state: pickedMeta.state || null,
          stateCode: pickedMeta.stateCode || null,
          postalCode: pickedMeta.postalCode || null,
        }
      : loc;
    onConfirm?.(confirmed);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} transparent={false}>
      <View style={[styles.root, { paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.header}>
          <Text style={styles.title}>Set Property Location</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close">
            <X size={22} color={COLORS.textDark} />
          </TouchableOpacity>
        </View>

        <View style={styles.searchWrap}>
          <TextInput
            style={[styles.search, query ? styles.searchWithClear : null]}
            value={query}
            onChangeText={setQuery}
            placeholder="Search address, building or locality"
            placeholderTextColor={COLORS.lightText}
            autoCorrect={false}
            returnKeyType="search"
            testID="location-search-input"
          />
          {query ? (
            <TouchableOpacity
              style={styles.clearSearchBtn}
              onPress={() => {
                setQuery("");
                setResults([]);
                setError(null);
              }}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <X size={16} color={COLORS.muted} />
            </TouchableOpacity>
          ) : null}
        </View>

        <TouchableOpacity
          style={[styles.currentLocBtn, (locating || resolving) && styles.currentLocBtnDisabled]}
          onPress={handleUseCurrentLocation}
          disabled={locating || resolving}
          activeOpacity={0.8}
          testID="use-current-location-button"
          accessibilityRole="button"
        >
          <Compass size={15} color={COLORS.primary} style={{ marginRight: 6 }} />
          <Text style={styles.currentLocText}>
            {locating ? "Getting your current location…" : "Use My Current Location"}
          </Text>
        </TouchableOpacity>

        {searching || resolving || locating ? <ActivityIndicator style={styles.spinner} color={COLORS.primary} /> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {error && gpsBlocked ? (
          <TouchableOpacity
            onPress={() => Linking.openSettings().catch(() => {})}
            accessibilityRole="button"
            testID="open-location-settings"
          >
            <Text style={styles.settingsLink}>Open Settings</Text>
          </TouchableOpacity>
        ) : null}

        {results.length > 0 ? (
          <FlatList
            style={styles.results}
            data={results}
            keyExtractor={(r) => r.placeId}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <TouchableOpacity style={styles.resultRow} onPress={() => pickResult(item)} activeOpacity={0.7}>
                <MapPin size={16} color={COLORS.muted} style={{ marginRight: 10, marginTop: 2 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.resultMain} numberOfLines={1}>{item.primaryText}</Text>
                  {item.secondaryText ? (
                    <Text style={styles.resultSub} numberOfLines={1}>{item.secondaryText}</Text>
                  ) : null}
                </View>
              </TouchableOpacity>
            )}
          />
        ) : selected ? (
          <View style={styles.mapSection}>
            <PropertyLocationMap
              location={selected}
              editable
              height={Platform.OS === "web" ? 340 : 300}
              onChange={movePin}
            />
            <Text style={styles.hint}>Drag the pin (or tap the map) to the exact property entrance.</Text>
            {addressStatus === "resolving" ? (
              <View style={styles.addressRow}>
                <ActivityIndicator size="small" color={COLORS.primary} />
                <Text style={styles.addressPending}>Finding the address for this pin…</Text>
              </View>
            ) : addressStatus === "failed" ? (
              <View style={styles.addressRow}>
                <Text style={[styles.addressWarn, { flex: 1 }]}>
                  {addressError || "Couldn't find the address for this pin."}
                </Text>
                <TouchableOpacity
                  onPress={() => lookupAddress(selected.latitude, selected.longitude)}
                  testID="location-address-retry"
                >
                  <Text style={styles.retry}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : selected.formattedAddress ? (
              <Text style={styles.address} numberOfLines={2}>{selected.formattedAddress}</Text>
            ) : (
              <Text style={styles.addressWarn}>No street address found for this exact spot.</Text>
            )}
            <Text style={styles.coords}>{formatCoordinates(selected)}</Text>
          </View>
        ) : (
          <View style={styles.empty}>
            <MapPin size={34} color={COLORS.primary} />
            <Text style={styles.emptyText}>Search for the property's address, then fine-tune the pin on the map.</Text>
          </View>
        )}

        <TouchableOpacity
          style={[styles.confirmBtn, (!selected || resolving || addressStatus === "resolving") && styles.confirmBtnOff]}
          onPress={confirm}
          disabled={!selected || resolving || addressStatus === "resolving"}
          activeOpacity={0.85}
          testID="location-confirm-button"
        >
          <Text style={styles.confirmText}>
            {addressStatus === "failed" || (selected && !selected.formattedAddress && addressStatus !== "resolving")
              ? "Confirm Pin (no address)"
              : "Confirm Location"}
          </Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background, paddingHorizontal: 16 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  title: { fontSize: 18, fontWeight: "700", color: COLORS.textDark },
  closeBtn: { padding: 6 },
  searchWrap: { position: "relative", justifyContent: "center" },
  search: {
    borderWidth: 1,
    borderColor: COLORS.borderInput,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: COLORS.textDark,
  },
  searchWithClear: { paddingRight: 40 },
  clearSearchBtn: {
    position: "absolute",
    right: 8,
    padding: 8,
  },
  currentLocBtn: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    backgroundColor: COLORS.primaryLight,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  currentLocBtnDisabled: { opacity: 0.6 },
  currentLocText: { fontSize: 13, fontWeight: "700", color: COLORS.primary },
  spinner: { marginTop: 12 },
  error: { color: COLORS.error, fontSize: 13, marginTop: 10 },
  settingsLink: { color: COLORS.primary, fontSize: 13, fontWeight: "600", marginTop: 6 },
  results: { flex: 1, marginTop: 8 },
  resultRow: {
    flexDirection: "row",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
  },
  resultMain: { fontSize: 15, fontWeight: "600", color: COLORS.textDark },
  resultSub: { fontSize: 13, color: COLORS.muted, marginTop: 2 },
  mapSection: { flex: 1, marginTop: 12 },
  hint: { fontSize: 12, color: COLORS.muted, marginTop: 8 },
  address: { fontSize: 14, color: COLORS.textDark, marginTop: 8, fontWeight: "600" },
  coords: { fontSize: 12, color: COLORS.textSecondary, marginTop: 4 },
  addressRow: { flexDirection: "row", alignItems: "center", marginTop: 8 },
  addressPending: { fontSize: 13, color: COLORS.muted, marginLeft: 8 },
  addressWarn: { fontSize: 13, color: COLORS.warning, marginTop: 8, marginRight: 10 },
  retry: { fontSize: 13, color: COLORS.primary, fontWeight: "700", marginTop: 8 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  emptyText: { fontSize: 14, color: COLORS.muted, textAlign: "center", marginTop: 12, lineHeight: 20 },
  confirmBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 12,
  },
  confirmBtnOff: { opacity: 0.45 },
  confirmText: { color: COLORS.white, fontSize: 15, fontWeight: "700" },
});
