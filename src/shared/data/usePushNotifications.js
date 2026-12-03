/**
 * React bindings for Expo push notifications (Phase 4, mobile).
 *
 * - usePushState(): live snapshot from pushStore.js (permission, devices, preferences).
 * - usePushNotificationSync(): mounted ONCE inside AppNavigator.
 *   1. Binds pushStore session to the signed-in userId (`syncPushSession`).
 *   2. Registers the physical device token (`POST /users/me/push/devices`) and
 *      restores push preferences (`GET /users/me/push`) once authenticated.
 *   3. Listens for foreground incoming notifications (`addNotificationReceivedListener`)
 *      to update unread badges live.
 *   4. Listens for token rotation (`addPushTokenListener`).
 *   5. Handles background & cold-start notification taps
 *      (`addNotificationResponseReceivedListener` + `getLastNotificationResponseAsync`),
 *      gating navigation on auth + server-confirmed role + ownership verification.
 */
import { useEffect, useRef, useState } from "react";
import { Alert, Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { useAuth } from "../../features/auth/context/AuthContext.js";
import { getServerRoleState, subscribeServerRole } from "../../features/buyer/api/buyerMode.js";
import { fetchOwnerLead, fetchOwnerListing } from "../../features/owner/api/owner.js";
import { fetchOwnerVisit } from "../api/visits.js";
import { navigationRef } from "../navigation/navRef.js";
import { audienceForRole } from "./notificationsCore.js";
import { refreshUnreadCount } from "./notificationsStore.js";
import { expoPushRuntime, installForegroundNotificationHandler } from "./expoPushRuntime.js";
import { notificationResponseKey } from "./pushCore.js";
import { navigateFromPushData } from "./pushNavigation.js";
import {
  getPushState,
  handlePushTokenRefresh,
  registerCurrentPushDevice,
  setPushRuntime,
  subscribePush,
  syncPushSession,
} from "./pushStore.js";

setPushRuntime(expoPushRuntime);

export function usePushState() {
  const [state, setState] = useState(getPushState);
  useEffect(() => {
    setState(getPushState());
    return subscribePush(setState);
  }, []);
  return state;
}

export function usePushNotificationSync() {
  const { user, isAuthenticated, isLoading, sessionVersion } = useAuth();
  const userId = isAuthenticated && user ? user.id : null;
  const [roleState, setRoleState] = useState(getServerRoleState);
  const [navReady, setNavReady] = useState(() => navigationRef.isReady());

  const [pendingResponse, setPendingResponse] = useState(null);
  const handledResponsesRef = useRef(new Set());

  useEffect(() => {
    installForegroundNotificationHandler();
    expoPushRuntime.setupAndroidChannel().catch(() => {});
  }, []);

  useEffect(() => {
    setRoleState(getServerRoleState());
    return subscribeServerRole(setRoleState);
  }, []);

  useEffect(() => {
    if (navigationRef.isReady()) {
      setNavReady(true);
      return undefined;
    }
    const timer = setInterval(() => {
      if (navigationRef.isReady()) {
        setNavReady(true);
        clearInterval(timer);
      }
    }, 100);
    return () => clearInterval(timer);
  }, []);

  // Bind session & register physical device after authentication.
  useEffect(() => {
    syncPushSession(userId);
    if (userId != null) {
      registerCurrentPushDevice().catch(() => {});
    }
  }, [userId, sessionVersion]);

  // Foreground notification delivery + token rotation + tap listeners (native only).
  useEffect(() => {
    if (Platform.OS === "web") return undefined;

    const receivedSub = Notifications.addNotificationReceivedListener(() => {
      refreshUnreadCount({ force: true }).catch(() => {});
    });

    const tokenSub = Notifications.addPushTokenListener(() => {
      handlePushTokenRefresh().catch(() => {});
    });

    const captureResponse = (response) => {
      if (!response) return;
      const key = notificationResponseKey(response);
      if (key && handledResponsesRef.current.has(key)) return;
      setPendingResponse(response);
    };

    const responseSub = Notifications.addNotificationResponseReceivedListener(captureResponse);

    Notifications.getLastNotificationResponseAsync()
      .then((last) => {
        if (last) captureResponse(last);
      })
      .catch(() => {});

    return () => {
      receivedSub?.remove?.();
      tokenSub?.remove?.();
      responseSub?.remove?.();
    };
  }, []);

  // Drop a cold-start or queued response if session restoration settled logged out
  // so it can never trigger after a different user signs in later.
  useEffect(() => {
    if (!isLoading && !isAuthenticated && pendingResponse) {
      setPendingResponse(null);
    }
  }, [isLoading, isAuthenticated, pendingResponse]);

  // Process tapped notification only once auth, server role, and NavigationContainer are ready.
  useEffect(() => {
    if (!pendingResponse) return;
    if (isLoading || !isAuthenticated || userId == null) return;
    if (!roleState || !roleState.known) return;
    if (!navReady || !navigationRef.isReady()) return;

    const key = notificationResponseKey(pendingResponse);
    if (key && handledResponsesRef.current.has(key)) {
      setPendingResponse(null);
      return;
    }
    if (key) handledResponsesRef.current.add(key);
    setPendingResponse(null);

    const data = pendingResponse?.notification?.request?.content?.data;
    const currentAudience = audienceForRole(roleState.role);

    refreshUnreadCount({ force: true }).catch(() => {});
    navigateFromPushData(data, currentAudience, {
      navigate: (route, params) => navigationRef.navigate(route, params),
      alert: (title, msg) => Alert.alert(title, msg),
      fetchOwnerLead,
      fetchOwnerVisit,
      fetchOwnerListing,
    }).catch(() => {});
  }, [pendingResponse, isLoading, isAuthenticated, userId, roleState, navReady]);
}
