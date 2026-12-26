import { useSafeAreaInsets } from "react-native-safe-area-context";
import React, { useCallback, useEffect, useMemo, useRef } from "react";
import { Platform, DeviceEventEmitter, View } from "react-native";
import { NavigationContainer, DefaultTheme } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import {
  HugeHome,
  HugeSearch,
  HugeClock,
  HugeUser,
  HugeMenu,
} from "../components/HugeIcon.js";

import HomeScreen from "../../features/buyer/screens/HomeScreen.js";
import SearchScreen from "../../features/buyer/screens/SearchScreen.js";
import SavedScreen from "../../features/buyer/screens/SavedScreen.js";
import ExploreScreen from "../../features/buyer/screens/ExploreScreen.js";
import ProfileScreen from "../../features/buyer/screens/ProfileScreen.js";
import EmailSettingsScreen from "../../features/buyer/screens/EmailSettingsScreen.js";
import MenuScreen from "../../features/buyer/screens/MenuScreen.js";
import EnquiriesScreen from "../../features/buyer/screens/EnquiriesScreen.js";
import NotificationScreen from "../../features/buyer/screens/NotificationScreen.js";
import ActiveMembershipsScreen from "../../features/buyer/screens/ActiveMembershipsScreen.js";

import OwnerNavigator from "../../features/owner/navigation/OwnerNavigator.js";
import DealerNavigator from "../../features/dealer/navigation/DealerNavigator.js";
import DealerPurchasedLocationsScreen from "../../features/dealer/screens/DealerPurchasedLocationsScreen.js";
import DealerUnavailableScreen from "../../features/dealer/screens/DealerUnavailableScreen.js";
import PaymentHistoryScreen from "../../features/owner/screens/PaymentHistoryScreen.js";
import OwnerPlanConfirmScreen from "../../features/owner/screens/OwnerPlanConfirmScreen.js";
import OwnerPaymentSuccessScreen from "../../features/owner/screens/OwnerPaymentSuccessScreen.js";
import OwnerPaymentFailedScreen from "../../features/owner/screens/OwnerPaymentFailedScreen.js";
import CCAvenueCheckoutScreen from "../../features/owner/screens/CCAvenueCheckoutScreen.js";
import CCAvenueResultScreen from "../../features/owner/screens/CCAvenueResultScreen.js";
import OwnerPublishSuccessScreen from "../../features/owner/screens/OwnerPublishSuccessScreen.js";
import OwnerLeadDetailScreen from "../../features/owner/screens/OwnerLeadDetailScreen.js";
import OwnerPropertyLeadsScreen from "../../features/owner/screens/OwnerPropertyLeadsScreen.js";
import OwnerVisitsScreen from "../../features/owner/screens/OwnerVisitsScreen.js";

// Retired Agent routes forward cleanly to the canonical Dealer PIN-group picker.
import AgentLocationSelectScreen from "../../features/dealer/screens/DealerAreaPlansRedirectScreen.js";
import AgentPaymentSuccessScreen from "../../features/dealerArea/screens/DealerAreaPaymentSuccessScreen.js";
import AgentLeadDetailScreen from "../../features/dealerArea/screens/DealerAreaLeadDetailScreen.js";
import AgentEarningsScreen from "../../features/dealerArea/screens/DealerAreaEarningsScreen.js";
import LoginScreen from "../../features/auth/screens/LoginScreen.js";
import SwitchAccountScreen from "../../features/auth/screens/SwitchAccountScreen.js";
import { AGENT_MODULE_ENABLED, DEALER_ENABLED } from "../constants/features.js";
import { navigationRef } from "./navRef.js";
import { useNotificationSessionSync } from "../data/useNotifications.js";
import { usePushNotificationSync } from "../data/usePushNotifications.js";
import RequireAuth from "./RequireAuth.js";
import { useAuth } from "../../features/auth/context/AuthContext.js";
import { buildRoleResetState, normalizeRoleCode } from "../../features/auth/loginRouting.js";
import { ensureRole } from "../api/users.js";
import { getAuthTokenSync } from "../api/client.js";
import {
  AUTH_ENTRY_ROUTE,
  clearAuthEntryFromBrowserHistory,
  planSessionNavigation,
  resolveRestoredHomePlan,
} from "../../features/auth/session.js";

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const tabConfig = {
  Home: {
    label: "Home",
    Icon: HugeHome,
  },
  Search: {
    label: "Search",
    Icon: HugeSearch,
  },
  Activity: {
    label: "Activity",
    Icon: HugeClock,
  },
  Saved: {
    label: "Activity",
    Icon: HugeClock,
  },
  Profile: {
    label: "Profile",
    Icon: HugeUser,
  },
  Menu: {
    label: "Menu",
    Icon: HugeMenu,
  },
};

function MainTabs({ navigation }) {
  // Lift the tab bar above the phone's gesture/nav bar (edge-to-edge Android).
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, Platform.OS === "ios" ? 16 : 0);
  const auth = useAuth();
  const authRef = useRef(auth);
  authRef.current = auth;

  const syncBuyerRole = useCallback(() => {
    if (typeof navigation?.isFocused === "function" && !navigation.isFocused()) return;
    const currentAuth = authRef.current;
    if (!currentAuth?.isAuthenticated || !getAuthTokenSync()) return;
    const avail = currentAuth?.user?.available_roles;
    if (Array.isArray(avail) && !avail.includes("BUYER")) return;
    if (normalizeRoleCode(currentAuth?.user?.role) === "BUYER") return;
    ensureRole(currentAuth, "BUYER").catch(() => {});
  }, [navigation]);

  useEffect(() => {
    syncBuyerRole();
    const unsubscribe = navigation?.addListener?.("focus", syncBuyerRole);
    return typeof unsubscribe === "function" ? unsubscribe : undefined;
  }, [navigation, syncBuyerRole]);

  return (
    <Tab.Navigator
      detachInactiveScreens={true}
      freezeOnBlur={true}
      screenListeners={{
        focus: syncBuyerRole,
      }}
      screenOptions={({ route }) => {
        const config = tabConfig[route.name] || tabConfig.Home;
        const IconComponent = config.Icon;

        return {
          headerShown: false,
          tabBarShowLabel: true,
          tabBarLabelPosition: "below-icon",
          tabBarHideOnKeyboard: true,
          tabBarActiveTintColor: "#2563EB",
          tabBarInactiveTintColor: "#64748B",

          tabBarLabel: config.label,

          tabBarLabelStyle: {
            fontSize: 10.5,
            fontWeight: "500",
            marginTop: 3,
            marginBottom: Platform.OS === "ios" ? 0 : 2,
            letterSpacing: -0.2,
            textAlign: "center",
          },

          tabBarItemStyle: {
            justifyContent: "center",
            alignItems: "center",
            paddingVertical: 2,
            paddingHorizontal: 2,
          },

          tabBarStyle: {
            backgroundColor: "#FFFFFF",
            borderTopWidth: 1,
            borderTopColor: "#EEF2F6",
            height: 60 + bottomInset,
            paddingTop: 8,
            paddingBottom: 8 + bottomInset,
            paddingHorizontal: 12,
            shadowColor: "#000000",
            shadowOffset: { width: 0, height: -2 },
            shadowOpacity: 0.04,
            shadowRadius: 6,
            elevation: 8,
          },

          tabBarIcon: ({ color, focused }) => {
            return (
              <IconComponent
                size={22}
                color={color}
                strokeWidth={focused ? 2.4 : 1.8}
              />
            );
          },
        };
      }}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen
        name="Search"
        component={SearchScreen}
        listeners={({ navigation }) => ({
          // The Search tab opens the Search Property sheet over Home rather
          // than the listings screen; results still open Search on apply.
          tabPress: (e) => {
            e.preventDefault();
            navigation.navigate("Home");
            DeviceEventEmitter.emit("OPEN_SEARCH_FILTER_MODAL", { fromNavbar: true, target: "home" });
          },
        })}
      />
      <Tab.Screen name="Activity" component={SavedScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
      <Tab.Screen name="Menu" component={MenuScreen} />
    </Tab.Navigator>
  );
}

const navTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: "#FFFFFF",
  },
};

// Account-scoped screens are wrapped once, at module scope, so the wrapper
// identity is stable across renders (a wrapper created during render would
// remount the screen on every parent update).
const guarded = (Component) => {
  const Guarded = (props) => (
    <RequireAuth>
      <Component {...props} />
    </RequireAuth>
  );
  Guarded.displayName = `RequireAuth(${Component.displayName || Component.name || "Screen"})`;
  return Guarded;
};

const GuardedProfile = guarded(ProfileScreen);
const GuardedSwitchAccount = guarded(SwitchAccountScreen);
const GuardedPaymentHistory = guarded(PaymentHistoryScreen);
const GuardedEmailSettings = guarded(EmailSettingsScreen);
const GuardedEnquiries = guarded(EnquiriesScreen);
const GuardedActiveMemberships = guarded(ActiveMembershipsScreen);
// Every plan link opens the one Plans menu (RolePlans) on the matching tab;
// the old standalone plan screens only redirect there.
const plansRedirect = (tab) =>
  function PlansRedirect({ navigation, route }) {
    React.useEffect(() => {
      navigation.replace("RolePlans", { ...(route?.params || {}), lockedTab: tab });
    }, [navigation, route]);
    return null;
  };
const GuardedBuyerPlans = plansRedirect("buyer");
const GuardedNotifications = guarded(NotificationScreen);
const GuardedOwnerNavigator = guarded(OwnerNavigator);
const GuardedDealerNavigator = guarded(DealerNavigator);
const GuardedDealerPurchasedLocations = guarded(DealerPurchasedLocationsScreen);
const GuardedOwnerPlans = plansRedirect("owner");
const GuardedOwnerPlanConfirm = guarded(OwnerPlanConfirmScreen);
const GuardedOwnerPaymentSuccess = guarded(OwnerPaymentSuccessScreen);
const GuardedOwnerPaymentFailed = guarded(OwnerPaymentFailedScreen);
const GuardedCCAvenueCheckout = guarded(CCAvenueCheckoutScreen);
const GuardedCCAvenueResult = guarded(CCAvenueResultScreen);

const CCAVENUE_LINKING = {
  prefixes: ["restamp://"],
  config: {
    screens: {
      CCAvenueResult: "payments/cca-avenue/result",
    },
  },
};
const GuardedOwnerPublishSuccess = guarded(OwnerPublishSuccessScreen);
const GuardedOwnerLeadDetail = guarded(OwnerLeadDetailScreen);
const GuardedOwnerPropertyLeads = guarded(OwnerPropertyLeadsScreen);
const GuardedOwnerVisits = guarded(OwnerVisitsScreen);

export default function AppNavigator() {
  const { user, isAuthenticated, isLoading, visitedRoles } = useAuth();
  // Notifications follow the signed-in user + server-confirmed role (cleared
  // on logout, re-fetched for the next account or mode).
  useNotificationSessionSync();
  usePushNotificationSync();

  // Track the previous session so a logout can be told apart from "the app
  // simply started logged out" (a guest may keep browsing the public tabs).
  const wasAuthenticatedRef = useRef(false);
  useEffect(() => {
    if (isAuthenticated) wasAuthenticatedRef.current = true;
  }, [isAuthenticated]);

  // Freeze initial restored navigation state once session loading completes so
  // Buyer/Owner/Dealer users land directly on their active role shell without
  // any Login -> Home flicker or remount resets on subsequent state updates.
  const restoredInitialState = useMemo(() => {
    if (isLoading || !isAuthenticated) return undefined;
    return resolveRestoredHomePlan(user, visitedRoles).initialState;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading]);

  // Authentication state is the single source of truth for the navigation
  // shell: while the session is resolving nothing is rendered (no flash of
  // authenticated screens), and a logout drops the stack on the auth entry
  // route so Back can never return to a protected screen.
  useEffect(() => {
    if (isLoading) return;
    const plan = planSessionNavigation({
      isLoading,
      isAuthenticated,
      wasAuthenticated: wasAuthenticatedRef.current,
      currentRouteName: navigationRef.getCurrentRoute()?.name ?? null,
    });
    if (plan.action === "reset") {
      navigationRef.reset({ index: 0, routes: [{ name: plan.route || AUTH_ENTRY_ROUTE }] });
    }
  }, [isLoading, isAuthenticated]);

  // Web history guard: if an authenticated user presses browser Back/Forward
  // and lands back on "Login" after completing onboarding, immediately replace
  // back to their active role home so Login stays unreachable while signed in.
  const handleNavStateChange = useCallback(() => {
    if (isLoading || !isAuthenticated || !user?.isProfileComplete) return;
    if (!navigationRef.isReady()) return;
    const current = navigationRef.getCurrentRoute();
    if (current && current.name === AUTH_ENTRY_ROUTE) {
      const dest = buildRoleResetState(user?.role || user?.pending_role || "BUYER", {
        visitedRoles,
        ...(Array.isArray(user?.available_roles) ? { entitledRoles: user.available_roles } : {}),
      });
      navigationRef.reset(dest);
      if (Platform.OS === "web" && typeof window !== "undefined") {
        clearAuthEntryFromBrowserHistory(window);
      }
    }
  }, [isLoading, isAuthenticated, user?.isProfileComplete, user?.role, user?.pending_role, user?.available_roles, visitedRoles]);

  // Session still resolving: render neither shell. The animated splash in
  // App.js stays on top during this window.
  if (isLoading) {
    return <View style={{ flex: 1, backgroundColor: "#FFFFFF" }} />;
  }

  return (
    <NavigationContainer
      theme={navTheme}
      ref={navigationRef}
      linking={CCAVENUE_LINKING}
      initialState={restoredInitialState}
      onStateChange={handleNavStateChange}
    >
      <Stack.Navigator
        initialRouteName={isAuthenticated ? "MainTabs" : AUTH_ENTRY_ROUTE}
        screenOptions={{
          headerShown: false,
          animation: "fade_from_bottom",
          animationDuration: 180,
          freezeOnBlur: true,
          detachInactiveScreens: true,
        }}
      >
        <Stack.Screen
          name="Login"
          component={LoginScreen}
          options={{ gestureEnabled: !isAuthenticated }}
        />
        <Stack.Screen name="SwitchAccount" component={GuardedSwitchAccount} />
        <Stack.Screen name="MainTabs" component={MainTabs} options={{ animation: "fade" }} />
        <Stack.Screen name="Profile" component={GuardedProfile} />
        <Stack.Screen name="EmailSettings" component={GuardedEmailSettings} />
        <Stack.Screen name="Activity" component={SavedScreen} />
        <Stack.Screen name="Saved" component={SavedScreen} />
        <Stack.Screen name="Enquiries" component={GuardedEnquiries} />
        <Stack.Screen name="Explore" component={ExploreScreen} />
        <Stack.Screen name="ActiveMemberships" component={GuardedActiveMemberships} />
        <Stack.Screen name="Notifications" component={GuardedNotifications} />
        <Stack.Screen name="Notification" component={GuardedNotifications} />
        <Stack.Screen
          name="Menu"
          component={MenuScreen}
          options={{
            presentation: "modal",
            animation: "slide_from_bottom",
          }}
        />

        {/* Standalone plans page for Owner / Dealer / Agent (no buyer tabs). */}
        <Stack.Screen name="RolePlans" component={MenuScreen} />
        <Stack.Screen name="PaymentHistory" component={GuardedPaymentHistory} />

        {/* BUYER PLANS (lead quota — reached when free contacts are used up) */}
        <Stack.Screen name="BuyerPlans" component={GuardedBuyerPlans} />

        {/* OWNER FLOW (Entry, Subscription, Payment, Success/Failed, Navigator) */}
        <Stack.Screen name="OwnerPlans" component={GuardedOwnerPlans} />
        <Stack.Screen name="OwnerPlanConfirm" component={OwnerPlanConfirmScreen} />
        <Stack.Screen name="OwnerPaymentSuccess" component={GuardedOwnerPaymentSuccess} />
        <Stack.Screen name="OwnerPaymentFailed" component={GuardedOwnerPaymentFailed} />
        <Stack.Screen name="CCAvenueCheckout" component={GuardedCCAvenueCheckout} />
        <Stack.Screen name="CCAvenueResult" component={GuardedCCAvenueResult} />
        <Stack.Screen name="OwnerNavigator" component={GuardedOwnerNavigator} options={{ animation: "fade" }} />
        <Stack.Screen
          name="DealerNavigator"
          component={DEALER_ENABLED ? GuardedDealerNavigator : DealerUnavailableScreen}
        />
        <Stack.Screen
          name="DealerPurchasedLocations"
          component={DEALER_ENABLED ? GuardedDealerPurchasedLocations : DealerUnavailableScreen}
        />
        <Stack.Screen name="OwnerPublishSuccess" component={GuardedOwnerPublishSuccess} />
        <Stack.Screen name="OwnerLeadDetail" component={GuardedOwnerLeadDetail} />
        <Stack.Screen name="OwnerPropertyLeads" component={GuardedOwnerPropertyLeads} />
        <Stack.Screen name="OwnerVisits" component={GuardedOwnerVisits} />

        {/* AGENT FLOW: gated off until a production broker/lead API exists. */}
        {AGENT_MODULE_ENABLED ? (
          <>
            <Stack.Screen name="AgentLocationSelect" component={AgentLocationSelectScreen} />
            <Stack.Screen name="AgentPlanConfirm" component={AgentLocationSelectScreen} />
            <Stack.Screen name="AgentPayment" component={AgentLocationSelectScreen} />
            <Stack.Screen name="AgentPaymentSuccess" component={AgentPaymentSuccessScreen} />
            <Stack.Screen name="AgentNavigator" component={GuardedDealerNavigator} />
            <Stack.Screen name="AgentLeadDetail" component={AgentLeadDetailScreen} />
            <Stack.Screen name="AgentEarnings" component={AgentEarningsScreen} />
          </>
        ) : null}
      </Stack.Navigator>

    </NavigationContainer>
  );
}