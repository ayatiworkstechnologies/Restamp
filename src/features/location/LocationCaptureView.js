import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Platform,
  ScrollView,
} from "react-native";
import {
  MapPin,
  Search,
  Check,
  X,
  Trash2,
  Navigation,
} from "../../shared/components/HugeIcon.js";
import COLORS from "../../shared/constants/colors.js";
import { requestCurrentDeviceLocation } from "../../shared/utils/currentLocation.js";
import {
  autocompletePlacesShared,
  fetchPlaceLocationShared,
  newSessionToken,
  reverseGeocodeShared,
} from "../../shared/api/googlePlaces.js";
import {
  fetchIndianStates,
  searchDistricts,
} from "../../shared/api/locations.js";

async function nativeReverseGeocodeFallback(latitude, longitude) {
  if (Platform.OS === "web") return null;
  try {
    const expoLocation = await import("expo-location");
    if (typeof expoLocation.reverseGeocodeAsync !== "function") return null;
    const rows = await expoLocation.reverseGeocodeAsync({ latitude, longitude });
    const first = Array.isArray(rows) ? rows[0] : null;
    if (!first) return null;
    const formatted = [
      first.name,
      first.street,
      first.district || first.subregion,
      first.city,
      first.region,
      first.postalCode,
    ]
      .filter(Boolean)
      .join(", ");
    return {
      latitude,
      longitude,
      formattedAddress: formatted || null,
      streetAddress: first.street || null,
      locality: first.district || first.name || first.city || null,
      subLocality: first.subregion || null,
      city: first.city || first.subregion || null,
      district: first.subregion || first.city || null,
      state: first.region || null,
      postalCode: first.postalCode || null,
    };
  } catch {
    return null;
  }
}

export default function LocationCaptureView({
  initialLocation = null,
  isOnboarding = false,
  onSave,
  onRemove,
  onSkip,
}) {
  const [mode, setMode] = useState(initialLocation ? "manual" : "choose");
  const [busy, setBusy] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [source, setSource] = useState(initialLocation?.location_source || "MANUAL");
  const [permissionStatus, setPermissionStatus] = useState(
    initialLocation?.permission_status || "UNKNOWN"
  );
  const [isVerified, setIsVerified] = useState(Boolean(initialLocation?.is_verified));

  const [latitude, setLatitude] = useState(initialLocation?.latitude ?? null);
  const [longitude, setLongitude] = useState(initialLocation?.longitude ?? null);
  const [formattedAddress, setFormattedAddress] = useState(
    initialLocation?.formatted_address || ""
  );
  const [houseOrBuilding, setHouseOrBuilding] = useState(
    initialLocation?.house_or_building || ""
  );
  const [street, setStreet] = useState(initialLocation?.street || "");
  const [locality, setLocality] = useState(initialLocation?.locality || "");
  const [subLocality, setSubLocality] = useState(initialLocation?.sub_locality || "");
  const [city, setCity] = useState(initialLocation?.city || "");
  const [district, setDistrict] = useState(initialLocation?.district || "");
  const [stateName, setStateName] = useState(initialLocation?.state || "");
  const [postalCode, setPostalCode] = useState(initialLocation?.postal_code || "");

  const [searchQuery, setSearchQuery] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const sessionTokenRef = useRef(newSessionToken());

  const [states, setStates] = useState([]);
  const [districts, setDistricts] = useState([]);
  const [showStatePicker, setShowStatePicker] = useState(false);
  const [showDistrictPicker, setShowDistrictPicker] = useState(false);

  useEffect(() => {
    fetchIndianStates()
      .then(setStates)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!stateName.trim()) {
      setDistricts([]);
      return;
    }
    const matched = states.find(
      (s) => s.name.toLowerCase() === stateName.trim().toLowerCase()
    );
    searchDistricts(matched?.id, "", { state: stateName, limit: 200 })
      .then(setDistricts)
      .catch(() => {});
  }, [stateName, states]);

  useEffect(() => {
    if (mode !== "manual") return undefined;
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSuggestions([]);
      setSearching(false);
      return undefined;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      autocompletePlacesShared(q, { sessionToken: sessionTokenRef.current })
        .then((items) => {
          if (!cancelled) setSuggestions(items);
        })
        .catch(() => {
          if (!cancelled) setSuggestions([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, mode]);

  const handleUseCurrentLocation = async () => {
    if (gpsLoading) return;
    setGpsLoading(true);
    setErrorMsg("");
    try {
      const pos = await requestCurrentDeviceLocation();
      setLatitude(pos.latitude);
      setLongitude(pos.longitude);
      setSource("GPS");
      setPermissionStatus("GRANTED");

      let resolved = null;
      try {
        resolved = await reverseGeocodeShared(pos.latitude, pos.longitude);
      } catch {
        resolved = await nativeReverseGeocodeFallback(pos.latitude, pos.longitude);
      }

      if (resolved) {
        setFormattedAddress(resolved.formattedAddress || "");
        setStreet(resolved.streetAddress || "");
        setLocality(resolved.locality || resolved.city || "");
        setSubLocality(resolved.subLocality || "");
        setCity(resolved.city || resolved.district || "");
        setDistrict(resolved.district || "");
        setStateName(resolved.state || "");
        setPostalCode(resolved.postalCode || "");
        setIsVerified(Boolean(resolved.formattedAddress || resolved.city));
      } else {
        setIsVerified(false);
        setErrorMsg(
          "GPS coordinates captured, but address lookup is unavailable. Confirm or fill your city/locality below."
        );
      }
      setMode("confirm-gps");
    } catch (err) {
      const kind = err?.kind || "failed";
      setPermissionStatus(
        kind === "denied" || kind === "blocked" ? "DENIED" : "UNAVAILABLE"
      );
      setErrorMsg(
        err?.message ||
          "Could not access your current location. You can enter it manually or skip for now."
      );
    } finally {
      setGpsLoading(false);
    }
  };

  const handleSelectSuggestion = async (item) => {
    setSuggestions([]);
    setSearchQuery(item.fullText || item.primaryText);
    setErrorMsg("");
    try {
      const details = await fetchPlaceLocationShared(item.placeId, {
        sessionToken: sessionTokenRef.current,
      });
      sessionTokenRef.current = newSessionToken();
      setLatitude(details.latitude);
      setLongitude(details.longitude);
      setFormattedAddress(details.formattedAddress || item.fullText || "");
      setStreet(details.streetAddress || "");
      setLocality(details.locality || details.city || "");
      setSubLocality(details.subLocality || "");
      setCity(details.city || details.district || "");
      setDistrict(details.district || "");
      setStateName(details.state || "");
      setPostalCode(details.postalCode || "");
      setSource("MANUAL");
      setIsVerified(true);
    } catch (err) {
      setErrorMsg(err?.message || "Could not load address details.");
    }
  };

  const handleSave = async () => {
    const cleanLocality = locality.trim();
    const cleanCity = city.trim();
    const cleanDistrict = district.trim();
    const cleanState = stateName.trim();
    const cleanPin = postalCode.trim();
    const cleanFormatted =
      formattedAddress.trim() ||
      [houseOrBuilding, street, cleanLocality, cleanCity, cleanDistrict, cleanState, cleanPin]
        .map((v) => v.trim())
        .filter(Boolean)
        .join(", ");

    if (
      !cleanFormatted &&
      !cleanCity &&
      !cleanDistrict &&
      !cleanState &&
      !cleanLocality &&
      !cleanPin &&
      (latitude == null || longitude == null)
    ) {
      setErrorMsg("Please detect your GPS location or enter your city, locality, or state.");
      return;
    }

    if (cleanPin && !/^[1-9]\d{5}$/.test(cleanPin)) {
      setErrorMsg("Enter a valid 6-digit Indian PIN code.");
      return;
    }

    setBusy(true);
    setErrorMsg("");
    try {
      await onSave({
        latitude,
        longitude,
        formatted_address: cleanFormatted || null,
        house_or_building: houseOrBuilding.trim() || null,
        street: street.trim() || null,
        locality: cleanLocality || null,
        sub_locality: subLocality.trim() || null,
        city: cleanCity || null,
        district: cleanDistrict || null,
        state: cleanState || null,
        postal_code: cleanPin || null,
        country: "India",
        location_source: source,
        permission_status: permissionStatus,
        is_verified: isVerified,
      });
    } catch (err) {
      setErrorMsg(err?.message || "Could not save your location.");
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    if (!onRemove) return;
    setBusy(true);
    setErrorMsg("");
    try {
      await onRemove();
    } catch (err) {
      setErrorMsg(err?.message || "Could not remove saved location.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerRow}>
        <View style={styles.iconCircle}>
          <MapPin size={22} color={COLORS.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Where are you looking from?</Text>
          <Text style={styles.subtitle}>
            Allow Restamp to access your location so we can show relevant properties and recommendations around you.
          </Text>
        </View>
      </View>

      {errorMsg ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>{errorMsg}</Text>
        </View>
      ) : null}

      {mode === "choose" ? (
        <View style={styles.actionsWrap}>
          <TouchableOpacity
            style={styles.primaryBtn}
            activeOpacity={0.85}
            disabled={gpsLoading}
            onPress={handleUseCurrentLocation}
          >
            {gpsLoading ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Navigation size={18} color="#FFFFFF" />
            )}
            <Text style={styles.primaryBtnText}>
              {gpsLoading ? "Detecting location..." : "Use my current location"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.secondaryBtn}
            activeOpacity={0.85}
            onPress={() => {
              setSource("MANUAL");
              setMode("manual");
            }}
          >
            <Search size={18} color="#0F172A" />
            <Text style={styles.secondaryBtnText}>Enter location manually</Text>
          </TouchableOpacity>

          {onSkip ? (
            <TouchableOpacity style={styles.skipBtn} onPress={onSkip} activeOpacity={0.7}>
              <Text style={styles.skipBtnText}>
                {isOnboarding ? "Skip for now" : "Cancel"}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : (
        <View style={styles.formWrap}>
          {mode === "confirm-gps" ? (
            <View style={styles.detectedCard}>
              <View style={styles.detectedTop}>
                <Check size={16} color="#15803D" />
                <Text style={styles.detectedTitle}>Detected Location</Text>
              </View>
              <Text style={styles.detectedAddr}>
                {formattedAddress ||
                  [locality, city, district, stateName, postalCode].filter(Boolean).join(", ") ||
                  (latitude != null && longitude != null
                    ? `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
                    : "Current GPS location")}
              </Text>
              <View style={styles.detectedLinks}>
                <TouchableOpacity onPress={handleUseCurrentLocation}>
                  <Text style={styles.linkBlue}>Re-detect GPS</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    setSource("MANUAL");
                    setMode("manual");
                  }}
                >
                  <Text style={styles.linkMuted}>Edit / enter another location</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <View style={styles.inlineRow}>
                <TouchableOpacity
                  style={styles.inlineAction}
                  onPress={handleUseCurrentLocation}
                  disabled={gpsLoading}
                >
                  {gpsLoading ? (
                    <ActivityIndicator size="small" color={COLORS.primary} />
                  ) : (
                    <Navigation size={14} color={COLORS.primary} />
                  )}
                  <Text style={styles.linkBlue}>Use my current location</Text>
                </TouchableOpacity>
                {initialLocation && onRemove ? (
                  <TouchableOpacity
                    style={styles.inlineAction}
                    onPress={handleRemove}
                    disabled={busy}
                  >
                    <Trash2 size={14} color="#DC2626" />
                    <Text style={styles.linkDanger}>Remove saved location</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              <View style={styles.searchBox}>
                <Search size={16} color="#94A3B8" />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search area, street, landmark or city..."
                  placeholderTextColor="#94A3B8"
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                />
                {searching ? <ActivityIndicator size="small" color={COLORS.primary} /> : null}
              </View>

              {suggestions.length > 0 ? (
                <View style={styles.suggestionsList}>
                  {suggestions.map((s) => (
                    <TouchableOpacity
                      key={s.placeId}
                      style={styles.suggestionRow}
                      onPress={() => handleSelectSuggestion(s)}
                    >
                      <Text style={styles.suggestionPrimary} numberOfLines={1}>
                        {s.primaryText}
                      </Text>
                      {s.secondaryText ? (
                        <Text style={styles.suggestionSecondary} numberOfLines={1}>
                          {s.secondaryText}
                        </Text>
                      ) : null}
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
            </View>
          )}

          <Text style={styles.fieldLabel}>Locality / Area</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Indiranagar, Adyar"
            placeholderTextColor="#94A3B8"
            value={locality}
            onChangeText={(v) => {
              setLocality(v);
              setSource("MANUAL");
            }}
          />

          <Text style={styles.fieldLabel}>City</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Bengaluru, Chennai, Mumbai"
            placeholderTextColor="#94A3B8"
            value={city}
            onChangeText={(v) => {
              setCity(v);
              setSource("MANUAL");
            }}
          />

          <Text style={styles.fieldLabel}>State</Text>
          <TouchableOpacity
            style={styles.pickerBtn}
            onPress={() => {
              setShowStatePicker((v) => !v);
              setShowDistrictPicker(false);
            }}
          >
            <Text style={stateName ? styles.pickerVal : styles.pickerPlaceholder}>
              {stateName || "Select State"}
            </Text>
          </TouchableOpacity>
          {showStatePicker ? (
            <View style={styles.pickerList}>
              <ScrollView nestedScrollEnabled style={{ maxHeight: 160 }}>
                {states.map((s) => (
                  <TouchableOpacity
                    key={s.id}
                    style={styles.pickerItem}
                    onPress={() => {
                      setStateName(s.name);
                      setDistrict("");
                      setShowStatePicker(false);
                      setSource("MANUAL");
                    }}
                  >
                    <Text style={styles.pickerItemText}>{s.name}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          ) : null}

          <Text style={styles.fieldLabel}>District</Text>
          {districts.length > 0 ? (
            <>
              <TouchableOpacity
                style={styles.pickerBtn}
                onPress={() => {
                  setShowDistrictPicker((v) => !v);
                  setShowStatePicker(false);
                }}
              >
                <Text style={district ? styles.pickerVal : styles.pickerPlaceholder}>
                  {district || "Select District"}
                </Text>
              </TouchableOpacity>
              {showDistrictPicker ? (
                <View style={styles.pickerList}>
                  <ScrollView nestedScrollEnabled style={{ maxHeight: 160 }}>
                    {districts.map((d) => (
                      <TouchableOpacity
                        key={`${d.id}-${d.name}`}
                        style={styles.pickerItem}
                        onPress={() => {
                          setDistrict(d.name);
                          setShowDistrictPicker(false);
                          setSource("MANUAL");
                        }}
                      >
                        <Text style={styles.pickerItemText}>{d.name}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              ) : null}
            </>
          ) : (
            <TextInput
              style={styles.input}
              placeholder="District"
              placeholderTextColor="#94A3B8"
              value={district}
              onChangeText={(v) => {
                setDistrict(v);
                setSource("MANUAL");
              }}
            />
          )}

          <View style={styles.twoCol}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Building / House</Text>
              <TextInput
                style={styles.input}
                placeholder="Optional"
                placeholderTextColor="#94A3B8"
                value={houseOrBuilding}
                onChangeText={(v) => {
                  setHouseOrBuilding(v);
                  setSource("MANUAL");
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>PIN Code</Text>
              <TextInput
                style={styles.input}
                placeholder="6-digit PIN"
                placeholderTextColor="#94A3B8"
                keyboardType="numeric"
                maxLength={6}
                value={postalCode}
                onChangeText={(v) => {
                  setPostalCode(v.replace(/\D/g, "").slice(0, 6));
                  setSource("MANUAL");
                }}
              />
            </View>
          </View>

          <View style={styles.footerBtns}>
            {onSkip ? (
              <TouchableOpacity style={styles.cancelBtn} onPress={onSkip} disabled={busy}>
                <Text style={styles.cancelBtnText}>
                  {isOnboarding ? "Skip for now" : "Cancel"}
                </Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={[styles.primaryBtn, { flex: 1 }, busy && { opacity: 0.6 }]}
              onPress={handleSave}
              disabled={busy}
            >
              {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
              <Text style={styles.primaryBtnText}>Confirm & Save Location</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 20, paddingBottom: 32 },
  headerRow: { flexDirection: "row", alignItems: "flex-start", gap: 12, marginBottom: 16 },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 19, fontWeight: "700", color: "#0F172A", marginBottom: 4 },
  subtitle: { fontSize: 13, color: "#64748B", lineHeight: 19 },
  errorBanner: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  errorBannerText: { fontSize: 12, color: "#92400E", lineHeight: 17 },
  actionsWrap: { gap: 12, marginTop: 8 },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 16,
  },
  primaryBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  secondaryBtn: {
    backgroundColor: "#FFFFFF",
    borderColor: "#E2E8F0",
    borderWidth: 1,
    borderRadius: 12,
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 16,
  },
  secondaryBtnText: { color: "#0F172A", fontSize: 14, fontWeight: "600" },
  skipBtn: { alignItems: "center", paddingVertical: 10 },
  skipBtnText: { color: "#64748B", fontSize: 13, fontWeight: "600" },
  formWrap: { gap: 10 },
  detectedCard: {
    backgroundColor: "#F0FDF4",
    borderColor: "#BBF7D0",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 4,
  },
  detectedTop: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 },
  detectedTitle: { fontSize: 13, fontWeight: "700", color: "#14532D" },
  detectedAddr: { fontSize: 13, color: "#166534", lineHeight: 18 },
  detectedLinks: { flexDirection: "row", gap: 16, marginTop: 8 },
  inlineRow: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: 10 },
  inlineAction: { flexDirection: "row", alignItems: "center", gap: 5 },
  linkBlue: { fontSize: 12, fontWeight: "700", color: COLORS.primary },
  linkMuted: { fontSize: 12, fontWeight: "600", color: "#475569" },
  linkDanger: { fontSize: 12, fontWeight: "600", color: "#DC2626" },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    backgroundColor: "#FFFFFF",
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, color: "#0F172A" },
  suggestionsList: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    overflow: "hidden",
  },
  suggestionRow: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#F1F5F9" },
  suggestionPrimary: { fontSize: 13, fontWeight: "600", color: "#0F172A" },
  suggestionSecondary: { fontSize: 11, color: "#64748B", marginTop: 2 },
  fieldLabel: { fontSize: 12, fontWeight: "600", color: "#475569", marginTop: 4 },
  input: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
    fontSize: 14,
    color: "#0F172A",
    backgroundColor: "#FFFFFF",
  },
  pickerBtn: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
  },
  pickerVal: { fontSize: 14, color: "#0F172A" },
  pickerPlaceholder: { fontSize: 14, color: "#94A3B8" },
  pickerList: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 10,
    backgroundColor: "#FFFFFF",
  },
  pickerItem: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#F1F5F9" },
  pickerItemText: { fontSize: 13, color: "#0F172A" },
  twoCol: { flexDirection: "row", gap: 10 },
  footerBtns: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 14 },
  cancelBtn: {
    paddingHorizontal: 16,
    height: 48,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F1F5F9",
  },
  cancelBtnText: { fontSize: 13, fontWeight: "600", color: "#475569" },
});
