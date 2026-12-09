import React, { useState, useMemo, useEffect, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
} from "react-native";
import { ScrollView } from "../../../shared/components/KeyboardSafe.js";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ArrowLeft,
  Search,
  Check,
  MapPin,
  Crown,
  X,
  MoreVertical,
  Sparkles,
} from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import { useAgent } from "../context/DealerAreaContext.js";
import {
  addAgentPlanLocalities,
  fetchAgentPlan,
  startAgentTrial,
  AGENT_TRIAL_PLAN_ID,
} from "../../../shared/api/dealerAreaPlans.js";
import { promptAgentUpgrade } from "../utils/dealerAreaUpgrade.js";
import {
  fetchAgentLocationGroups,
  filterAgentGroups,
  groupLabel,
} from "../../../shared/api/dealerLocations.js";
import { stateOptions } from "../../dealer/utils/dealerCoverageCore.js";
import {
  localityKey,
  locationSelectMode,
  newLocalitiesToAdd,
  planAllowance,
} from "../utils/dealerAreaCore.js";

// Location options come from the backend Agent Location Master (one per PIN
// code, the same list as the website): GET /locations/agent-groups.

// The agent free trial: ONE area, no payment, unlimited owner numbers.
const TRIAL_PLAN = { id: AGENT_TRIAL_PLAN_ID, name: "Dealer Free Trial", locationLimit: 1, isTrial: true };

// `onTrialStarted`: set when AgentNavigator shows this screen as the
// first-time setup (no plan yet); otherwise the trial opens the agent tabs.
export default function AgentLocationSelectScreen({ route, navigation, onTrialStarted }) {
  const {
    agentPlan: activePlan,
    selectedLocalities: coveredLocalities,
    hasActivePlan,
    isPlanExpired,
    applyServerPlan,
  } = useAgent();
  // Unused localities already paid for in the active plan can be added here
  // without another purchase; the server enforces the plan limit too.
  const allowance = planAllowance(activePlan, coveredLocalities, { hasActivePlan, isPlanExpired });

  // Free-trial setup: the Menu's "Start free trial" or AgentNavigator's
  // first-time gate (an agent with no plan yet).
  const trialSetup = route?.params?.trial === true && !allowance.active;

  // Plan passed from MenuScreen / the agent profile
  const initialPlan = (trialSetup ? TRIAL_PLAN : null) || route?.params?.plan || (allowance.active ? activePlan : null) || {
    id: "agent-pro",
    name: "Dealer Pro Plan",
    locationLimit: 10,
    price: "₹6,999",
    priceNumeric: 6999,
    validity: "30 Days",
  };

  const [currentPlan, setCurrentPlan] = useState(initialPlan);
  const locationLimit = currentPlan.locationLimit || 10;

  // Selected localities state
  const initialSelected = (trialSetup ? [] : null) || route?.params?.selectedLocalities || (allowance.active ? coveredLocalities : null) || [];
  const [selectedLocalities, setSelectedLocalities] = useState(
    initialSelected.slice(0, locationLimit)
  );
  const [searchQuery, setSearchQuery] = useState("");
  // State filter (organisation only). Options come from the backend, which
  // returns only PINs of Admin-live districts.
  const [stateFilter, setStateFilter] = useState(null);
  const [expanded, setExpanded] = useState(() => new Set());

  // Agent Location Master groups (refreshed on every visit, so admin
  // additions show up without an app release).
  const [groups, setGroups] = useState([]);
  const [groupsState, setGroupsState] = useState("loading"); // loading | ok | error
  const stateChoices = useMemo(() => stateOptions(groups), [groups]);
  const loadGroups = useCallback(() => {
    setGroupsState("loading");
    fetchAgentLocationGroups({ force: true })
      .then((items) => {
        setGroups(items);
        setGroupsState("ok");
      })
      .catch(() => setGroupsState("error"));
  }, []);
  useEffect(() => {
    loadGroups();
  }, [loadGroups]);
  const groupByLabel = useMemo(() => new Map(groups.map((g) => [groupLabel(g), g])), [groups]);

  const selectedCount = selectedLocalities.length;
  const isLimitReached = selectedCount >= locationLimit;
  const [saving, setSaving] = useState(false);

  // "add": same plan as the active one -> add under it, no payment.
  // "purchase": no usable plan, or a different tier was picked.
  const mode =
    trialSetup && currentPlan.id === AGENT_TRIAL_PLAN_ID
      ? "trial"
      : locationSelectMode(allowance, activePlan, currentPlan);
  const coveredKeys = useMemo(
    () => new Set((mode === "add" ? coveredLocalities : []).map(localityKey)),
    [mode, coveredLocalities]
  );
  const selectedKeys = useMemo(() => new Set(selectedLocalities.map(localityKey)), [selectedLocalities]);
  const toAdd = mode === "add" ? newLocalitiesToAdd(selectedLocalities, coveredLocalities) : [];
  const remainingAfter = Math.max(0, locationLimit - selectedCount);
  const ctaDisabled = selectedCount === 0 || saving || (mode === "add" && toAdd.length === 0);
  let ctaLabel = `Continue (${selectedCount}/${locationLimit})`;
  if (mode === "trial") {
    ctaLabel = saving ? "Starting…" : selectedCount ? "Start Free Trial (1 area)" : "Select Your Area";
  } else if (mode === "add") {
    const noun = toAdd.length === 1 ? "Location" : "Locations";
    ctaLabel = saving
      ? "Adding…"
      : toAdd.length
      ? `Add ${toAdd.length} ${noun} (${selectedCount}/${locationLimit})`
      : `Select a New Location (${selectedCount}/${locationLimit})`;
  }

  // Plan tiers for quick switching if user wants to upgrade/downgrade
  const PLAN_TIERS = [
    {
      id: "agent-starter",
      limit: 5,
      label: "5 Locations",
      name: "Dealer Starter Plan",
      titlePrefix: "Starter ",
      titleSuffix: "Dealer (5 Locations)",
      price: "₹2,999",
      priceSub1: "Essential coverage",
      priceSub2: "billed monthly • 30 days validity",
      badge: null,
      features: [
        "5 Selected Chennai Localities",
        "Direct owner contact matching",
        "40 Verified buyer & tenant leads",
      ],
    },
    {
      id: "agent-pro",
      limit: 10,
      label: "10 Locations",
      name: "Dealer Pro Plan",
      titlePrefix: "Pro ",
      titleSuffix: "Dealer (10 Locations)",
      price: "₹6,999",
      priceSub1: "Recommended • High coverage",
      priceSub2: "billed monthly • 30 days validity",
      badge: "POPULAR",
      features: [
        "10 Selected Chennai Localities",
        "Full owner contact & property matching",
        "150 Verified buyer & tenant leads",
      ],
    },
    {
      id: "agent-elite",
      limit: 15,
      label: "15 Locations",
      name: "Dealer Elite Plan",
      titlePrefix: "Elite ",
      titleSuffix: "Agency (15 Locations)",
      price: "₹14,999",
      priceSub1: "Maximum coverage",
      priceSub2: "billed monthly • 30 days validity",
      badge: null,
      features: [
        "15 Selected Chennai Localities",
        "500+ Verified HNI buyer leads",
        "Priority visit coordination & CRM sync",
      ],
    },
  ];

  const handleSelectTier = (tier) => {
    setCurrentPlan((prev) => ({
      ...prev,
      // The server plan id must follow the tier (subscribe buys this id).
      id: tier.id,
      name: tier.name,
      locationLimit: tier.limit,
      price: tier.price,
      priceNumeric: parseInt(tier.price.replace(/[^0-9]/g, "")) || 6999,
    }));
    // If current selection exceeds new limit, slice it
    if (selectedLocalities.length > tier.limit) {
      setSelectedLocalities((prev) => prev.slice(0, tier.limit));
    }
  };

  // One option per PIN code. Covered areas from before the location master
  // (older locality names) stay listed so they never disappear.
  const filteredLocalities = useMemo(() => {
    const labels = filterAgentGroups(groups, searchQuery, stateFilter).map(groupLabel);
    const listed = new Set(groups.map((g) => localityKey(groupLabel(g))));
    const extra = searchQuery.trim() || stateFilter
      ? []
      : selectedLocalities.filter((loc) => !listed.has(localityKey(loc)));
    return [...extra, ...labels];
  }, [groups, searchQuery, stateFilter, selectedLocalities]);

  const toggleExpanded = (label) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });

  const toggleLocality = (locName) => {
    const key = localityKey(locName);
    if (selectedKeys.has(key)) {
      if (coveredKeys.has(key)) {
        Alert.alert(
          "Already in Your Plan",
          `${locName} is one of your covered locations and stays in your plan.`
        );
        return;
      }
      setSelectedLocalities((prev) => prev.filter((item) => localityKey(item) !== key));
    } else {
      if (mode === "trial") {
        // Exactly one area: picking another one replaces the choice.
        setSelectedLocalities([locName]);
        return;
      }
      if (isLimitReached && mode === "add" && activePlan?.isTrial) {
        promptAgentUpgrade(navigation, null);
        return;
      }
      if (isLimitReached) {
        Alert.alert(
          "Limit Reached",
          mode === "add"
            ? `All ${locationLimit} locations in your plan are in use. Choose a higher tier above to cover more.`
            : `You have reached your ${locationLimit}-location limit for this plan. You can upgrade to a higher tier or deselect an existing location.`
        );
        return;
      }
      setSelectedLocalities((prev) => [...prev, locName]);
    }
  };

  const addUnderActivePlan = () => {
    if (saving) return;
    if (toAdd.length === 0) {
      Alert.alert("No New Locations", "Select a location you don't cover yet to add it to your plan.");
      return;
    }
    setSaving(true);
    addAgentPlanLocalities(toAdd)
      .then((server) => {
        applyServerPlan(server);
        const added = Array.isArray(server?.added_localities) ? server.added_localities : [];
        const unmatched = Array.isArray(server?.unmatched_localities) ? server.unmatched_localities : [];
        const left = typeof server?.localities_remaining === "number" ? server.localities_remaining : null;
        const lines = [
          added.length
            ? `${added.join(", ")} added to your plan at no extra cost.`
            : "These locations were already in your plan.",
        ];
        if (unmatched.length) lines.push(`Not served yet: ${unmatched.join(", ")}.`);
        if (left != null) lines.push(`${left} location${left === 1 ? "" : "s"} remaining.`);
        Alert.alert(added.length ? "Locations Added" : "No Change", lines.join("\n"));
        navigation.goBack();
      })
      .catch((e) => {
        if (e && e.status === 409) {
          // The plan ended meanwhile: refresh it; the next Continue purchases.
          fetchAgentPlan().then((server) => server && applyServerPlan(server));
          Alert.alert("Plan Not Active", "Your dealer plan is no longer active. Choose a plan to continue.");
          return;
        }
        if (e && e.status === 422 && typeof e.detail === "string") {
          Alert.alert("Couldn't Add Locations", e.detail);
          return;
        }
        Alert.alert("Couldn't Add Locations", "Please check your connection and try again.");
      })
      .finally(() => setSaving(false));
  };

  const startTrial = () => {
    if (saving || selectedLocalities.length !== 1) return;
    setSaving(true);
    startAgentTrial(selectedLocalities[0])
      .then((server) => {
        applyServerPlan(server);
        if (onTrialStarted) {
          onTrialStarted(server);
        } else {
          navigation.navigate("DealerNavigator", { screen: "Dashboard" });
        }
      })
      .catch((e) => {
        if (e && e.status === 409) {
          Alert.alert(
            "Free Trial Unavailable",
            "This account already has an dealer plan or has used its free trial. Choose a plan to add areas."
          );
          return;
        }
        if (e && e.status === 422 && typeof e.detail === "string") {
          Alert.alert("Area Not Available", e.detail);
          return;
        }
        Alert.alert("Couldn't Start Free Trial", "Please check your connection and try again.");
      })
      .finally(() => setSaving(false));
  };

  const handleContinue = () => {
    if (selectedCount === 0) {
      Alert.alert("Selection Required", "Please select at least 1 locality to continue.");
      return;
    }
    if (mode === "trial") {
      startTrial();
      return;
    }
    if (mode === "add") {
      addUnderActivePlan();
      return;
    }
    navigation.navigate("AgentPlanConfirm", {
      plan: currentPlan,
      selectedLocalities,
    });
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* TOP HEADER: Circular Back Button | Centered Title | Circular More Button */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.circleBtn}
          onPress={() => navigation.goBack()}
          activeOpacity={0.7}
        >
          <ArrowLeft size={20} color="#111111" strokeWidth={2.2} />
        </TouchableOpacity>

        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>{mode === "trial" ? "Choose Your Area" : "Choose Your Locations"}</Text>
          <Text style={styles.headerSubtitle}>
            {mode === "trial"
              ? "Free trial · 1 area · unlimited owner numbers"
              : `${selectedCount} of ${locationLimit} Localities Selected`}
            {mode === "add" ? ` · ${remainingAfter} remaining` : ""}
          </Text>
        </View>

        <TouchableOpacity
          style={styles.circleBtn}
          onPress={() =>
            Alert.alert(
              "Location Coverage",
              `Select up to ${locationLimit} prime locations in Chennai where you want to receive exclusive buyer enquiries.`
            )
          }
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <MoreVertical size={20} color="#111111" strokeWidth={2} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* 3 Small Cards in 1 Row (Simplified, No Button, Matching Reference Design) */}
        <View style={styles.tierCardsRowSection}>
          <View style={styles.tierHeaderRow}>
            <Text style={styles.tierSectionTitle}>CHOOSE COVERAGE TIER</Text>
            <Text style={styles.tierSectionSubtitle}>
              {locationLimit} Localities Active
            </Text>
          </View>

          <View style={styles.tierCardsRow}>
            {PLAN_TIERS.map((tier) => {
              const isTierActive = locationLimit === tier.limit;
              return (
                <TouchableOpacity
                  key={tier.limit}
                  style={[
                    styles.smallTierCard,
                    isTierActive
                      ? styles.smallTierCardActive
                      : styles.smallTierCardInactive,
                  ]}
                  onPress={() => handleSelectTier(tier)}
                  activeOpacity={0.82}
                >
                  {/* Floating Popular Badge */}
                  {tier.badge && (
                    <View style={styles.smallBadgePopular}>
                      <Sparkles size={8} color="#FFFFFF" style={{ marginRight: 2 }} />
                      <Text style={styles.smallBadgePopularText}>{tier.badge}</Text>
                    </View>
                  )}

                  {/* Row 1: Plan Name */}
                  <Text style={styles.smallTierName}>
                    {tier.titlePrefix.trim()}
                  </Text>

                  {/* Row 2: Location Count */}
                  <Text style={styles.smallTierLoc}>
                    {tier.limit} Locations
                  </Text>

                  {/* Price */}
                  <Text
                    style={[
                      styles.smallTierPrice,
                      isTierActive && styles.smallTierPriceActive,
                    ]}
                  >
                    {tier.price}
                  </Text>

                  {/* Subtext */}
                  <Text style={styles.smallTierSub}>30 Days</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Selected Localities Chips Carousel */}
        {selectedLocalities.length > 0 && (
          <View style={styles.selectedSection}>
            <Text style={styles.sectionLabel}>
              Selected Localities ({selectedLocalities.length})
            </Text>
            <View style={styles.selectedChipsWrap}>
              {selectedLocalities.map((loc) => (
                <View key={loc} style={styles.selectedLocalityChip}>
                  <MapPin size={12} color={COLORS.primary} style={{ marginRight: 4 }} />
                  <Text style={styles.selectedLocalityChipText}>{loc}</Text>
                  {coveredKeys.has(localityKey(loc)) ? null : (
                    <TouchableOpacity
                      onPress={() => toggleLocality(loc)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      style={styles.removeChipBtn}
                    >
                      <X size={12} color="#64748B" />
                    </TouchableOpacity>
                  )}
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Search Field */}
        <View style={styles.searchCard}>
          <View style={styles.searchInputRow}>
            <Search size={18} color="#94A3B8" style={{ marginRight: 10 }} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search area, locality or PIN code"
              placeholderTextColor="#94A3B8"
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCorrect={false}
              underlineColorAndroid="transparent"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery("")}>
                <X size={16} color="#94A3B8" />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* State filters (from the backend catalogue) */}
        <View style={styles.zoneChips}>
          {[null, ...stateChoices].map((z) => {
            const on = stateFilter === z;
            return (
              <TouchableOpacity
                key={z || "all"}
                style={[styles.zoneChip, on && styles.zoneChipOn]}
                onPress={() => setStateFilter(z)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.zoneChipText, on && styles.zoneChipTextOn]}>{z || "All"}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {groupsState === "loading" && <ActivityIndicator style={{ marginVertical: 20 }} color={COLORS.primary} />}
        {groupsState === "error" && (
          <TouchableOpacity onPress={loadGroups} style={{ marginVertical: 16 }}>
            <Text style={styles.groupsError}>Couldn't load locations. Tap to retry.</Text>
          </TouchableOpacity>
        )}
        {groupsState === "ok" && filteredLocalities.length === 0 && (
          <Text style={styles.groupsEmpty}>No locations match your search.</Text>
        )}

        {/* Localities List Card */}
        <View style={styles.localitiesCard}>
          {filteredLocalities.map((loc, index) => {
            const group = groupByLabel.get(loc);
            const names = group?.localities || [];
            const isOpen = expanded.has(loc);
            const shown = isOpen ? names : names.slice(0, 3);
            const isSelected = selectedKeys.has(localityKey(loc));
            const isDisabled = isLimitReached && !isSelected;
            const isLast = index === filteredLocalities.length - 1;

            return (
              <TouchableOpacity
                key={loc}
                style={[
                  styles.localityRow,
                  !isLast && styles.localityRowBorder,
                  isDisabled && styles.localityRowDisabled,
                ]}
                onPress={() => toggleLocality(loc)}
                activeOpacity={isDisabled ? 1 : 0.75}
              >
                <View style={styles.localityLeft}>
                  <View style={[styles.pinIconBox, isSelected && styles.pinIconBoxSelected]}>
                    <MapPin size={16} color={isSelected ? "#2563EB" : "#64748B"} />
                  </View>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text
                      style={[
                        styles.localityName,
                        isSelected && styles.localityNameSelected,
                        isDisabled && styles.localityNameDisabled,
                      ]}
                    >
                      {group ? group.primary_name : loc}
                      {group ? <Text style={styles.localityPin}>{`  ${group.pincode}`}</Text> : null}
                    </Text>
                    <Text style={styles.localityRegion}>
                      {!group
                        ? "Covered area"
                        : `${group.district || group.state || ""} · ${names.length} ${names.length === 1 ? "locality" : "localities"}`}
                    </Text>
                    {names.length > 1 && (
                      <Text style={styles.localityAssoc}>
                        {shown.join(", ")}
                        {names.length > shown.length ? "…" : ""}
                      </Text>
                    )}
                    {names.length > 3 && (
                      <Text
                        style={styles.localityMore}
                        onPress={() => toggleExpanded(loc)}
                        accessibilityRole="button"
                      >
                        {isOpen ? "Show less" : `Show all ${names.length}`}
                      </Text>
                    )}
                  </View>
                </View>

                {/* Right Circle Check Indicator */}
                <View
                  style={[
                    styles.radioCircle,
                    isSelected ? styles.radioCircleSelected : styles.radioCircleUnselected,
                    isDisabled && styles.radioCircleDisabled,
                  ]}
                >
                  {isSelected && <Check size={13} color="#FFFFFF" strokeWidth={3} />}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={{ height: 24 }} />
      </ScrollView>

      {/* BOTTOM FIXED CTA: Sleek Rounded Pill "Continue" */}
      <View style={styles.bottomBar}>
        <TouchableOpacity
          style={[styles.continueBtn, ctaDisabled && styles.continueBtnDisabled]}
          onPress={handleContinue}
          disabled={ctaDisabled}
          activeOpacity={0.88}
        >
          <Text style={[styles.continueBtnText, ctaDisabled && styles.continueBtnTextDisabled]}>
            {ctaLabel}
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 16,
    backgroundColor: "#FFFFFF",
  },
  circleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#EEF2F6",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  headerTitleWrap: {
    alignItems: "center",
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "500",
    color: "#111111",
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 2,
    fontWeight: "400",
  },
  container: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 24,
  },
  tierCardsRowSection: {
    marginBottom: 16,
    paddingTop: 10,
  },
  tierHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  tierSectionTitle: {
    fontSize: 11,
    fontWeight: "700",
    color: "#94A3B8",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  tierSectionSubtitle: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.primary,
  },
  tierCardsRow: {
    flexDirection: "row",
    gap: 8,
  },
  smallTierCard: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
    position: "relative",
  },
  smallTierCardActive: {
    borderColor: "#2563EB",
    borderWidth: 2,
    backgroundColor: "#EFF6FF",
    shadowColor: "#2563EB",
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  smallTierCardInactive: {
    borderColor: "#E2E8F0",
    borderWidth: 1,
    backgroundColor: "#FFFFFF",
  },
  smallBadgePopular: {
    position: "absolute",
    top: -10,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#2563EB",
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 9,
    zIndex: 10,
    shadowColor: "#2563EB",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 3,
    elevation: 3,
  },
  smallBadgePopularText: {
    fontSize: 8,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: 0.4,
  },
  smallTierName: {
    fontSize: 13,
    fontWeight: "800",
    color: "#2563EB",
    textAlign: "center",
  },
  smallTierLoc: {
    fontSize: 11,
    fontWeight: "600",
    color: "#0F172A",
    textAlign: "center",
    marginTop: 2,
  },
  smallTierPrice: {
    fontSize: 16,
    fontWeight: "900",
    color: "#0F172A",
    marginTop: 4,
    marginBottom: 2,
    letterSpacing: -0.3,
  },
  smallTierPriceActive: {
    color: "#2563EB",
  },
  smallTierSub: {
    fontSize: 10,
    fontWeight: "500",
    color: "#64748B",
  },
  selectedSection: {
    marginBottom: 16,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: "#64748B",
    marginBottom: 8,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  selectedChipsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  selectedLocalityChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#2563EB",
    borderRadius: 16,
    paddingLeft: 10,
    paddingRight: 6,
    paddingVertical: 6,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  selectedLocalityChipText: {
    fontSize: 12,
    fontWeight: "500",
    color: "#2563EB",
    marginRight: 4,
  },
  removeChipBtn: {
    padding: 2,
  },
  searchCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#EEF2F6",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  searchInputRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 4,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: "#111111",
    fontWeight: "500",
    outlineStyle: "none",
    outlineWidth: 0,
  },
  localitiesCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: "#EEF2F6",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 2,
  },
  zoneChips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  zoneChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 100,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
  },
  zoneChipOn: { borderColor: COLORS.primary, backgroundColor: "#EFF6FF" },
  zoneChipText: { fontSize: 13, color: "#475569", fontWeight: "600" },
  zoneChipTextOn: { color: COLORS.primary },
  groupsError: { color: "#DC2626", fontSize: 13, textAlign: "center" },
  groupsEmpty: { color: "#94A3B8", fontSize: 13, textAlign: "center", marginVertical: 16 },
  localityPin: { fontSize: 13, fontWeight: "600", color: "#64748B" },
  localityAssoc: { fontSize: 12, color: "#64748B", marginTop: 3, lineHeight: 17 },
  localityMore: { fontSize: 12, color: COLORS.primary, fontWeight: "600", marginTop: 3 },
  localityRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
  },
  localityRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  localityRowDisabled: {
    opacity: 0.45,
  },
  localityLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-start",
  },
  pinIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "#F8FAFC",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  pinIconBoxSelected: {
    backgroundColor: "#EFF6FF",
  },
  localityName: {
    fontSize: 14,
    fontWeight: "500",
    color: "#111111",
  },
  localityNameSelected: {
    fontWeight: "600",
    color: "#2563EB",
  },
  localityNameDisabled: {
    color: "#94A3B8",
  },
  localityRegion: {
    fontSize: 11,
    color: "#94A3B8",
    marginTop: 2,
  },
  radioCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    justifyContent: "center",
    alignItems: "center",
  },
  radioCircleSelected: {
    backgroundColor: "#2563EB",
  },
  radioCircleUnselected: {
    borderWidth: 1.5,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
  },
  radioCircleDisabled: {
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
  },
  bottomBar: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 22,
    backgroundColor: "#FFFFFF",
  },
  continueBtn: {
    height: 54,
    borderRadius: 10,
    backgroundColor: "#2563EB",
    justifyContent: "center",
    alignItems: "center",
    shadowColor: "#2563EB",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 4,
  },
  continueBtnDisabled: {
    backgroundColor: "#E2E8F0",
    shadowOpacity: 0,
    elevation: 0,
  },
  continueBtnText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "500",
    letterSpacing: 0.2,
  },
  continueBtnTextDisabled: {
    color: "#94A3B8",
  },
});
