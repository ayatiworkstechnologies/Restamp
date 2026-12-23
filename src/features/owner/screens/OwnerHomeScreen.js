// Owner Home tab: the same Home page buyers see, inside the Owner navbar.
import React from "react";
import HomeScreen from "../../buyer/screens/HomeScreen.js";

export default function OwnerHomeScreen({ route, ...props }) {
  return <HomeScreen {...props} route={{ ...route, params: { ...route?.params, modeRole: "owner" } }} />;
}
