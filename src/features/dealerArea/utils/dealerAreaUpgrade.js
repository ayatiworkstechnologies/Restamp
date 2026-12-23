import { Alert } from "react-native";
import { agentAreaMessage } from "../../../shared/api/dealerAreaPlans.js";
import { AGENT_ROLE_VISIBLE, DEALER_ENABLED, DEALER_UNAVAILABLE_MESSAGE } from "../../../shared/constants/features.js";

// The existing agent subscription flow: Menu -> Agent Plan tab (plan cards ->
// AgentLocationSelect -> confirm -> payment). Never the buyer plans.
// Agent role hidden: area upgrades open the Dealer plans page instead.
export const AGENT_UPGRADE_ROUTE = AGENT_ROLE_VISIBLE ? "Menu" : "RolePlans";
export const AGENT_UPGRADE_PARAMS = AGENT_ROLE_VISIBLE ? { initialTab: "agent" } : { lockedTab: "dealer" };

export function openDealerAreaPurchase(navigation, property = null) {
  if (!DEALER_ENABLED) {
    Alert.alert("Dealer Services Unavailable", DEALER_UNAVAILABLE_MESSAGE);
    return;
  }
  const params = property?.pincode
    ? { ...AGENT_UPGRADE_PARAMS, pincode: property.pincode }
    : AGENT_UPGRADE_PARAMS;
  navigation?.navigate?.(AGENT_UPGRADE_ROUTE, params);
}

/**
 * Explain the agent's area limit and offer the Purchase This Area button.
 */
export function promptAgentUpgrade(navigation, error = null, property = null) {
  if (!DEALER_ENABLED) {
    Alert.alert("Dealer Services Unavailable", DEALER_UNAVAILABLE_MESSAGE);
    return;
  }
  Alert.alert("Area Not Purchased", agentAreaMessage(error), [
    { text: "Not now", style: "cancel" },
    {
      text: "Purchase This Area",
      onPress: () => openDealerAreaPurchase(navigation, property),
    },
  ]);
}
