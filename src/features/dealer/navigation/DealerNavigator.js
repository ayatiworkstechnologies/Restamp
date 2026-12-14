// Canonical 5-tab Dealer navigator: Home · My Hub · My Ads · Leads · Profile.
// Active server role is always BROKER (DEALER). Combined Owner posting tabs
// (My Properties / Add New) are intentionally excluded from Dealer mode.
import React, { useEffect } from "react";
import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import {
  HugeHome,
  HugeDashboard,
  HugeBuilding,
  HugeUsers,
  HugeUser,
} from "../../../shared/components/HugeIcon.js";
import { roleTabScreenOptions } from "../../../shared/navigation/roleTabOptions.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import { ensureRole } from "../../../shared/api/users.js";
import { useAgent } from "../../dealerArea/context/DealerAreaContext.js";

import DealerHomeScreen from "../screens/DealerHomeScreen.js";
import DealerDashboardScreen from "../screens/DealerDashboardScreen.js";
import DealerPropertiesScreen from "../screens/DealerPropertiesScreen.js";
import DealerLeadsScreen from "../screens/DealerLeadsScreen.js";
import DealerProfileScreen from "../screens/DealerProfileScreen.js";

const Tab = createBottomTabNavigator();

const dealerTabConfig = {
  HomeLink: { label: "Home", Icon: HugeHome },
  Dashboard: { label: "My Hub", Icon: HugeDashboard },
  AreaProperties: { label: "My Ads", Icon: HugeBuilding },
  Leads: { label: "Leads", Icon: HugeUsers },
  Profile: { label: "Profile", Icon: HugeUser },
};

export default function DealerNavigator({ navigation }) {
  // Lift the tab bar above the phone's gesture/nav bar (edge-to-edge Android).
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, Platform.OS === "ios" ? 16 : 0);
  const auth = useAuth();
  const { reloadPlanAndCoverage, confirmBrokerRole, markDashboardError } = useAgent();
  // Require BROKER entitlement before entering the Dealer navigator.
  useEffect(() => {
    const avail = auth?.user?.available_roles;
    if (Array.isArray(avail) && !avail.includes("BROKER")) {
      const rootNav = navigation?.getParent?.() || navigation;
      rootNav?.reset?.({
        index: 0,
        routes: [{ name: "RolePlans", params: { lockedTab: "dealer", firstTimeRoleEntry: "BROKER" } }],
      });
      return;
    }
    ensureRole(auth, "BROKER")
      .then(() => {
        confirmBrokerRole?.();
        reloadPlanAndCoverage?.();
      })
      .catch(() => {
        markDashboardError?.();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Tab.Navigator
      initialRouteName="Dashboard"
      detachInactiveScreens={true}
      freezeOnBlur={true}
      screenListeners={{
        focus: () => {
          const avail = auth?.user?.available_roles;
          if (Array.isArray(avail) && !avail.includes("BROKER")) {
            const rootNav = navigation?.getParent?.() || navigation;
            rootNav?.reset?.({
              index: 0,
              routes: [{ name: "RolePlans", params: { lockedTab: "dealer", firstTimeRoleEntry: "BROKER" } }],
            });
            return;
          }
          ensureRole(auth, "BROKER")
            .then(() => {
              confirmBrokerRole?.();
              reloadPlanAndCoverage?.();
            })
            .catch(() => {
              markDashboardError?.();
            });
        },
      }}
      screenOptions={({ route }) =>
        roleTabScreenOptions(dealerTabConfig[route.name] || dealerTabConfig.Dashboard, bottomInset)
      }
    >
      <Tab.Screen name="HomeLink" component={DealerHomeScreen} />
      <Tab.Screen name="Dashboard" component={DealerDashboardScreen} />
      <Tab.Screen name="AreaProperties" component={DealerPropertiesScreen} />
      <Tab.Screen name="Leads" component={DealerLeadsScreen} />
      <Tab.Screen name="Profile" component={DealerProfileScreen} />
    </Tab.Navigator>
  );
}
