// Owner page. Navbar: Home · My Hub · My Ads · Add New · Leads · Profile.
// Home shows the same page as the Buyer Home but keeps this navbar; Owners still land on Dashboard.
// The Dealer page has its own navigator in features/dealer/navigation.
import React, { useCallback, useEffect, useRef } from "react";
import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BottomTabBar, createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import {
  HugeHome,
  HugeDashboard,
  HugeBuilding,
  HugePlus,
  HugeUsers,
  HugeCalendar,
  HugeUser,
} from "../../../shared/components/HugeIcon.js";
import { roleTabScreenOptions, HIDDEN_TAB } from "../../../shared/navigation/roleTabOptions.js";
import { freshAddParams } from "../api/owner.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import { normalizeRoleCode } from "../../auth/loginRouting.js";
import { ensureRole } from "../../../shared/api/users.js";
import { getAuthTokenSync } from "../../../shared/api/client.js";

import UnfinishedDraftsBanner from "../components/UnfinishedDraftsBanner.js";
import SearchScreen from "../../buyer/screens/SearchScreen.js";
import OwnerHomeScreen from "../screens/OwnerHomeScreen.js";
import OwnerDashboardScreen from "../screens/OwnerDashboardScreen.js";
import OwnerPropertiesScreen from "../screens/OwnerPropertiesScreen.js";
import OwnerAddPropertyScreen from "../screens/OwnerAddPropertyScreen.js";
import OwnerLeadsScreen from "../screens/OwnerLeadsScreen.js";
import OwnerProfileScreen from "../screens/OwnerProfileScreen.js";

const Tab = createBottomTabNavigator();

const ownerTabConfig = {
  Home: { label: "Home", Icon: HugeHome },
  Dashboard: { label: "My Hub", Icon: HugeDashboard },
  Properties: { label: "My Ads", Icon: HugeBuilding },
  Add: { label: "Add New", Icon: HugePlus },
  Leads: { label: "Leads", Icon: HugeUsers },
  Visits: { label: "Visits", Icon: HugeCalendar },
  Profile: { label: "Profile", Icon: HugeUser },
};

// Tabs that show the "Finish posting your property" strip above the navbar.
const DRAFT_BANNER_TABS = ["Home", "Dashboard"];

const renderTabBar = (props) => (
  <View>
    <UnfinishedDraftsBanner
      visible={DRAFT_BANNER_TABS.includes(props.state.routes[props.state.index].name)}
      navigation={props.navigation}
    />
    <BottomTabBar {...props} />
  </View>
);

export default function OwnerNavigator({ navigation }) {
  // Lift the tab bar above the phone's gesture/nav bar (edge-to-edge Android).
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, Platform.OS === "ios" ? 16 : 0);
  const auth = useAuth();
  const authRef = useRef(auth);
  authRef.current = auth;

  const syncOwnerRole = useCallback(() => {
    if (typeof navigation?.isFocused === "function" && !navigation.isFocused()) return;
    const currentAuth = authRef.current;
    if (!currentAuth?.isAuthenticated || !getAuthTokenSync()) return;
    const avail = currentAuth?.user?.available_roles;
    if (Array.isArray(avail) && !avail.includes("OWNER")) {
      const rootNav = navigation?.getParent?.() || navigation;
      rootNav?.reset?.({
        index: 0,
        routes: [{ name: "RolePlans", params: { lockedTab: "owner", firstTimeRoleEntry: "OWNER" } }],
      });
      return;
    }
    if (normalizeRoleCode(currentAuth?.user?.role) === "OWNER") return;
    ensureRole(currentAuth, "OWNER").catch(() => {});
  }, [navigation]);

  useEffect(() => {
    syncOwnerRole();
    const unsubscribe = navigation?.addListener?.("focus", syncOwnerRole);
    return typeof unsubscribe === "function" ? unsubscribe : undefined;
  }, [navigation, syncOwnerRole]);

  return (
    <Tab.Navigator
      initialRouteName="Dashboard"
      detachInactiveScreens={true}
      tabBar={renderTabBar}
      freezeOnBlur={true}
      screenListeners={{
        focus: syncOwnerRole,
      }}
      screenOptions={({ route }) =>
        roleTabScreenOptions(ownerTabConfig[route.name] || ownerTabConfig.Dashboard, bottomInset)
      }
    >
      <Tab.Screen name="Home" component={OwnerHomeScreen} />
      <Tab.Screen name="Dashboard" component={OwnerDashboardScreen} />
      <Tab.Screen name="Properties" component={OwnerPropertiesScreen} />
      <Tab.Screen
        name="Add"
        component={OwnerAddPropertyScreen}
        initialParams={{ mode: "create" }}
        options={{ tabBarStyle: { display: "none" } }}
        listeners={({ navigation }) => ({
          tabPress: (e) => {
            // Bottom "+" must always start a brand-new property flow (mode: "create")
            // and never reopen an existing saved draft or finished edit.
            e.preventDefault();
            navigation.navigate("Add", freshAddParams());
          },
        })}
      />
      <Tab.Screen name="Leads" component={OwnerLeadsScreen} />
      <Tab.Screen name="Profile" component={OwnerProfileScreen} />
      {/* Home search results open here, so the Owner navbar stays in place. */}
      <Tab.Screen name="Search" component={SearchScreen} options={HIDDEN_TAB} />
    </Tab.Navigator>
  );
}
