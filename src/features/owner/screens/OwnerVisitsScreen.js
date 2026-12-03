import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  User,
  XCircle,
} from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import StatusBadge from "../components/StatusBadge.js";
import LeadSourceBadge from "../components/LeadSourceBadge.js";
import EmptyState from "../components/EmptyState.js";
import {
  VISIT_ACTION_STATUS,
  fetchOwnerVisit,
  fetchOwnerVisits,
  hasAnyVisitAction,
  toUiVisit,
  updateOwnerVisit,
} from "../../../shared/api/visits.js";
import { getVisitDisplay } from "../../../shared/utils/visitStatus.js";
import {
  OWNER_VISITS_PAGE_SIZE,
  hasMoreOwnerVisits,
  highlightVisitId,
  matchesOwnerVisitFilter,
  mergeVisitPages,
  ownerVisitActions,
  ownerVisitErrorMessage,
  ownerVisitSuccess,
  pinHighlightedVisit,
  replaceVisit,
} from "../utils/ownerVisits.js";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "awaiting", label: "Awaiting" },
  { id: "upcoming", label: "Upcoming" },
  { id: "completed", label: "Completed" },
  { id: "closed", label: "Closed" },
];

// Confirmation dialog copy per action. Every action sends exactly the one
// status in VISIT_ACTION_STATUS, and only when the server offered its flag.
const ACTION_COPY = {
  confirm: { title: "Confirm Site Visit", button: "Confirm", destructive: false },
  reject: { title: "Reject Visit Request", button: "Reject", destructive: true },
  decline: { title: "Decline Visit Request", button: "Decline", destructive: true },
  cancel: { title: "Cancel Site Visit", button: "Cancel Visit", destructive: true },
  complete: { title: "Complete Site Visit", button: "Complete", destructive: false },
};

function actionMessage(action, visit) {
  switch (action) {
    case "confirm":
      return `Confirm the visit on ${visit.date} at ${visit.time}?`;
    case "reject":
      return "Reject this visit request? The buyer will be notified.";
    case "decline":
      return "Decline this visit request? The buyer will be notified.";
    case "complete":
      return "Mark this confirmed visit as completed?";
    default:
      return "Cancel this site visit? The buyer will be notified.";
  }
}

export default function OwnerVisitsScreen({ navigation, route }) {
  // D5: a visit notification opens this screen with its visit id; that
  // visit is highlighted and shown first (fetched on its own if it is not
  // on a loaded page).
  const targetVisitId = highlightVisitId(route?.params?.visitId);
  const [visits, setVisits] = useState([]);
  const [total, setTotal] = useState(null);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [filter, setFilter] = useState(targetVisitId ? "all" : "awaiting");
  const [busyVisitId, setBusyVisitId] = useState(null);
  const [highlightId, setHighlightId] = useState(targetVisitId);
  const [highlightMissing, setHighlightMissing] = useState(false);
  // Synchronous in-flight guard: state updates are async, so a fast double
  // tap could otherwise send the same PATCH twice.
  const inFlight = useRef(false);

  // A new notification tap while the screen is open retargets it.
  useEffect(() => {
    if (targetVisitId) {
      setHighlightId(targetVisitId);
      setHighlightMissing(false);
      setFilter("all");
    }
  }, [targetVisitId]);

  // Fetch the highlighted visit on its own when the loaded pages miss it.
  const ensureHighlighted = useCallback((rows, id) => {
    if (!id || rows.some((v) => v.id === id)) return;
    fetchOwnerVisit(id).then(
      (row) => {
        setVisits((current) => replaceVisit(current, id, toUiVisit(row)));
        setHighlightMissing(false);
      },
      () => setHighlightMissing(true)
    );
  }, []);

  // Page 1 (first load, focus, pull-to-refresh) resets the list.
  const loadVisits = useCallback((isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    return fetchOwnerVisits({ page: 1, pageSize: OWNER_VISITS_PAGE_SIZE }).then(
      (response) => {
        const rows = (response?.items || []).map(toUiVisit);
        setVisits(rows);
        setTotal(Number.isFinite(Number(response?.total)) ? Number(response.total) : rows.length);
        setPage(1);
        setLoadError(false);
        setMoreError(false);
        setLoading(false);
        setRefreshing(false);
        ensureHighlighted(rows, highlightId);
      },
      () => {
        setLoadError(true);
        setLoading(false);
        setRefreshing(false);
      }
    );
  }, [ensureHighlighted, highlightId]);

  // D6: the next server page, merged without duplicates.
  const loadMore = useCallback(() => {
    if (loadingMore || !hasMoreOwnerVisits(visits.length, total)) return;
    setLoadingMore(true);
    fetchOwnerVisits({ page: page + 1, pageSize: OWNER_VISITS_PAGE_SIZE }).then(
      (response) => {
        setVisits((current) => mergeVisitPages(current, (response?.items || []).map(toUiVisit)));
        if (Number.isFinite(Number(response?.total))) setTotal(Number(response.total));
        setPage((p) => p + 1);
        setMoreError(false);
        setLoadingMore(false);
      },
      () => {
        setMoreError(true);
        setLoadingMore(false);
      }
    );
  }, [loadingMore, page, total, visits.length]);

  useFocusEffect(
    useCallback(() => {
      loadVisits();
    }, [loadVisits])
  );

  // Re-read ONE visit from the server (after a write, or after a refusal),
  // so its status and buttons are the server's current truth. A 404 means it
  // is no longer ours to see: drop it.
  const refreshVisit = useCallback(async (visitId) => {
    try {
      const row = await fetchOwnerVisit(visitId);
      setVisits((current) => replaceVisit(current, visitId, toUiVisit(row)));
    } catch (error) {
      if (error?.status === 404) setVisits((current) => replaceVisit(current, visitId, null));
    }
  }, []);

  const counts = useMemo(() => {
    const next = {};
    FILTERS.forEach((item) => {
      next[item.id] = visits.filter((visit) => matchesOwnerVisitFilter(visit, item.id)).length;
    });
    return next;
  }, [visits]);

  const visibleVisits = useMemo(
    () => pinHighlightedVisit(visits.filter((visit) => matchesOwnerVisitFilter(visit, filter)), highlightId),
    [visits, filter, highlightId]
  );

  const applyAction = async (visit, action) => {
    const status = VISIT_ACTION_STATUS[action];
    // Re-check the flag at send time: only a server-offered action is sent.
    if (typeof visit?.id !== "number" || !status || !ownerVisitActions(visit)[action]) return;
    if (inFlight.current) return;
    inFlight.current = true;
    setBusyVisitId(visit.id);
    try {
      const row = await updateOwnerVisit(visit.id, { status });
      if (row && row.id === visit.id) {
        setVisits((current) => replaceVisit(current, visit.id, toUiVisit(row)));
      } else {
        await refreshVisit(visit.id);
      }
      const done = ownerVisitSuccess(status);
      Alert.alert(done.title, done.message);
    } catch (error) {
      const copy = ownerVisitErrorMessage(error, action);
      Alert.alert(copy.title, copy.message);
      // The visit may have changed elsewhere (refused transition, closed
      // lead, buyer cancelled): show its real state and fresh buttons.
      if (error?.status !== 401 && error?.kind !== "login") await refreshVisit(visit.id);
    } finally {
      inFlight.current = false;
      setBusyVisitId(null);
    }
  };

  const confirmAction = (visit, action) => {
    const copy = ACTION_COPY[action];
    if (!copy || inFlight.current) return;
    Alert.alert(copy.title, actionMessage(action, visit), [
      { text: "Not Now", style: "cancel" },
      {
        text: copy.button,
        style: copy.destructive ? "destructive" : "default",
        onPress: () => applyAction(visit, action),
      },
    ]);
  };

  const renderActions = (visit) => {
    // D1: exactly the server's per-viewer flags; none -> no buttons.
    const actions = ownerVisitActions(visit);
    if (!hasAnyVisitAction(actions)) return null;
    const busy = busyVisitId !== null;
    const button = (action, label, kind) => {
      const primary = kind === "primary";
      return (
        <TouchableOpacity
          key={action}
          style={[primary ? styles.primaryAction : styles.dangerAction, busy && styles.actionDisabled]}
          onPress={() => confirmAction(visit, action)}
          disabled={busy}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
        >
          {primary ? (
            <CheckCircle2 size={14} color="#FFFFFF" style={{ marginRight: 5 }} />
          ) : (
            <XCircle size={14} color="#DC2626" style={{ marginRight: 5 }} />
          )}
          <Text style={primary ? styles.primaryActionText : styles.dangerActionText}>{label}</Text>
        </TouchableOpacity>
      );
    };
    return (
      <View style={styles.actionsRow}>
        {actions.confirm && button("confirm", "Confirm", "primary")}
        {actions.complete && button("complete", "Complete", "primary")}
        {actions.reject && button("reject", "Reject", "danger")}
        {actions.decline && button("decline", "Decline", "danger")}
        {actions.cancel && button("cancel", "Cancel", "danger")}
        {busyVisitId === visit.id ? <ActivityIndicator size="small" color={COLORS.primary} /> : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadVisits(true)}
            tintColor={COLORS.primary}
          />
        }
      >
        <View style={styles.pageHeader}>
          {navigation?.canGoBack?.() ? (
            <TouchableOpacity
              style={styles.backBtn}
              onPress={() => navigation.goBack()}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityLabel="Back"
            >
              <ArrowLeft size={20} color={COLORS.textDark} />
            </TouchableOpacity>
          ) : null}
          <Text style={styles.pageTitle}>Site Visits</Text>
          <Text style={styles.pageSubtitle}>
            Confirm or reject visit requests and close completed visits.
          </Text>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {FILTERS.map((item) => {
            const active = filter === item.id;
            return (
              <TouchableOpacity
                key={item.id}
                style={[styles.filterPill, active && styles.filterPillActive]}
                onPress={() => setFilter(item.id)}
                activeOpacity={0.8}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>
                  {item.label} ({counts[item.id]})
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {loading && visits.length === 0 ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator color={COLORS.primary} />
            <Text style={styles.loadingText}>Loading visits…</Text>
          </View>
        ) : loadError && visits.length === 0 ? (
          <EmptyState
            tone="error"
            icon={Calendar}
            title="Couldn't load visits"
            description="Check your connection and try again."
            buttonTitle="Retry"
            onButtonPress={() => loadVisits()}
          />
        ) : null}

        {highlightMissing ? (
          <Text style={styles.inlineNotice}>
            That visit is no longer available. It may have been removed or closed.
          </Text>
        ) : null}

        {(loading && visits.length === 0) || (loadError && visits.length === 0) ? null : visibleVisits.length === 0 ? (
          <EmptyState
            icon={Calendar}
            title="No site visits here"
            description="Buyer requests and your proposed visit times will appear in this tab."
            buttonTitle=""
          />
        ) : (
          <View style={styles.list}>
            {visibleVisits.map((visit) => {
              // §C display state: labels/colors from visitStatus.js (owner
              // wording). Actions follow the server's flags, never this label.
              const visitDisplay = getVisitDisplay(visit, "owner");
              const highlighted = highlightId != null && visit.id === highlightId;
              const locationParts = [visit.propertyLocality, visit.propertyCity]
                .filter(Boolean)
                .join(", ");
              return (
              <View
                key={visit.id}
                style={[styles.card, visit.requesterRole && styles.cardTagged, highlighted && styles.cardHighlighted]}
              >
                {/* Corner tag: requested by a Buyer or an Agent (backend requester_role). */}
                <LeadSourceBadge sourceRole={visit.requesterRole} inset={14} />
                <View style={styles.cardHeader}>
                  <View style={styles.propertyRow}>
                    <View style={styles.iconCircle}>
                      <MapPin size={16} color={COLORS.primary} />
                    </View>
                    <View style={styles.propertyMeta}>
                      <Text style={styles.propertyTitle} numberOfLines={2}>
                        {visit.propertyTitle || "Property visit"}
                      </Text>
                      {locationParts ? (
                        <Text style={styles.propertyLocation} numberOfLines={1}>
                          {locationParts}
                        </Text>
                      ) : null}
                      <View style={styles.buyerRow}>
                        <User size={12} color="#64748B" style={{ marginRight: 4 }} />
                        {/* The buyer's chosen name from the server, or the
                            honest "Buyer #<id>" fallback — never a phone. */}
                        <Text style={styles.buyerText}>
                          {visit.buyerLabel || "Buyer"}
                        </Text>
                      </View>
                    </View>
                  </View>
                  <StatusBadge status={visitDisplay.key} label={visitDisplay.label} />
                </View>

                <View style={styles.scheduleRow}>
                  <View style={styles.scheduleChip}>
                    <Calendar size={13} color={COLORS.primary} style={{ marginRight: 5 }} />
                    <Text style={styles.scheduleText}>{visit.date || "Date unavailable"}</Text>
                  </View>
                  <View style={styles.scheduleChip}>
                    <Clock size={13} color={COLORS.primary} style={{ marginRight: 5 }} />
                    <Text style={styles.scheduleText}>{visit.time || "Time unavailable"}</Text>
                  </View>
                </View>

                {visit.note ? (
                  <View style={styles.noteBlock}>
                    <Text style={styles.noteLabel}>Notes for Visit</Text>
                    <Text style={styles.noteText}>{visit.note}</Text>
                  </View>
                ) : null}
                {renderActions(visit)}
              </View>
              );
            })}
          </View>
        )}

        {/* D6: more server pages (counts above cover the loaded rows). */}
        {!loadError && hasMoreOwnerVisits(visits.length, total) ? (
          <View style={styles.moreBox}>
            {moreError ? (
              <Text style={styles.inlineNotice}>Couldn't load more visits. Check your connection.</Text>
            ) : null}
            <TouchableOpacity
              style={[styles.moreButton, loadingMore && styles.actionDisabled]}
              onPress={loadMore}
              disabled={loadingMore}
              accessibilityRole="button"
            >
              {loadingMore ? (
                <ActivityIndicator size="small" color={COLORS.primary} />
              ) : (
                <Text style={styles.moreButtonText}>
                  {moreError ? "Retry" : `Load more (${visits.length} of ${total})`}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#FFFFFF" },
  content: { paddingBottom: 32 },
  pageHeader: { paddingHorizontal: 20, paddingTop: 18 },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  pageTitle: { fontSize: 24, fontWeight: "700", color: COLORS.textDark },
  pageSubtitle: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
  },
  filterRow: { paddingHorizontal: 20, paddingVertical: 16, gap: 8 },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  filterPillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  filterText: { fontSize: 12, fontWeight: "600", color: "#475569" },
  filterTextActive: { color: "#FFFFFF" },
  loadingBox: { alignItems: "center", paddingVertical: 48 },
  loadingText: { marginTop: 10, color: COLORS.textSecondary, fontSize: 13 },
  list: { paddingHorizontal: 20, gap: 12 },
  card: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 16,
    padding: 14,
    backgroundColor: "#FFFFFF",
  },
  // Room for the Buyer/Agent corner tag above the header.
  cardTagged: { paddingTop: 24 },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", gap: 10 },
  propertyRow: { flexDirection: "row", alignItems: "flex-start", flex: 1, gap: 10 },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.primaryLight,
    alignItems: "center",
    justifyContent: "center",
  },
  propertyMeta: { flex: 1 },
  propertyTitle: { fontSize: 14, fontWeight: "700", color: COLORS.textDark, lineHeight: 19 },
  propertyLocation: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "400",
    marginTop: 1,
  },
  buyerRow: { flexDirection: "row", alignItems: "center", marginTop: 4 },
  buyerText: { fontSize: 11, color: "#64748B", fontWeight: "500" },
  scheduleRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  scheduleChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFF6FF",
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  scheduleText: { fontSize: 11.5, fontWeight: "600", color: "#1D4ED8" },
  noteBlock: {
    marginTop: 10,
  },
  noteLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: "#64748B",
    letterSpacing: 0.4,
    marginBottom: 3,
  },
  noteText: {
    fontSize: 12,
    lineHeight: 17,
    color: "#475569",
    backgroundColor: "#F8FAFC",
    borderRadius: 8,
    padding: 9,
  },
  actionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  primaryAction: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.primary,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  primaryActionText: { color: "#FFFFFF", fontSize: 12, fontWeight: "600" },
  secondaryAction: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFF6FF",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  secondaryActionText: { color: COLORS.primary, fontSize: 12, fontWeight: "600" },
  dangerAction: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FEF2F2",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  dangerActionText: { color: "#DC2626", fontSize: 12, fontWeight: "600" },
  actionDisabled: { opacity: 0.5 },
  cardHighlighted: { borderColor: COLORS.primary, borderWidth: 2, backgroundColor: COLORS.primaryLight },
  inlineNotice: { paddingHorizontal: 20, paddingVertical: 8, fontSize: 12, color: COLORS.textSecondary },
  moreBox: { paddingHorizontal: 20, paddingTop: 16, alignItems: "center" },
  moreButton: {
    minWidth: 160,
    alignItems: "center",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  moreButtonText: { color: COLORS.primary, fontSize: 13, fontWeight: "600" },
});
