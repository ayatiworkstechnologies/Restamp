/**
 * React bindings for the notification store (src/shared/data/notificationsStore.js).
 *
 * - useNotificationSessionSync(): mounted ONCE (AppNavigator). Binds the
 *   store to the signed-in user id + the audience for the SERVER-CONFIRMED
 *   current role. The role comes from the buyer-mode guard
 *   (buyerMode.getServerRoleState / subscribeServerRole), which records every
 *   server answer — login (/auth/me), profile refresh, a confirmed
 *   POST /users/me/role, an automatic buyer switch — and is invalidated on
 *   logout, a new login and any failed or uncertain switch. It deliberately
 *   does NOT read AuthContext user.role: that profile copy only updates when
 *   a profile refresh succeeds, so after a failed refresh it can lag the
 *   server and would show the previous mode's notifications.
 *   While the role is unknown the session is "pending" (nothing shown or
 *   fetched) and the store retries a read-only GET /users/me/role.
 *   Logout (user null) clears it; AuthContext also clears it synchronously.
 * - useNotificationsState(): the live store snapshot.
 * - useNotificationBadge(): the unread count for headers; refreshes on screen
 *   focus, reusing a count younger than UNREAD_MAX_AGE_MS (no request storm).
 */
import { useCallback, useEffect, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { useAuth } from "../../features/auth/context/AuthContext.js";
import {
  getServerRoleState,
  resolveServerRole,
  subscribeServerRole,
} from "../../features/buyer/api/buyerMode.js";
import { notificationSessionFor } from "./notificationsCore.js";
import {
  getNotificationsState,
  refreshUnreadCount,
  retryNotificationRole,
  setNotificationRoleResolver,
  setNotificationSession,
  subscribeNotifications,
} from "./notificationsStore.js";

// The store's pending-session retry asks the server for the role (read-only).
setNotificationRoleResolver(resolveServerRole);

function useServerRoleState() {
  const [roleState, setRoleState] = useState(getServerRoleState);
  useEffect(() => {
    setRoleState(getServerRoleState());
    return subscribeServerRole(setRoleState);
  }, []);
  return roleState;
}

export function useNotificationSessionSync() {
  const { user, isAuthenticated, sessionVersion } = useAuth();
  const roleState = useServerRoleState();
  const userId = isAuthenticated && user ? user.id : null;
  const next = notificationSessionFor(userId, roleState);
  const pending = !!(next && next.pending);
  const audience = next && !next.pending ? next.audience : null;
  useEffect(() => {
    setNotificationSession(notificationSessionFor(userId, roleState));
    if (pending) retryNotificationRole();
    // roleState is summarised by `pending` + `audience`; its epoch alone
    // changing must not rebind the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, pending, audience, sessionVersion]);
}

export function useNotificationsState() {
  const [state, setState] = useState(getNotificationsState);
  useEffect(() => {
    // Pick up anything that changed between render and subscribe.
    setState(getNotificationsState());
    return subscribeNotifications(setState);
  }, []);
  return state;
}

export function useNotificationBadge() {
  const { unreadCount } = useNotificationsState();
  useFocusEffect(
    useCallback(() => {
      refreshUnreadCount().catch(() => {});
    }, [])
  );
  return unreadCount;
}
