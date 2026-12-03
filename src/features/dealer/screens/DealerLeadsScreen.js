// Dealer "Buyer Leads" tab: dealer's activity with owners in covered areas.
import React from "react";
import SavedScreen from "../../buyer/screens/SavedScreen.js";

export default function DealerLeadsScreen(props) {
  return <SavedScreen {...props} browseRoute="AreaProperties" hideProfileCard screenTitle="Buyer Leads" />;
}
