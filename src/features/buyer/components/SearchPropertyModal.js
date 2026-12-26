import React, { useState, useMemo, useEffect, useRef, memo } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Modal,
  Platform,
  ActivityIndicator,
} from "react-native";
import { ScrollView } from "../../../shared/components/KeyboardSafe.js";
import { SafeAreaView } from "react-native-safe-area-context";
import { Search, X, XCircle, Check, ChevronDown, Bed, Maximize2 } from "../../../shared/components/HugeIcon.js";
import SafeImage from "../../../shared/components/SafeImage.js";
import COLORS from "../../../shared/constants/colors.js";
import TYPOGRAPHY from "../../../shared/constants/typography.js";
import { apiGet } from "../../../shared/api/client.js";
import { fetchDiscoveryOptions, fetchIndianStates, searchDistricts, fetchSearchSuggestions } from "../../../shared/api/locations.js";
import { toUiProperty, buildListingParams, parseSmartQuery, normalizeLocalityAliases, STANDARD_PROPERTY_TYPES } from "../../../shared/api/mappers.js";

const PROPERTY_TYPE_OPTIONS = STANDARD_PROPERTY_TYPES.length
  ? [
      "Apartment",
      "Home / Villa",
      "Builder Floor",
      "Plot",
      "Land",
      "Studio Apartment",
      "Commercial",
    ]
  : STANDARD_PROPERTY_TYPES;

const CONSTRUCTION_STATUS_OPTIONS = [
  "All Status",
  "Ready to move",
  "Under Construction",
  "New Launch",
];

const BHK_OPTIONS = ["All BHK", "1 BHK", "2 BHK", "3 BHK", "4+ BHK"];

const BUDGET_OPTIONS = [
  "All Budgets",
  "Under ₹50L",
  "₹50L - ₹1Cr",
  "₹1Cr - ₹2Cr",
  "₹2Cr+",
];

const BUY_MIN_BUDGETS = [
  { label: "Min Amount", value: 0 },
  { label: "₹20 Lacs", value: 2000000 },
  { label: "₹40 Lacs", value: 4000000 },
  { label: "₹60 Lacs", value: 6000000 },
  { label: "₹80 Lacs", value: 8000000 },
  { label: "₹1 Crore", value: 10000000 },
  { label: "₹1.5 Crore", value: 15000000 },
  { label: "₹2 Crore", value: 20000000 },
  { label: "₹3 Crore", value: 30000000 },
  { label: "₹5 Crore", value: 50000000 },
];

const BUY_MAX_BUDGETS = [
  { label: "High / Max Amount", value: Infinity },
  { label: "₹40 Lacs", value: 4000000 },
  { label: "₹60 Lacs", value: 6000000 },
  { label: "₹80 Lacs", value: 8000000 },
  { label: "₹1 Crore", value: 10000000 },
  { label: "₹1.5 Crore", value: 15000000 },
  { label: "₹2 Crore", value: 20000000 },
  { label: "₹3 Crore", value: 30000000 },
  { label: "₹5 Crore", value: 50000000 },
  { label: "₹10 Crore+", value: 100000000 },
];

const RENT_MIN_BUDGETS = [
  { label: "Min Amount", value: 0 },
  { label: "₹10,000", value: 10000 },
  { label: "₹20,000", value: 20000 },
  { label: "₹35,000", value: 35000 },
  { label: "₹50,000", value: 50000 },
  { label: "₹75,000", value: 75000 },
  { label: "₹1 Lakh", value: 100000 },
];

const RENT_MAX_BUDGETS = [
  { label: "High / Max Amount", value: Infinity },
  { label: "₹25,000", value: 25000 },
  { label: "₹50,000", value: 50000 },
  { label: "₹75,000", value: 75000 },
  { label: "₹1 Lakh", value: 100000 },
  { label: "₹2 Lakh+", value: 200000 },
];

const AreaSquareIcon = ({ size = 15, color = "#64748B" }) => (
  <View
    style={{
      width: size,
      height: size,
      borderWidth: 1.5,
      borderColor: color,
      borderRadius: 2.5,
      justifyContent: "center",
      alignItems: "center",
      marginRight: 6,
    }}
  >
    <View
      style={{
        width: size - 6,
        height: size - 6,
        borderWidth: 1,
        borderColor: color,
        borderStyle: "dashed",
      }}
    />
  </View>
);

const MODAL_DEAL_TYPES = ["Buy", "Resale", "Rent", "Lease"];

function extractIndianPincode(raw) {
  const m = String(raw || "").match(/\b([1-9]\d{5})\b/);
  return m ? m[1] : "";
}

function stripIndianPincode(raw, pin) {
  if (!pin) return String(raw || "").trim();
  return String(raw || "")
    .replace(new RegExp(`\\b${pin}\\b`), "")
    .replace(/\s+/g, " ")
    .replace(/^[,\s-]+|[,\s-]+$/g, "")
    .trim();
}

function SearchPropertyModal({
  visible,
  onClose,
  onApply,
  // Optional: called with the tapped suggestion's UI property (carries a real
  // numeric backendId). The parent opens the detail screen and dismisses this
  // modal; without it, taps only fill the query text (legacy behavior).
  onSelectProperty,
  dealType: initialDealType = "Buy",
  initialLocality = "",
  initialState = "",
  initialDistrict = "",
  initialCity = "",
  initialPincode = "",
  initialPropertyType = "",
  initialBhk = "All BHK",
  initialStatus = "All Status",
  initialMinBudget = 0,
  initialMaxBudget = Infinity,
  initialBudgetPreset = "All Budgets",
}) {
  const [dealType, setDealType] = useState(initialDealType);
  const [localityInput, setLocalityInput] = useState(initialLocality);
  const [selectedLocality, setSelectedLocality] = useState(initialLocality);
  const [selectedState, setSelectedState] = useState(initialState);
  const [selectedDistrict, setSelectedDistrict] = useState(initialDistrict);
  const [selectedCity, setSelectedCity] = useState(initialCity);
  const [discoveryOpts, setDiscoveryOpts] = useState({
    states: [],
    districts: [],
    cities: [],
    localities: [],
    pincodes: [],
  });
  const [modalType, setModalType] = useState(initialPropertyType);
  const [modalBhk, setModalBhk] = useState(initialBhk);
  const [constructionStatus, setConstructionStatus] = useState(initialStatus);
  const [minBudget, setMinBudget] = useState(initialMinBudget);
  const [maxBudget, setMaxBudget] = useState(initialMaxBudget);
  const [modalBudget, setModalBudget] = useState(initialBudgetPreset);
  const [isMinDropdownOpen, setIsMinDropdownOpen] = useState(false);
  const [isMaxDropdownOpen, setIsMaxDropdownOpen] = useState(false);

  const [stateQuery, setStateQuery] = useState("");
  const [districtQuery, setDistrictQuery] = useState("");
  const [allStates, setAllStates] = useState([]);
  const [stateDistricts, setStateDistricts] = useState([]);

  // Live suggestions from real backend records (debounced, req-guarded).
  // Matches the user's reference design with rounded thumbnail, specs, and price.
  const [liveSuggestions, setLiveSuggestions] = useState([]);
  const [termSuggestions, setTermSuggestions] = useState([]);
  const [suggLoading, setSuggLoading] = useState(false);
  const suggReqId = useRef(0);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    fetchIndianStates().then((rows) => {
      if (active && Array.isArray(rows)) setAllStates(rows);
    }).catch(() => {});
    return () => { active = false; };
  }, [visible]);

  useEffect(() => {
    if (!visible || !selectedState) {
      setStateDistricts([]);
      return;
    }
    let active = true;
    const matched = allStates.find(
      (s) => String(s.name || "").toLowerCase() === selectedState.trim().toLowerCase()
    );
    searchDistricts(matched?.id || null, "", { state: selectedState, limit: 250 })
      .then((rows) => {
        if (active && Array.isArray(rows)) setStateDistricts(rows);
      })
      .catch(() => {
        if (active) setStateDistricts([]);
      });
    return () => { active = false; };
  }, [visible, selectedState, allStates]);

  useEffect(() => {
    if (!visible) {
      suggReqId.current++;
      setLiveSuggestions([]);
      setTermSuggestions([]);
      setSuggLoading(false);
      return undefined;
    }

    const text = (localityInput || "").trim().replace(/\s+/g, " ");
    if (text.length === 0) {
      suggReqId.current++;
      setLiveSuggestions([]);
      setTermSuggestions([]);
      setSuggLoading(false);
      return undefined;
    }

    setSuggLoading(true);
    const timer = setTimeout(() => {
      const myReq = ++suggReqId.current;
      const dealMap = { Buy: "BUY", Resale: "RESALE", Rent: "RENT", Lease: "LEASE" };
      const typeMap = {
        Apartment: "APARTMENT",
        "Home / Villa": "HOME_VILLA",
        "Builder Floor": "BUILDER_FLOOR",
        "Studio Apartment": "STUDIO_APARTMENT",
        Land: "AGRICULTURAL_LAND",
        Villa: "VILLA",
        House: "HOUSE",
        Home: "HOUSE",
        Commercial: "COMMERCIAL",
        Plot: "PLOT",
      };
      const detectedPin = extractIndianPincode(text);
      const qWithoutPin = stripIndianPincode(text, detectedPin);
      const params = { page: 1, page_size: 6 };
      if (qWithoutPin) params.q = normalizeLocalityAliases(qWithoutPin);
      if (detectedPin) params.pincode = detectedPin;
      if (dealMap[dealType]) params.deal = dealMap[dealType];
      if (typeMap[modalType]) params.property_type = typeMap[modalType];
      if (selectedState) params.state = selectedState;
      if (selectedDistrict) params.district = selectedDistrict;
      if (selectedCity) params.city = selectedCity;
      if (text.length >= 2 && !/^[1-9]\d{5}$/.test(text)) {
        fetchSearchSuggestions({
          q: text,
          deal: dealMap[dealType],
          state: selectedState || undefined,
          district: selectedDistrict || undefined,
          limit: 6,
        })
          .then((items) => {
            if (suggReqId.current !== myReq) return;
            setTermSuggestions(Array.isArray(items) ? items : []);
          })
          .catch(() => {
            if (suggReqId.current !== myReq) return;
            setTermSuggestions([]);
          });
      } else {
        setTermSuggestions([]);
      }
      apiGet("/buyer/listings", params).then(
        (data) => {
          if (suggReqId.current !== myReq) return;
          const items = Array.isArray(data.items) ? data.items : [];
          setLiveSuggestions(items.map(toUiProperty).slice(0, 6));
          setSuggLoading(false);
        },
        () => {
          if (suggReqId.current !== myReq) return;
          setLiveSuggestions([]);
          setSuggLoading(false);
        }
      );
    }, 250);
    return () => {
      clearTimeout(timer);
      suggReqId.current++;
    };
  }, [localityInput, visible, dealType, modalType, selectedState, selectedDistrict, selectedCity]);

  useEffect(() => {
    if (!visible) return undefined;
    let active = true;
    fetchDiscoveryOptions({
      state: selectedState || undefined,
      district: selectedDistrict || undefined,
      city: selectedCity || undefined,
    })
      .then((opts) => {
        if (active) setDiscoveryOpts(opts);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [visible, selectedState, selectedDistrict, selectedCity]);

  // Sync with initial props when opened
  useEffect(() => {
    if (visible) {
      setDealType(initialDealType || "Buy");
      // One search box: a PIN code is searched as text, like any location.
      const initialText = [initialLocality, initialPincode].filter(Boolean).join(" ");
      setLocalityInput(initialText);
      setSelectedLocality(initialText);
      setSelectedState(initialState || "");
      setSelectedDistrict(initialDistrict || "");
      setSelectedCity(initialCity || "");
      setModalType(initialPropertyType || "");
      // "" = not picked yet, so nothing is highlighted on open. Tapping an
      // "All ..." chip stores that value and highlights it.
      setModalBhk(initialBhk && initialBhk !== "All BHK" ? initialBhk : "");
      setConstructionStatus(initialStatus && initialStatus !== "All Status" ? initialStatus : "");
      setMinBudget(initialMinBudget || 0);
      setMaxBudget(initialMaxBudget !== undefined ? initialMaxBudget : Infinity);
      setModalBudget(initialBudgetPreset && initialBudgetPreset !== "All Budgets" ? initialBudgetPreset : "");
      setIsMinDropdownOpen(false);
      setIsMaxDropdownOpen(false);
    }
  }, [visible, initialDealType, initialLocality, initialState, initialDistrict, initialCity, initialPincode, initialPropertyType, initialBhk, initialStatus, initialMinBudget, initialMaxBudget, initialBudgetPreset]);

  const isRentDeal = dealType === "Rent" || dealType === "Lease";
  const currentMinList = isRentDeal ? RENT_MIN_BUDGETS : BUY_MIN_BUDGETS;
  const currentMaxList = isRentDeal ? RENT_MAX_BUDGETS : BUY_MAX_BUDGETS;

  const handleSelectBudgetPreset = (preset) => {
    setModalBudget(preset);
    setIsMinDropdownOpen(false);
    setIsMaxDropdownOpen(false);
    if (preset === "All Budgets") {
      setMinBudget(0);
      setMaxBudget(Infinity);
    } else if (preset === "Under ₹50L") {
      setMinBudget(0);
      setMaxBudget(5000000);
    } else if (preset === "₹50L - ₹1Cr") {
      setMinBudget(5000000);
      setMaxBudget(10000000);
    } else if (preset === "₹1Cr - ₹2Cr") {
      setMinBudget(10000000);
      setMaxBudget(20000000);
    } else if (preset === "₹2Cr+") {
      setMinBudget(20000000);
      setMaxBudget(Infinity);
    }
  };

  const budgetSummaryText = useMemo(() => {
    if (minBudget === 0 && maxBudget === Infinity) {
      return modalBudget || "All Budgets";
    }
    const minObj = currentMinList.find((b) => b.value === minBudget);
    const maxObj = currentMaxList.find((b) => b.value === maxBudget);
    if (minBudget > 0 && maxBudget < Infinity) {
      return `${minObj ? minObj.label : "₹" + minBudget} - ${maxObj ? maxObj.label : "₹" + maxBudget}`;
    }
    if (minBudget > 0) return `Above ${minObj ? minObj.label : "₹" + minBudget}`;
    if (maxBudget < Infinity) return `Up to ${maxObj ? maxObj.label : "₹" + maxBudget}`;
    return "All Budgets";
  }, [minBudget, maxBudget, modalBudget, currentMinList, currentMaxList]);

  // Live matched-properties count from the real backend (count_only).
  // The old mock-catalog count could show 0 while live suggestions showed
  // real matches, because the catalog lacks those records. Same effective
  // filters as Apply (via buildListingParams), so the count always agrees
  // with the results page. Failures hide the count instead of inventing one.
  const [liveMatchedCount, setLiveMatchedCount] = useState(null);
  const [countFailed, setCountFailed] = useState(false);
  const countReqId = useRef(0);

  useEffect(() => {
    if (!visible) return undefined;
    const timer = setTimeout(() => {
      const myReq = ++countReqId.current;
      let params;
      const rawCountQuery = selectedLocality || localityInput || "";
      const countPin = extractIndianPincode(rawCountQuery);
      const countText = stripIndianPincode(rawCountQuery, countPin);
      try {
        params = {
          ...buildListingParams(
            {
              dealType,
              propertyType: modalType,
              searchQuery: countText,
              state: selectedState || undefined,
              district: selectedDistrict || undefined,
              city: selectedCity || undefined,
              pincode: countPin || undefined,
              bhk: modalBhk,
              minRupees: minBudget,
              maxRupees: maxBudget,
              constructionStatus,
            },
            1,
            1
          ),
          count_only: true,
        };
      } catch {
        if (countReqId.current !== myReq) return;
        setCountFailed(true);
        return;
      }
      setCountFailed(false);
      apiGet("/buyer/listings", params).then(
        (data) => {
          if (countReqId.current !== myReq) return;
          setLiveMatchedCount(typeof data.total === "number" ? data.total : null);
          setCountFailed(false);
        },
        () => {
          if (countReqId.current !== myReq) return;
          setLiveMatchedCount(null);
          setCountFailed(true);
        }
      );
    }, 350);
    return () => {
      clearTimeout(timer);
      countReqId.current++;
    };
  }, [
    visible,
    dealType,
    selectedLocality,
    localityInput,
    selectedState,
    selectedDistrict,
    selectedCity,
    modalType,
    modalBhk,
    minBudget,
    maxBudget,
    constructionStatus,
  ]);

  // Conflict note: when the query text implies filters that contradict the
  // selected controls, say so plainly — explicit selections always win, on
  // both this count and the results page.
  const filterConflictNote = useMemo(() => {
    const parsed = parseSmartQuery(selectedLocality || localityInput || "");
    const conflicts = [];
    if (parsed.bedrooms != null && modalBhk && modalBhk !== "All BHK") {
      const sel = parseInt(modalBhk, 10);
      if (modalBhk !== "4+ BHK" && sel !== parsed.bedrooms) {
        conflicts.push(`“${parsed.bedrooms} BHK” in text but ${modalBhk} selected`);
      } else if (modalBhk === "4+ BHK" && parsed.bedrooms < 4) {
        conflicts.push(`“${parsed.bedrooms} BHK” in text but 4+ BHK selected`);
      }
    }
    if (parsed.property_type && modalType && modalType !== "All Types") {
      const typeNames = {
        APARTMENT: "Apartment",
        VILLA: "Home / Villa",
        HOUSE: "Home / Villa",
        HOME: "Home / Villa",
        HOME_VILLA: "Home / Villa",
        BUILDER_FLOOR: "Builder Floor",
        STUDIO_APARTMENT: "Studio Apartment",
        LAND: "Land",
        AGRICULTURAL_LAND: "Land",
        COMMERCIAL: "Commercial",
        PLOT: "Plot",
      };
      const implied = typeNames[parsed.property_type];
      if (implied && implied.toLowerCase() !== String(modalType).toLowerCase()) {
        conflicts.push(`“${parsed.property_type.charAt(0) + parsed.property_type.slice(1).toLowerCase()}” in text but ${modalType} selected`);
      }
    }
    if (conflicts.length === 0) return null;
    return `Note: ${conflicts.join("; ")} — selected filters will be used.`;
  }, [selectedLocality, localityInput, modalBhk, modalType]);

  const handleClearFilters = () => {
    setSelectedLocality("");
    setLocalityInput("");
    setSelectedState("");
    setSelectedDistrict("");
    setStateQuery("");
    setDistrictQuery("");
    setSelectedCity("");
    setModalType("");
    setModalBhk("");
    setMinBudget(0);
    setMaxBudget(Infinity);
    setModalBudget("");
    setConstructionStatus("");
    setIsMinDropdownOpen(false);
    setIsMaxDropdownOpen(false);
  };

  const handleApply = () => {
    setIsMinDropdownOpen(false);
    setIsMaxDropdownOpen(false);
    if (onApply) {
      const rawApplyText = selectedLocality || localityInput || "";
      const detectedPin = extractIndianPincode(rawApplyText);
      const localityText = detectedPin ? stripIndianPincode(rawApplyText, detectedPin) : rawApplyText;
      onApply({
        locality: localityText,
        state: selectedState || "",
        district: selectedDistrict || "",
        city: selectedCity || "",
        pincode: detectedPin,
        propertyType: modalType,
        bhk: modalBhk || "All BHK",
        budgetMin: minBudget,
        budgetMax: maxBudget,
        modalBudget: modalBudget || "All Budgets",
        constructionStatus: constructionStatus || "All Status",
        dealType: dealType,
      });
    }
  };

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.modalSafeArea}>
        {/* Header */}
        <View style={styles.modalHeader}>
          <Text style={styles.modalHeaderTitle}>Search Property</Text>
          <TouchableOpacity style={styles.modalCloseBtn} onPress={onClose} activeOpacity={0.8}>
            <X size={20} color="#0F172A" />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.modalScroll}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.modalScrollContent}
        >
          {/* 1. LOCATION INPUT & PAN-INDIA FILTERS */}
          <View style={styles.modalCard}>
            <Text style={styles.modalSectionLabel}>Search Location Across India</Text>

            {/* Deal type tabs (Buy / Resale / Rent / Lease) */}
            <View style={styles.dealTabsRow}>
              {MODAL_DEAL_TYPES.map((type) => {
                const isActive = dealType === type;
                return (
                  <TouchableOpacity
                    key={type}
                    style={[styles.dealTab, isActive && styles.dealTabActive]}
                    onPress={() => setDealType(type)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.dealTabText, isActive && styles.dealTabTextActive]}>
                      {type}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.modalInputRow}>
              <Search size={16} color="#94A3B8" style={{ marginRight: 10 }} />
              <TextInput
                style={styles.modalTextInput}
                placeholder="Search city, locality, project or PIN code"
                placeholderTextColor="#94A3B8"
                value={localityInput}
                underlineColorAndroid="transparent"
                onChangeText={(text) => {
                  setLocalityInput(text);
                  setSelectedLocality(text);
                }}
              />
              {localityInput.length > 0 && (
                <TouchableOpacity onPress={() => { setLocalityInput(""); setSelectedLocality(""); }}>
                  <XCircle size={16} color="#94A3B8" />
                </TouchableOpacity>
              )}
            </View>

            {/* Quick Suggestions from Pan-India autocomplete (right below search box) */}
            {termSuggestions.length > 0 ? (
              <View style={[styles.suggestionsListContainer, { marginBottom: 8 }]}>
                <Text style={styles.suggestionsHeading}>Quick Suggestions</Text>
                <View style={styles.chipsWrap}>
                  {termSuggestions.map((item, idx) => (
                    <TouchableOpacity
                      key={`${item.kind || "s"}-${item.value || item.label}-${idx}`}
                      style={styles.localityChip}
                      onPress={() => {
                        if (item.kind === "state") {
                          setSelectedState(item.value || item.label);
                          setStateQuery(item.value || item.label);
                          setSelectedDistrict("");
                          setDistrictQuery("");
                        } else if (item.kind === "district") {
                          if (item.state) {
                            setSelectedState(item.state);
                            setStateQuery(item.state);
                          }
                          setSelectedDistrict(item.value || item.label);
                          setDistrictQuery(item.value || item.label);
                        } else if (item.kind === "property_type") {
                          const label = item.label || item.value;
                          if (PROPERTY_TYPE_OPTIONS.includes(label)) {
                            setModalType(label);
                          } else {
                            setLocalityInput(item.value || item.label);
                            setSelectedLocality(item.value || item.label);
                          }
                        } else {
                          const nextVal = item.value || item.label || "";
                          setLocalityInput(nextVal);
                          setSelectedLocality(nextVal);
                        }
                      }}
                    >
                      <Text style={styles.localityChipText}>
                        {item.label}{item.subtitle ? ` (${item.subtitle})` : ""}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Live matching properties / suggestions matching reference design */}
            {(suggLoading || liveSuggestions.length > 0) ? (
              <View style={styles.suggestionsListContainer}>
                <Text style={styles.suggestionsHeading}>
                  {suggLoading && liveSuggestions.length === 0 ? "Searching…" : "Matching Properties"}
                </Text>
                {suggLoading && liveSuggestions.length === 0 ? (
                  <ActivityIndicator size="small" color={COLORS.primary} style={{ marginVertical: 14 }} />
                ) : (
                  liveSuggestions.map((s, index) => (
                    <View key={String(s.backendId ?? s.id ?? index)}>
                      <TouchableOpacity
                        style={styles.suggestionItemRow}
                        activeOpacity={0.88}
                        onPress={() => {
                          if (onSelectProperty && typeof s.backendId === "number") {
                            onSelectProperty(s);
                          } else {
                            setSelectedLocality(s.title);
                            setLocalityInput(s.title);
                          }
                        }}
                      >
                        <SafeImage
                          source={{ uri: s.image }}
                          style={styles.suggestionThumb}
                          resizeMode="cover"
                        />
                        <View style={styles.suggestionInfo}>
                          <Text style={styles.suggestionTitleText} numberOfLines={1}>
                            {s.address || s.title}
                          </Text>
                          <View style={styles.suggestionSpecsRow}>
                            <Bed size={16} color="#64748B" strokeWidth={1.8} style={{ marginRight: 6 }} />
                            <Text style={styles.suggestionSpecText}>
                              {s.beds
                                ? `${s.beds} ${s.beds === 1 ? "Bedroom" : "Bedrooms"}`
                                : "Bedrooms not specified"}
                            </Text>
                            {s.sqft ? (
                              <>
                                <View style={{ width: 14 }} />
                                <AreaSquareIcon size={14} color="#64748B" />
                                <Text style={styles.suggestionSpecText}>{s.sqft} sqft</Text>
                              </>
                            ) : null}
                          </View>
                          <Text style={styles.suggestionPriceText}>
                            {s.price || "Price unavailable"}
                          </Text>
                        </View>
                      </TouchableOpacity>
                      {index < liveSuggestions.length - 1 && (
                        <View style={styles.suggestionDivider} />
                      )}
                    </View>
                  ))
                )}
              </View>
            ) : null}

            {/* State & District Autocomplete (All India default when unset) */}
            <Text style={styles.modalSubLabel}>State (optional — All India if unselected)</Text>
            <View style={[styles.modalInputRow, { marginBottom: 8 }]}>
              <Search size={15} color="#94A3B8" style={{ marginRight: 8 }} />
              <TextInput
                style={styles.modalTextInput}
                placeholder="Type state name (e.g. Tamil Nadu, Karnataka)..."
                placeholderTextColor="#94A3B8"
                value={selectedState || stateQuery}
                underlineColorAndroid="transparent"
                onChangeText={(text) => {
                  setStateQuery(text);
                  if (selectedState && text.toLowerCase() !== selectedState.toLowerCase()) {
                    setSelectedState("");
                    setSelectedDistrict("");
                    setDistrictQuery("");
                  }
                }}
              />
              {(selectedState || stateQuery) ? (
                <TouchableOpacity
                  onPress={() => {
                    setSelectedState("");
                    setStateQuery("");
                    setSelectedDistrict("");
                    setDistrictQuery("");
                    setSelectedCity("");
                  }}
                >
                  <XCircle size={16} color="#94A3B8" />
                </TouchableOpacity>
              ) : null}
            </View>
            {(() => {
              const stateNames = Array.from(
                new Set([
                  ...allStates.map((s) => s.name).filter(Boolean),
                  ...(discoveryOpts.states || []),
                ])
              );
              const qLower = (stateQuery || "").trim().toLowerCase();
              const filteredStates = stateNames
                .filter((st) => !qLower || st.toLowerCase().includes(qLower))
                .slice(0, qLower ? 8 : 6);
              if (filteredStates.length === 0) return null;
              return (
                <View style={[styles.chipsWrap, { marginBottom: 6 }]}>
                  {filteredStates.map((st) => {
                    const active = selectedState.toLowerCase() === st.toLowerCase();
                    return (
                      <TouchableOpacity
                        key={st}
                        style={[styles.localityChip, active && styles.localityChipSelected]}
                        onPress={() => {
                          setSelectedState(active ? "" : st);
                          setStateQuery(active ? "" : st);
                          setSelectedDistrict("");
                          setDistrictQuery("");
                          setSelectedCity("");
                        }}
                      >
                        <Text style={[styles.localityChipText, active && styles.localityChipTextSelected]}>
                          {active ? "✓ " : ""}{st}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              );
            })()}

            <Text style={[styles.modalSubLabel, { marginTop: 8 }]}>
              District {selectedState ? `in ${selectedState}` : "(select a State first)"}
            </Text>
            <View style={[styles.modalInputRow, { marginBottom: 8 }]}>
              <Search size={15} color="#94A3B8" style={{ marginRight: 8 }} />
              <TextInput
                style={styles.modalTextInput}
                placeholder={selectedState ? `Type district in ${selectedState}...` : "Select a State to filter districts"}
                placeholderTextColor="#94A3B8"
                editable={Boolean(selectedState)}
                value={selectedDistrict || districtQuery}
                underlineColorAndroid="transparent"
                onChangeText={(text) => {
                  setDistrictQuery(text);
                  if (selectedDistrict && text.toLowerCase() !== selectedDistrict.toLowerCase()) {
                    setSelectedDistrict("");
                  }
                }}
              />
              {(selectedDistrict || districtQuery) ? (
                <TouchableOpacity
                  onPress={() => {
                    setSelectedDistrict("");
                    setDistrictQuery("");
                  }}
                >
                  <XCircle size={16} color="#94A3B8" />
                </TouchableOpacity>
              ) : null}
            </View>
            {selectedState ? (() => {
              const distNames = Array.from(
                new Set([
                  ...stateDistricts.map((d) => d.name).filter(Boolean),
                  ...(discoveryOpts.districts || []),
                ])
              );
              const dLower = (districtQuery || "").trim().toLowerCase();
              const filteredDistricts = distNames
                .filter((d) => !dLower || d.toLowerCase().includes(dLower))
                .slice(0, dLower ? 10 : 8);
              if (filteredDistricts.length === 0) return null;
              return (
                <View style={[styles.chipsWrap, { marginBottom: 6 }]}>
                  {filteredDistricts.map((dName) => {
                    const active = selectedDistrict.toLowerCase() === dName.toLowerCase();
                    return (
                      <TouchableOpacity
                        key={dName}
                        style={[styles.localityChip, active && styles.localityChipSelected]}
                        onPress={() => {
                          setSelectedDistrict(active ? "" : dName);
                          setDistrictQuery(active ? "" : dName);
                        }}
                      >
                        <Text style={[styles.localityChipText, active && styles.localityChipTextSelected]}>
                          {active ? "✓ " : ""}{dName}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              );
            })() : null}

            {discoveryOpts.localities.length > 0 ? (
              <>
                <Text style={[styles.modalSubLabel, { marginTop: 10 }]}>Matching Localities</Text>
                <View style={styles.chipsWrap}>
                  {discoveryOpts.localities.filter((loc) =>
                    loc.toLowerCase().replace(/[\s.]/g, "").includes(localityInput.toLowerCase().replace(/[\s.]/g, ""))
                  ).slice(0, 12).map((loc) => {
                    const isLocSelected = selectedLocality.toLowerCase() === loc.toLowerCase();
                    return (
                      <TouchableOpacity
                        key={loc}
                        style={[styles.localityChip, isLocSelected && styles.localityChipSelected]}
                        onPress={() => {
                          setSelectedLocality(loc);
                          setLocalityInput(loc);
                        }}
                      >
                        <Text style={[styles.localityChipText, isLocSelected && styles.localityChipTextSelected]}>
                          {isLocSelected ? "✓ " : "+ "}{loc}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : null}

          </View>

          {/* 2. PROPERTY TYPE */}
          <View style={styles.modalCard}>
            <Text style={styles.modalSectionLabel}>Property Type</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {PROPERTY_TYPE_OPTIONS.map((type) => {
                const isSelected = modalType === type;
                return (
                  <TouchableOpacity
                    key={type}
                    style={[styles.modalFilterChip, isSelected && styles.modalFilterChipActive]}
                    onPress={() => setModalType(isSelected ? "" : type)}
                  >
                    <Text style={[styles.modalFilterChipText, isSelected && styles.modalFilterChipTextActive]}>
                      {type}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* 3. BUDGET (MIN TO HIGH DROPDOWNS & PRESETS) */}
          <View style={styles.modalCard}>
            <View style={styles.budgetHeaderRow}>
              <Text style={styles.modalSectionLabel}>Budget</Text>
              <Text style={styles.selectedBudgetText}>{budgetSummaryText}</Text>
            </View>

            <View style={styles.budgetDropdownRow}>
              {/* Min Dropdown Button */}
              <TouchableOpacity
                style={[styles.budgetDropdownBtn, isMinDropdownOpen && styles.budgetDropdownBtnActive]}
                activeOpacity={0.8}
                onPress={() => {
                  setIsMinDropdownOpen(!isMinDropdownOpen);
                  setIsMaxDropdownOpen(false);
                }}
              >
                <Text style={styles.budgetDropdownLabel}>Min Amount</Text>
                <View style={styles.budgetDropdownValueRow}>
                  <Text style={styles.budgetDropdownValText} numberOfLines={1}>
                    {currentMinList.find((b) => b.value === minBudget)?.label || "Min Amount"}
                  </Text>
                  <ChevronDown
                    size={15}
                    color={isMinDropdownOpen ? COLORS.primary : "#64748B"}
                    style={{ transform: [{ rotate: isMinDropdownOpen ? "180deg" : "0deg" }] }}
                  />
                </View>
              </TouchableOpacity>

              <Text style={styles.budgetToText}>to</Text>

              {/* High / Max Dropdown Button */}
              <TouchableOpacity
                style={[styles.budgetDropdownBtn, isMaxDropdownOpen && styles.budgetDropdownBtnActive]}
                activeOpacity={0.8}
                onPress={() => {
                  setIsMaxDropdownOpen(!isMaxDropdownOpen);
                  setIsMinDropdownOpen(false);
                }}
              >
                <Text style={styles.budgetDropdownLabel}>High Amount</Text>
                <View style={styles.budgetDropdownValueRow}>
                  <Text style={styles.budgetDropdownValText} numberOfLines={1}>
                    {currentMaxList.find((b) => b.value === maxBudget)?.label || "High Amount"}
                  </Text>
                  <ChevronDown
                    size={15}
                    color={isMaxDropdownOpen ? COLORS.primary : "#64748B"}
                    style={{ transform: [{ rotate: isMaxDropdownOpen ? "180deg" : "0deg" }] }}
                  />
                </View>
              </TouchableOpacity>
            </View>

            {/* Min Popover Menu */}
            {isMinDropdownOpen && (
              <View style={styles.dropdownMenu}>
                <Text style={styles.dropdownMenuHeader}>Select Minimum Budget</Text>
                <ScrollView nestedScrollEnabled style={{ maxHeight: 180 }} showsVerticalScrollIndicator={true}>
                  {currentMinList.map((item) => {
                    const isItemActive = minBudget === item.value;
                    return (
                      <TouchableOpacity
                        key={item.label}
                        style={[styles.dropdownMenuItem, isItemActive && styles.dropdownMenuItemActive]}
                        onPress={() => {
                          setMinBudget(item.value);
                          setIsMinDropdownOpen(false);
                          setModalBudget("");
                        }}
                      >
                        <Text style={[styles.dropdownMenuText, isItemActive && styles.dropdownMenuTextActive]}>
                          {item.label}
                        </Text>
                        {isItemActive && <Check size={14} color={COLORS.primary} />}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Max Popover Menu */}
            {isMaxDropdownOpen && (
              <View style={styles.dropdownMenu}>
                <Text style={styles.dropdownMenuHeader}>Select High / Maximum Budget</Text>
                <ScrollView nestedScrollEnabled style={{ maxHeight: 180 }} showsVerticalScrollIndicator={true}>
                  {currentMaxList.map((item) => {
                    const isItemActive = maxBudget === item.value;
                    return (
                      <TouchableOpacity
                        key={item.label}
                        style={[styles.dropdownMenuItem, isItemActive && styles.dropdownMenuItemActive]}
                        onPress={() => {
                          setMaxBudget(item.value);
                          setIsMaxDropdownOpen(false);
                          setModalBudget("");
                        }}
                      >
                        <Text style={[styles.dropdownMenuText, isItemActive && styles.dropdownMenuTextActive]}>
                          {item.label}
                        </Text>
                        {isItemActive && <Check size={14} color={COLORS.primary} />}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Quick Preset Budget Chips */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginTop: 4 }}>
              {BUDGET_OPTIONS.map((bg) => {
                const isSelected = modalBudget === bg;
                return (
                  <TouchableOpacity
                    key={bg}
                    style={[styles.modalFilterChip, isSelected && styles.modalFilterChipActive]}
                    onPress={() => handleSelectBudgetPreset(bg)}
                  >
                    <Text style={[styles.modalFilterChipText, isSelected && styles.modalFilterChipTextActive]}>
                      {bg}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* 4. CONSTRUCTION STATUS */}
          <View style={styles.modalCard}>
            <Text style={styles.modalSectionLabel}>Construction Status</Text>
            <View style={styles.statusChipsRow}>
              {CONSTRUCTION_STATUS_OPTIONS.map((status) => {
                const isSelected = constructionStatus === status;
                return (
                  <TouchableOpacity
                    key={status}
                    style={[styles.statusFilterChip, isSelected && styles.statusFilterChipActive]}
                    onPress={() => setConstructionStatus(status)}
                  >
                    <Text style={[styles.statusFilterChipText, isSelected && styles.statusFilterChipTextActive]}>
                      {status}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* 5. BEDROOMS (BHK) */}
          <View style={styles.modalCard}>
            <Text style={styles.modalSectionLabel}>Bedrooms (BHK)</Text>
            <View style={styles.bhkRow}>
              {BHK_OPTIONS.map((bhk) => {
                const isSelected = modalBhk === bhk;
                return (
                  <TouchableOpacity
                    key={bhk}
                    style={[styles.bhkPill, isSelected && styles.bhkPillActive]}
                    onPress={() => setModalBhk(bhk)}
                  >
                    <Text style={[styles.bhkPillText, isSelected && styles.bhkPillTextActive]}>
                      {bhk}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </ScrollView>

        {/* Bottom Action Bar */}
        <View style={styles.modalBottomBar}>
          <TouchableOpacity style={styles.modalResetBtn} onPress={handleClearFilters} activeOpacity={0.7}>
            <Text style={styles.modalResetText}>Clear All</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.modalShowBtn}
            activeOpacity={0.85}
            onPress={handleApply}
          >
            <Text style={styles.modalShowBtnText}>
              {typeof liveMatchedCount === "number"
                ? `Show ${liveMatchedCount} Properties`
                : "Show Properties"}
            </Text>
          </TouchableOpacity>
        </View>
        {filterConflictNote ? (
          <Text style={[styles.modalSubLabel, { textAlign: "center", paddingHorizontal: 20, paddingBottom: 12 }]}>
            {filterConflictNote}
          </Text>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalSafeArea: {
    flex: 1,
    backgroundColor: "#F4F4F5",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: "#FFFFFF",
  },
  modalHeaderTitle: {
    fontSize: 19,
    fontWeight: "700",
    color: "#111827",
  },
  modalCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  dealTabsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 16,
  },
  dealTab: {
    paddingHorizontal: 10,
    height: 32,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  dealTabActive: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 18,
  },
  dealTabText: {
    fontSize: 17,
    fontWeight: "400",
    color: "#111827",
  },
  dealTabTextActive: {
    color: "#FFFFFF",
    fontWeight: "500",
  },
  modalScroll: {
    flex: 1,
  },
  modalScrollContent: {
    padding: 16,
    paddingBottom: 110,
    gap: 16,
  },
  modalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
  },
  modalSectionLabel: {
    fontSize: 15,
    fontWeight: "700",
    color: "#111827",
    marginBottom: 14,
  },
  modalInputRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 100,
    paddingHorizontal: 14,
    height: 44,
    marginBottom: 14,
  },
  modalTextInput: {
    flex: 1,
    ...TYPOGRAPHY.inputText,
    fontSize: 13,
    lineHeight: 18,
    height: "100%",
    paddingVertical: 0,
    textAlignVertical: "center",
    color: "#111827",
    borderWidth: 0,
    outlineStyle: "none",
    outlineWidth: 0,
    outlineColor: "transparent",
  },
  modalSubLabel: {
    fontSize: 13,
    color: "#9CA3AF",
    marginBottom: 8,
  },
  chipsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  localityChip: {
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 6,
    backgroundColor: "#EEEEEE",
    justifyContent: "center",
  },
  localityChipSelected: {
    backgroundColor: COLORS.primary,
  },
  localityChipText: {
    fontSize: 13,
    color: "#111827",
  },
  localityChipTextSelected: {
    color: "#FFFFFF",
  },
  modalFilterChip: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  modalFilterChipActive: {
    backgroundColor: "#EFF6FF",
    borderColor: "#EFF6FF",
  },
  modalFilterChipText: {
    fontSize: 13,
    fontWeight: "400",
    color: "#4B5563",
  },
  modalFilterChipTextActive: {
    color: "#111827",
    fontWeight: "600",
  },
  budgetHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  selectedBudgetText: {
    fontSize: 14,
    fontWeight: "600",
    color: COLORS.primary,
  },
  budgetDropdownRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  budgetDropdownBtn: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  budgetDropdownBtnActive: {
    borderColor: COLORS.primary,
  },
  budgetDropdownLabel: {
    fontSize: 10,
    color: "#94A3B8",
    fontWeight: "600",
    textTransform: "uppercase",
    marginBottom: 3,
  },
  budgetDropdownValueRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  budgetDropdownValText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#111827",
    flex: 1,
    marginRight: 4,
  },
  budgetToText: {
    marginHorizontal: 10,
    color: "#94A3B8",
    fontSize: 13,
    fontWeight: "600",
  },
  dropdownMenu: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 5,
    overflow: "hidden",
  },
  dropdownMenuHeader: {
    fontSize: 11,
    fontWeight: "700",
    color: "#64748B",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: "#F8FAFC",
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  dropdownMenuItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  dropdownMenuItemActive: {
    backgroundColor: "#EFF6FF",
  },
  dropdownMenuText: {
    fontSize: 13,
    color: "#334155",
    fontWeight: "500",
  },
  dropdownMenuTextActive: {
    color: COLORS.primary,
    fontWeight: "700",
  },
  statusChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  statusFilterChip: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  statusFilterChipActive: {
    backgroundColor: "#EFF6FF",
    borderColor: "#EFF6FF",
  },
  statusFilterChipText: {
    fontSize: 13,
    fontWeight: "400",
    color: "#4B5563",
  },
  statusFilterChipTextActive: {
    color: "#111827",
    fontWeight: "600",
  },
  bhkRow: {
    flexDirection: "row",
    gap: 8,
  },
  // Bedroom Style
  bhkPill: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flex: 1,
    paddingHorizontal: 0,
    backgroundColor: "#F9FAFB",
  },
  bhkPillActive: {
    backgroundColor: "#EFF6FF",
    borderColor: "#EFF6FF",
  },
  bhkPillText: {
    fontSize: 13,
    fontWeight: "400",
    color: "#4B5563",
  },
  bhkPillTextActive: {
    color: "#111827",
    fontWeight: "600",
  },
  modalBottomBar: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: Platform.OS === "ios" ? 34 : 20,
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
    elevation: 8,
  },
  modalResetBtn: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginRight: 10,
  },
  modalResetText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#6B7280",
  },
  modalShowBtn: {
    flex: 1,
    height: 48,
    borderRadius: 100,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  modalShowBtnText: {
    fontSize: 14,
    color: "#FFFFFF",
    fontWeight: "700",
  },
  suggestionsHeading: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
    marginTop: 0,
    marginBottom: 4,
  },
  suggestionsListContainer: {
    marginTop: 8,
  },
  suggestionItemRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
  },
  suggestionThumb: {
    width: 64,
    height: 64,
    borderRadius: 12,
    backgroundColor: "#F1F5F9",
  },
  suggestionInfo: {
    flex: 1,
    marginLeft: 14,
    justifyContent: "center",
  },
  suggestionTitleText: {
    fontSize: 15.5,
    fontWeight: "600",
    color: "#0F172A",
    lineHeight: 21,
  },
  suggestionSpecsRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 6,
    marginBottom: 6,
  },
  suggestionSpecText: {
    fontSize: 13.5,
    color: "#64748B",
    fontWeight: "400",
  },
  suggestionPriceText: {
    fontSize: 17,
    fontWeight: "700",
    color: "#0F172A",
  },
  suggestionDivider: {
    height: 1,
    backgroundColor: "#F1F5F9",
    marginLeft: 78,
  },
});

export default memo(SearchPropertyModal);
