/**
 * Optional RERA registration question for Add / Edit Property (Property
 * Details step). "Yes" shows the number input (required, format-checked);
 * "No" hides it and clears the number. Rules live in utils/reraCore.js.
 * The app never claims a number is verified with RERA: only its format is
 * checked.
 */
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import FormInput from "./FormInput.js";
import SelectionChip from "./SelectionChip.js";
import COLORS from "../../../shared/constants/colors.js";
import { applyReraChoice, RERA_NUMBER_MAX_LENGTH } from "../../../shared/utils/reraCore.js";

export default function ReraSection({ hasRera, reraNumber, onChange, error }) {
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>Does this property have a RERA registration?</Text>
      <View style={styles.row}>
        {["Yes", "No"].map((choice) => (
          <SelectionChip
            key={choice}
            label={choice}
            selected={hasRera === choice}
            onPress={() => onChange(applyReraChoice(hasRera === choice ? "" : choice, reraNumber))}
          />
        ))}
      </View>
      {hasRera === "Yes" ? (
        <FormInput
          label="Enter RERA Registration Number"
          value={reraNumber}
          onChangeText={(text) => onChange({ hasRera: "Yes", reraNumber: text })}
          placeholder="e.g. TN/29/Building/0007/2017"
          autoCapitalize="characters"
          maxLength={RERA_NUMBER_MAX_LENGTH + 10}
          error={error}
          helperText="As printed on the RERA certificate. Only the format is checked here."
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 4, marginBottom: 8 },
  label: { fontSize: 14, fontWeight: "600", color: COLORS.textPrimary, marginBottom: 8 },
  row: { flexDirection: "row", gap: 8, marginBottom: 12 },
});
