/**
 * Add Property location fields:
 * - State / Union Territory & District: Google Places autocomplete (India-restricted,
 *   District strictly scoped to selected State, internal test/seed rows excluded).
 * - Locality & PIN Code: plain manual inputs without incomplete DB autocomplete
 *   dropdowns; backend validates State <-> PIN <-> Locality rules cleanly.
 *
 * - Changing State clears District, City, Locality, and PIN (locationCascade.js).
 * - Changing District clears Locality and PIN.
 * - Suggestion fetch failures fail gracefully without fabricating choices.
 *
 * `value` is the cascade object from locationCascade.js; `onChange` receives
 * the next object.
 */
import React, { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import FormInput from "./FormInput.js";
import SelectionChip from "./SelectionChip.js";
import {
  autocompleteIndianDistricts,
  autocompleteIndianStates,
  newSessionToken,
  resolveGoogleDistrictChoice,
} from "../../../shared/api/googlePlaces.js";
import {
  filterStates,
  matchState,
  selectDistrict,
  selectLocality,
  selectPincode,
  selectState,
  visibleSuggestions,
} from "../utils/locationCascade.js";

const DEBOUNCE_MS = 220;

/** Debounced async suggestion loader; [] while disabled or on failure. */
function useSuggestions(enabled, loader, deps) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    if (!enabled) {
      setItems([]);
      return undefined;
    }
    let active = true;
    const t = setTimeout(() => {
      loader()
        .then((rows) => {
          if (active) setItems(Array.isArray(rows) ? rows : []);
        })
        .catch(() => {
          if (active) setItems([]);
        });
    }, DEBOUNCE_MS);
    return () => {
      active = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps]);
  return items;
}

function ChipRow({ items, labelOf, keyOf, onPick }) {
  if (!items || items.length === 0) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={styles.row}
      contentContainerStyle={styles.rowContent}
    >
      {items.map((item) => (
        <SelectionChip key={keyOf(item)} label={labelOf(item)} onPress={() => onPick(item)} />
      ))}
    </ScrollView>
  );
}

export default function LocationAutocompleteFields({ value, onChange, states, errors = {}, onEdited }) {
  const [active, setActive] = useState(null); // "state" | "district" | "locality" | "pincode"
  const loc = value;
  const sessionRef = useRef(newSessionToken());
  const districtPickSeqRef = useRef(0);
  const stateQuery = String(loc.state || "").trim();
  const districtQuery = String(loc.district || "").trim();

  const googleStates = useSuggestions(
    active === "state" && stateQuery.length >= 1,
    () => autocompleteIndianStates(stateQuery, { states, sessionToken: sessionRef.current }),
    [active, stateQuery, states],
  );

  const districtOptions = useSuggestions(
    active === "district" && Boolean(stateQuery) && districtQuery.length >= 1,
    () => autocompleteIndianDistricts(stateQuery, districtQuery, { sessionToken: sessionRef.current }),
    [active, stateQuery, districtQuery],
  );

  const change = (next) => {
    onChange(next);
    if (onEdited) onEdited();
  };

  const localStates = filterStates(states, loc.state);
  const rawStateOptions = stateQuery.length >= 1 && googleStates.length > 0 ? googleStates : localStates;
  const stateChips = active === "state" || !stateQuery
    ? visibleSuggestions(rawStateOptions, loc.state)
    : [];
  const districtChips = active === "district" && stateQuery
    ? visibleSuggestions(districtOptions, loc.district)
    : [];

  return (
    <View>
      <FormInput
        label="State / Union Territory"
        value={loc.state}
        onChangeText={(text) => {
          districtPickSeqRef.current += 1;
          const exact = matchState(states, text);
          change(selectState(loc, exact && exact.name.toLowerCase() === text.trim().toLowerCase() ? exact : text));
        }}
        onFocus={() => setActive("state")}
        placeholder="Type to search, e.g. Tamil Nadu"
        error={errors.state}
      />
      <ChipRow
        items={stateChips}
        keyOf={(s) => s.placeId || s.code || s.name}
        labelOf={(s) => s.name}
        onPick={(s) => {
          districtPickSeqRef.current += 1;
          const canonical = matchState(states, s.name) || s;
          change(selectState(loc, {
            id: canonical.id ?? s.id ?? null,
            name: canonical.name || s.name,
            code: canonical.code || s.code || "",
          }));
          sessionRef.current = newSessionToken();
          setActive("district");
        }}
      />

      <FormInput
        label="District"
        value={loc.district}
        onChangeText={(text) => {
          districtPickSeqRef.current += 1;
          change(selectDistrict(loc, text));
        }}
        onFocus={() => setActive("district")}
        placeholder={stateQuery ? "Type to search districts, e.g. Chennai" : "Select a state first"}
        error={errors.district}
        helperText={stateQuery ? `Suggestions are restricted to ${stateQuery}.` : undefined}
      />
      <ChipRow
        items={districtChips}
        keyOf={(d) => d.placeId || d.name}
        labelOf={(d) => d.name}
        onPick={(d) => {
          const seq = ++districtPickSeqRef.current;
          const pickToken = sessionRef.current;
          sessionRef.current = newSessionToken();
          const immediate = selectDistrict(loc, { id: null, name: d.name, city: d.name });
          change(immediate);
          setActive("locality");
          if (d.placeId) {
            resolveGoogleDistrictChoice(d, { expectedState: stateQuery, sessionToken: pickToken })
              .then((resolved) => {
                if (seq !== districtPickSeqRef.current) return;
                if (resolved && resolved.district) {
                  change(selectDistrict(immediate, {
                    id: null,
                    name: resolved.district,
                    city: resolved.city || resolved.district,
                  }));
                }
              })
              .catch(() => {});
          }
        }}
      />

      <FormInput
        label="Locality"
        value={loc.locality}
        onChangeText={(text) => change(selectLocality(loc, text))}
        onFocus={() => setActive("locality")}
        placeholder="e.g. Medavakkam, Alwarpet, Indiranagar"
        error={errors.locality}
      />

      <FormInput
        label="PIN Code"
        value={loc.pincode}
        onChangeText={(text) => change(selectPincode(loc, text))}
        onFocus={() => setActive("pincode")}
        placeholder="e.g. 600018"
        keyboardType="numeric"
        maxLength={6}
        error={errors.pincode}
        helperText="6-digit PIN code of the selected location. Required before publishing."
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { marginTop: -6, marginBottom: 12 },
  rowContent: { gap: 6, paddingVertical: 2 },
});
