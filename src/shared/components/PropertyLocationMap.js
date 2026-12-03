/**
 * Native (Android / iOS) Google map showing ONE property pin.
 *
 * - Google provider on both platforms (react-native-maps PROVIDER_GOOGLE).
 *   Native builds need the Maps SDK keys configured via app.config.js
 *   (GOOGLE_MAPS_ANDROID_API_KEY / GOOGLE_MAPS_IOS_API_KEY); see README.
 * - `editable`: the marker is draggable and a tap on the map moves it;
 *   `onChange(latitude, longitude)` fires with the new position.
 * - Rendered only for a real location: callers pass a valid `location`
 *   (never a default/fallback coordinate). Returns null otherwise.
 *
 * Web uses PropertyLocationMap.web.js (Google Maps JavaScript API).
 */
import React, { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";
import { normalizeLocation } from "../utils/propertyLocationCore.js";

const DELTA = 0.005; // ~500 m view around the pin

export default function PropertyLocationMap({ location, editable = false, onChange, height = 220, style }) {
  const loc = normalizeLocation(location);
  const mapRef = useRef(null);

  // Re-centre when the location changes from outside (e.g. a new search
  // result). Drags already keep the marker in view.
  useEffect(() => {
    if (!loc || !mapRef.current) return;
    mapRef.current.animateToRegion(
      { latitude: loc.latitude, longitude: loc.longitude, latitudeDelta: DELTA, longitudeDelta: DELTA },
      250
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc?.latitude, loc?.longitude]);

  if (!loc) return null;
  const coordinate = { latitude: loc.latitude, longitude: loc.longitude };

  return (
    <View style={[styles.wrap, { height }, style]}>
      <MapView
        ref={mapRef}
        provider={PROVIDER_GOOGLE}
        style={StyleSheet.absoluteFill}
        initialRegion={{ ...coordinate, latitudeDelta: DELTA, longitudeDelta: DELTA }}
        scrollEnabled={editable}
        zoomEnabled
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        onPress={
          editable && onChange
            ? (e) => {
                const c = e?.nativeEvent?.coordinate;
                if (c) onChange(c.latitude, c.longitude);
              }
            : undefined
        }
      >
        <Marker
          coordinate={coordinate}
          draggable={editable}
          onDragEnd={
            editable && onChange
              ? (e) => {
                  const c = e?.nativeEvent?.coordinate;
                  if (c) onChange(c.latitude, c.longitude);
                }
              : undefined
          }
        />
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: "100%",
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "#F1F5F9",
  },
});
