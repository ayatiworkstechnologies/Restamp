import { useEffect } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import COLORS from "../../../shared/constants/colors.js";

/**
 * The retired PIN-group / Chennai-locality selector ("AgentLocationSelect")
 * now forwards to the single Dealer AREA picker (Plans -> Dealer tab), so no
 * older selection screen stays reachable from a saved link or legacy button.
 * Areas, pricing and availability come only from the backend.
 */
export default function DealerAreaPlansRedirectScreen({ navigation }) {
  useEffect(() => {
    navigation.replace("RolePlans", { lockedTab: "dealer" });
  }, [navigation]);
  return (
    <View style={styles.wrap} testID="dealer-area-redirect">
      <ActivityIndicator color={COLORS.primary} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.white },
});
