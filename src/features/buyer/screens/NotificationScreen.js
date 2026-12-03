import React, { useState, useMemo, useCallback, useRef, useEffect } from "react";
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useIsFocused } from "@react-navigation/native";
import {
  ArrowLeft,
  Bell,
  Check,
  Tag,
  Calendar,
  ShieldCheck,
  Star,
  Sparkles,
  Home,
  Trash2,
  ChevronRight,
} from "../../../shared/components/HugeIcon.js";
import SafeImage from "../../../shared/components/SafeImage.js";
import {
  refreshNotifications,
  loadMoreNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotificationItem,
  setNotificationCategory,
} from "../../../shared/data/notificationsStore.js";
import { useNotificationsState } from "../../../shared/data/useNotifications.js";
import { usePushState } from "../../../shared/data/usePushNotifications.js";
import { PUSH_PREFERENCE_ITEMS } from "../../../shared/data/pushCore.js";
import {
  refreshPushStatus,
  registerCurrentPushDevice,
  updatePushPreferences,
} from "../../../shared/data/pushStore.js";
import {
  NOTIFICATION_FILTERS,
  categoryForFilter,
  filterForCategory,
  filterNotifications,
  formatNotificationTime,
  notificationDateGroup,
  resolveNotificationTarget,
  targetPromptFor,
} from "../../../shared/data/notificationsCore.js";
import { fetchOwnerLead, fetchOwnerListing } from "../../owner/api/owner.js";
import { fetchOwnerVisit } from "../../../shared/api/visits.js";
import COLORS from "../../../shared/constants/colors.js";

// Filter pills = the backend's categories (PROPERTIES, VISITS, SYSTEM shown
// as "Account"); enquiry and lead events are PROPERTIES server-side. The
// filter is applied by the SERVER (?category=), so a filter never claims "no
// notifications" while matching rows sit on pages not loaded yet.
const CATEGORIES = NOTIFICATION_FILTERS;

// Icon colours per tone (tokens from COLORS; neutral keeps this screen's slate).
const TONES = {
  primary: { color: COLORS.primary, bg: COLORS.primaryLight },
  success: { color: COLORS.success, bg: COLORS.successBg },
  danger: { color: COLORS.danger, bg: COLORS.errorBg },
  neutral: { color: "#64748B", bg: "#F1F5F9" },
};

const LOAD_MORE_THRESHOLD_PX = 240;

function loadErrorText(error) {
  if (!error) return "";
  if (error.kind === "offline" || error.kind === "timeout") {
    return "We couldn't reach the server. Check your connection and try again.";
  }
  if (error.kind === "login") return "Your session has expired. Please log in again.";
  return "Something went wrong while loading your notifications.";
}

export default function NotificationScreen({ navigation }) {
  // Live, session-scoped store: the signed-in account's own notifications for
  // the audience of its server-confirmed role (+ account notices). Empty until
  // the backend answers; never sample rows.
  const state = useNotificationsState();
  const pushState = usePushState();
  const notifications = state.items;
  const unreadCount = state.unreadCount;
  // The active filter lives in the store (server query); a new session resets it.
  const selectedCategory = filterForCategory(state.category);
  const setSelectedCategory = (label) => {
    setActionMessage(null);
    setNotificationCategory(categoryForFilter(label)).catch(() => {});
  };
  const [actionMessage, setActionMessage] = useState(null);
  const [openingId, setOpeningId] = useState(null);
  const [deletingIds, setDeletingIds] = useState({});
  // Bumped on focus so relative times ("5 min ago") are recomputed.
  const [clock, setClock] = useState(() => Date.now());
  const openingRef = useRef(false);

  // Every visit to the screen re-reads the server (the first one shows the
  // loading state; later ones refresh quietly over the cached rows). A new
  // session key while the screen is open (role confirmed after a pending
  // check, another account, another mode) loads that session's own rows.
  const isFocused = useIsFocused();
  useEffect(() => {
    if (!isFocused || !state.sessionKey) return;
    setClock(Date.now());
    refreshNotifications({ mode: "initial" }).catch(() => {});
    refreshPushStatus({ silent: true }).catch(() => {});
  }, [isFocused, state.sessionKey]);

  const handleTogglePushCategory = async (key, nextVal) => {
    setActionMessage(null);
    const res = await updatePushPreferences({ [key]: nextVal });
    if (!res.ok) {
      setActionMessage(res.error || "Couldn't save your push notification preferences.");
    }
  };

  const handleEnablePush = async () => {
    setActionMessage(null);
    const res = await registerCurrentPushDevice({ promptIfNeeded: true });
    if (res && !res.ok && res.error) {
      setActionMessage(res.error);
    } else if (res && res.reason === "permission_denied") {
      Alert.alert(
        "Notifications disabled",
        "Enable notification permissions for RESTAMP in your device settings to receive push alerts."
      );
    }
  };

  const onPullRefresh = useCallback(() => {
    setActionMessage(null);
    setClock(Date.now());
    refreshNotifications({ mode: "refresh" }).catch(() => {});
  }, []);

  const filteredNotifications = useMemo(
    () => filterNotifications(notifications, selectedCategory),
    [notifications, selectedCategory]
  );

  const withTimes = useMemo(
    () =>
      filteredNotifications.map((n) => ({
        ...n,
        time: formatNotificationTime(n.createdMs, clock),
        dateGroup: notificationDateGroup(n.createdMs, clock),
      })),
    [filteredNotifications, clock]
  );

  const todayList = useMemo(() => withTimes.filter((n) => n.dateGroup === "Today"), [withTimes]);
  const earlierList = useMemo(() => withTimes.filter((n) => n.dateGroup === "Earlier"), [withTimes]);

  const openOwnerLead = async (id) => {
    try {
      // The lead is loaded first so a deleted/foreign lead says so here
      // instead of opening an empty detail screen.
      const lead = await fetchOwnerLead(id);
      if (!lead || Number(lead.id) !== id) throw Object.assign(new Error("missing"), { kind: "missing" });
      navigation.navigate("OwnerLeadDetail", { lead });
    } catch (e) {
      if (e && (e.kind === "missing" || e.kind === "denied")) {
        Alert.alert("Enquiry unavailable", "This enquiry is no longer available.");
      } else {
        Alert.alert("Couldn't open enquiry", "Please check your connection and try again.");
      }
    }
  };

  // `navigator` comes from resolveNotificationTarget: "DealerNavigator" in
  // Dealer mode (its "Properties" tab is the same OwnerPropertiesScreen),
  // "OwnerNavigator" otherwise. Both stacks name the listings screen "Properties".
  const openOwnerListing = async (id, initialTab, navigator = "OwnerNavigator") => {
    try {
      await fetchOwnerListing(id);
      navigation.navigate(navigator, { screen: "Properties", params: { initialTab } });
    } catch (e) {
      if (e && (e.kind === "missing" || e.kind === "denied")) {
        Alert.alert("Listing unavailable", "This listing is no longer available.");
      } else {
        Alert.alert("Couldn't open listing", "Please check your connection and try again.");
      }
    }
  };

  // No owner single-visit screen exists, so the visits list opens — but only
  // after the server confirms this visit is still the owner's own. The visit
  // id is passed so the list highlights it (M6 D5).
  const openOwnerVisit = async (id) => {
    try {
      const visit = await fetchOwnerVisit(id);
      if (!visit || Number(visit.id) !== id) throw Object.assign(new Error("missing"), { kind: "missing" });
      navigation.navigate("OwnerVisits", { visitId: id });
    } catch (e) {
      if (e && (e.kind === "missing" || e.kind === "denied")) {
        Alert.alert("Visit unavailable", "This visit is no longer available.");
      } else {
        Alert.alert("Couldn't open visit", "Please check your connection and try again.");
      }
    }
  };

  const handleNotificationPress = async (item) => {
    if (openingRef.current) return;
    setActionMessage(null);
    // Marking read never blocks opening; a failure is reported, not hidden.
    markNotificationAsRead(item.id).then((res) => {
      if (res && !res.ok && res.kind !== "missing" && res.kind !== "stale") {
        setActionMessage("Couldn't mark the notification as read. Please try again.");
      }
    });

    const plan = resolveNotificationTarget(item, state.audience);
    if (plan.action === "navigate") {
      navigation.navigate(plan.route, plan.params);
      return;
    }
    if (plan.action === "wrongMode") {
      Alert.alert("Open in " + plan.mode + " mode", `Switch to ${plan.mode} mode to open this notification.`);
      return;
    }
    if (plan.action === "ownerLead" || plan.action === "ownerListing" || plan.action === "ownerVisit") {
      openingRef.current = true;
      setOpeningId(item.id);
      try {
        if (plan.action === "ownerLead") await openOwnerLead(plan.id);
        else if (plan.action === "ownerVisit") await openOwnerVisit(plan.id);
        else await openOwnerListing(plan.id, plan.initialTab, plan.navigator);
      } finally {
        openingRef.current = false;
        setOpeningId(null);
      }
    }
    // "none": informational notification — nothing to open.
  };

  const handleMarkAllRead = async () => {
    setActionMessage(null);
    const res = await markAllNotificationsAsRead();
    if (!res.ok && res.kind !== "stale") {
      setActionMessage("Couldn't mark all notifications as read. Please try again.");
    }
  };

  const handleDelete = async (id, e) => {
    e?.stopPropagation?.();
    if (deletingIds[id]) return;
    setActionMessage(null);
    setDeletingIds((prev) => ({ ...prev, [id]: true }));
    const res = await deleteNotificationItem(id);
    setDeletingIds((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (!res.ok && res.kind !== "stale") {
      setActionMessage("Couldn't delete the notification. Please try again.");
    }
  };

  const handleScroll = ({ nativeEvent }) => {
    if (!state.hasMore || state.loadingMore) return;
    const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - LOAD_MORE_THRESHOLD_PX) {
      loadMoreNotifications().catch(() => {});
    }
  };

  const renderIcon = (item) => {
    const size = 19;
    const color = (TONES[item.tone] || TONES.neutral).color;
    switch (item.icon) {
      case "tag":
        return <Tag size={size} color={color} strokeWidth={2} />;
      case "calendar":
        return <Calendar size={size} color={color} strokeWidth={2} />;
      case "home":
        return <Home size={size} color={color} strokeWidth={2} />;
      case "shield":
        return <ShieldCheck size={size} color={color} strokeWidth={2} />;
      case "star":
        return <Star size={size} color={color} strokeWidth={2} />;
      case "sparkles":
        return <Sparkles size={size} color={color} strokeWidth={2} />;
      default:
        return <Bell size={size} color={color} strokeWidth={2} />;
    }
  };

  const renderNotificationRow = (item) => {
    const prompt = targetPromptFor(item);
    const deleting = !!deletingIds[item.id];
    return (
      <TouchableOpacity
        key={item.id}
        style={[styles.rowItem, !item.isRead && styles.rowItemUnread, deleting && styles.rowItemBusy]}
        activeOpacity={0.75}
        disabled={deleting}
        onPress={() => handleNotificationPress(item)}
      >
        {/* Left Icon Badge */}
        <View style={[styles.iconContainer, { backgroundColor: (TONES[item.tone] || TONES.neutral).bg }]}>
          {renderIcon(item)}
        </View>

        {/* Center Details */}
        <View style={styles.contentWrap}>
          <Text
            style={[styles.titleText, !item.isRead && styles.titleTextUnread]}
            numberOfLines={2}
          >
            {item.title}
          </Text>
          <Text style={styles.messageText} numberOfLines={3}>
            {item.message}
          </Text>

          {prompt && (
            <View style={styles.actionPromptRow}>
              <Text style={styles.actionPromptText}>{prompt}</Text>
              {openingId === item.id ? (
                <ActivityIndicator size="small" color={COLORS.primary} />
              ) : (
                <ChevronRight size={13} color={COLORS.primary} strokeWidth={2.4} />
              )}
            </View>
          )}
          <View style={styles.metaRow}>
            <Text style={styles.timeTextInline}>{item.time}</Text>
            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={(e) => handleDelete(item.id, e)}
              disabled={deleting}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Delete notification"
            >
              {deleting ? (
                <ActivityIndicator size="small" color="#94A3B8" />
              ) : (
                <Trash2 size={15} color="#94A3B8" strokeWidth={2} />
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Right Thumbnail: the listing's real cover photo, when it has one */}
        {item.image ? (
          <SafeImage
            source={{ uri: item.image }}
            style={styles.thumbnail}
            resizeMode="cover"
          />
        ) : null}

        {!item.isRead && <View style={styles.unreadDot} />}
      </TouchableOpacity>
    );
  };

  // Role not confirmed by the server yet (after a failed/uncertain switch):
  // nothing is shown or fetched until it is — never the previous mode's rows.
  const showRolePending = state.rolePending && !state.roleError;
  const showRoleError = state.rolePending && !!state.roleError;
  const showInitialLoading = !state.rolePending && state.loading && notifications.length === 0;
  const showLoadError =
    !state.rolePending && !!state.error && notifications.length === 0 && !state.loading && !state.refreshing;

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* TOP HEADER */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => navigation.goBack()}
            activeOpacity={0.7}
          >
            <ArrowLeft size={20} color="#0F172A" />
          </TouchableOpacity>
          <View style={styles.headerTitleWrap}>
            <Text style={styles.headerTitle}>Notifications</Text>
            {unreadCount > 0 ? (
              <Text style={styles.unreadBadgeText}>{unreadCount} new</Text>
            ) : state.loaded && notifications.length > 0 ? (
              <Text style={styles.unreadBadgeText}>All caught up</Text>
            ) : null}
          </View>
        </View>

        {unreadCount > 0 && (
          <TouchableOpacity
            style={styles.markAllBtn}
            onPress={handleMarkAllRead}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Check size={14} color={COLORS.primary} strokeWidth={2.4} style={{ marginRight: 4 }} />
            <Text style={styles.markAllText}>Mark all read</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* FILTER PILLS */}
      <View style={styles.filterRow}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterScrollContent}
        >
          {CATEGORIES.map((cat) => {
            const isSelected = selectedCategory === cat;
            return (
              <TouchableOpacity
                key={cat}
                style={[
                  styles.filterPill,
                  isSelected && styles.filterPillActive,
                ]}
                onPress={() => setSelectedCategory(cat)}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    isSelected && styles.filterPillTextActive,
                  ]}
                >
                  {cat}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* FLAT NOTIFICATIONS LIST */}
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={200}
        refreshControl={
          <RefreshControl
            refreshing={state.refreshing}
            onRefresh={onPullRefresh}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
          />
        }
      >
        {actionMessage ? (
          <View style={styles.inlineNotice}>
            <Text style={styles.inlineNoticeText}>{actionMessage}</Text>
          </View>
        ) : null}
        {state.error && notifications.length > 0 && !state.refreshing ? (
          <View style={styles.inlineNotice}>
            <Text style={styles.inlineNoticeText}>
              Couldn't refresh. Showing the notifications loaded earlier — pull down to try again.
            </Text>
          </View>
        ) : null}

        {showRolePending || showInitialLoading ? (
          <View style={styles.emptyContainer}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={[styles.emptySubtitle, styles.loadingText]}>
              {showRolePending ? "Confirming your account mode…" : "Loading notifications…"}
            </Text>
          </View>
        ) : showRoleError ? (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconCircle}>
              <Bell size={34} color={COLORS.primary} strokeWidth={1.8} />
            </View>
            <Text style={styles.emptyTitle}>Couldn't confirm your account mode</Text>
            <Text style={styles.emptySubtitle}>{loadErrorText(state.roleError)}</Text>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => refreshNotifications({ mode: "refresh" }).catch(() => {})}
              activeOpacity={0.8}
            >
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : showLoadError ? (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconCircle}>
              <Bell size={34} color={COLORS.primary} strokeWidth={1.8} />
            </View>
            <Text style={styles.emptyTitle}>Couldn't load notifications</Text>
            <Text style={styles.emptySubtitle}>{loadErrorText(state.error)}</Text>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => refreshNotifications({ mode: "initial" }).catch(() => {})}
              activeOpacity={0.8}
            >
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : filteredNotifications.length === 0 ? (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconCircle}>
              <Bell size={34} color={COLORS.primary} strokeWidth={1.8} />
            </View>
            <Text style={styles.emptyTitle}>No notifications yet</Text>
            <Text style={styles.emptySubtitle}>
              {selectedCategory !== "All"
                ? `You have no ${selectedCategory.toLowerCase()} notifications right now.`
                : "When there are updates about your enquiries, site visits or listings, they will appear here."}
            </Text>
          </View>
        ) : (
          <>
            {todayList.length > 0 && (
              <View style={styles.sectionWrap}>
                <Text style={styles.sectionHeader}>TODAY</Text>
                {todayList.map((item) => renderNotificationRow(item))}
              </View>
            )}

            {earlierList.length > 0 && (
              <View style={styles.sectionWrap}>
                <Text style={styles.sectionHeader}>EARLIER</Text>
                {earlierList.map((item) => renderNotificationRow(item))}
              </View>
            )}

            {state.loadingMore ? (
              <View style={styles.loadMoreRow}>
                <ActivityIndicator size="small" color={COLORS.primary} />
              </View>
            ) : null}

            {/* Push alerts & category preferences (Phase 4, /users/me/push) */}
            <View style={styles.pushFooterCard}>
              <View style={styles.prefFooterHeader}>
                <View style={styles.prefLeft}>
                  <View style={styles.prefIconWrap}>
                    <Bell size={18} color={COLORS.primary} />
                  </View>
                  <View style={styles.prefTextWrap}>
                    <Text style={styles.prefTitle}>Push notifications</Text>
                    <Text style={styles.prefSubtitle}>
                      {!pushState.featureEnabled
                        ? "Push alerts are disabled in this build."
                        : pushState.permissionStatus === "granted" && pushState.registered
                        ? "Active on this device."
                        : pushState.permissionStatus === "denied"
                        ? "Turn on notifications in device settings to receive alerts."
                        : pushState.permissionStatus === "unavailable"
                        ? "Device alerts require a physical iOS or Android device."
                        : "Turn on push alerts for instant updates."}
                    </Text>
                  </View>
                </View>
                {pushState.featureEnabled &&
                pushState.isPhysicalDevice !== false &&
                pushState.permissionStatus !== "granted" &&
                pushState.permissionStatus !== "unavailable" ? (
                  <TouchableOpacity
                    style={styles.enablePushBtn}
                    onPress={handleEnablePush}
                    disabled={pushState.registering}
                    activeOpacity={0.8}
                  >
                    {pushState.registering ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.enablePushText}>Enable</Text>
                    )}
                  </TouchableOpacity>
                ) : null}
              </View>
              {PUSH_PREFERENCE_ITEMS.map((item) => (
                <View key={item.key} style={styles.pushPrefRow}>
                  <View style={styles.prefTextWrap}>
                    <Text style={styles.pushPrefLabel}>{item.label}</Text>
                    <Text style={styles.prefSubtitle}>{item.hint}</Text>
                  </View>
                  <Switch
                    value={!!pushState.preferences[item.key]}
                    onValueChange={(v) => handleTogglePushCategory(item.key, v)}
                    disabled={pushState.savingPrefs}
                    trackColor={{ false: "#CBD5E1", true: COLORS.primaryBorder }}
                    thumbColor={pushState.preferences[item.key] ? COLORS.primary : "#F1F5F9"}
                    accessibilityLabel={item.label}
                  />
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>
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
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: "#FFFFFF",
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#F3F4F6",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  headerTitleWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.4,
  },
  unreadBadgeText: {
    fontSize: 12.5,
    fontWeight: "500",
    color: "#64748B",
    marginTop: 1,
  },
  markAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 6,
  },
  markAllText: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.primary,
  },
  filterRow: {
    backgroundColor: "#FFFFFF",
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  filterScrollContent: {
    paddingHorizontal: 16,
    gap: 8,
  },
  filterPill: {
    paddingHorizontal: 16,
    height: 36,
    justifyContent: "center",
    borderRadius: 100,
    backgroundColor: "#F3F4F6",
  },
  filterPillActive: {
    backgroundColor: "#2563EB",
  },
  filterPillText: {
    fontSize: 13.5,
    fontWeight: "500",
    color: "#4B5563",
  },
  filterPillTextActive: {
    color: "#FFFFFF",
    fontWeight: "600",
  },
  container: {
    flex: 1,
    backgroundColor: "#F6F7F9",
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 40,
  },
  sectionWrap: {
    marginTop: 18,
    gap: 10,
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: "700",
    color: "#94A3B8",
    letterSpacing: 0.8,
    marginLeft: 4,
  },
  rowItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: "#EEF0F3",
  },
  rowItemUnread: {
    borderColor: "#DBEAFE",
    backgroundColor: "#FFFFFF",
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  iconContainer: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  contentWrap: {
    flex: 1,
    marginRight: 8,
  },
  unreadDot: {
    position: "absolute",
    top: 14,
    right: 14,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.primary,
  },
  titleText: {
    fontSize: 15,
    fontWeight: "600",
    color: "#0F172A",
    lineHeight: 20,
    paddingRight: 12,
  },
  titleTextUnread: {
    fontWeight: "700",
  },
  messageText: {
    fontSize: 13.5,
    color: "#64748B",
    lineHeight: 19,
    marginTop: 4,
  },
  timeText: {
    fontSize: 12,
    color: "#94A3B8",
    fontWeight: "500",
    marginTop: 8,
  },
  actionPromptRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
  },
  actionPromptText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: COLORS.primary,
    marginRight: 2,
  },
  thumbnail: {
    width: 64,
    height: 64,
    borderRadius: 12,
    backgroundColor: "#F1F5F9",
    marginTop: 22,
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 70,
    paddingHorizontal: 30,
  },
  emptyIconCircle: {
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#0F172A",
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 14,
    color: "#64748B",
    textAlign: "center",
    lineHeight: 20,
  },
  prefFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 16,
    paddingHorizontal: 14,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#EEF0F3",
    marginTop: 22,
  },
  pushFooterCard: {
    paddingVertical: 14,
    paddingHorizontal: 14,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#EEF0F3",
    marginTop: 22,
  },
  prefFooterHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pushPrefRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 12,
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  pushPrefLabel: {
    fontSize: 13.5,
    fontWeight: "600",
    color: "#0F172A",
  },
  enablePushBtn: {
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 999,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  enablePushText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  prefLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 12,
  },
  prefIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  prefTextWrap: {
    flex: 1,
  },
  prefTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#0F172A",
  },
  prefSubtitle: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 2,
  },
  rowItemBusy: {
    opacity: 0.55,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 8,
  },
  timeTextInline: {
    fontSize: 12,
    color: "#94A3B8",
    fontWeight: "500",
  },
  deleteBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  inlineNotice: {
    marginTop: 14,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: COLORS.errorBg,
  },
  inlineNoticeText: {
    fontSize: 12.5,
    color: COLORS.danger,
    lineHeight: 18,
  },
  loadingText: {
    marginTop: 14,
  },
  retryBtn: {
    marginTop: 18,
    paddingHorizontal: 20,
    height: 40,
    borderRadius: 100,
    justifyContent: "center",
    backgroundColor: COLORS.primary,
  },
  retryText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  loadMoreRow: {
    paddingVertical: 16,
    alignItems: "center",
  },
});
