/**
 * Web Google map showing ONE property pin (Google Maps JavaScript API).
 *
 * react-native-maps has no web implementation, so web loads the Maps JS API
 * once with EXPO_PUBLIC_GOOGLE_MAPS_API_KEY (a PUBLIC key: restrict it to the
 * app's HTTP referrers and to the Maps JavaScript API ONLY — Places search
 * and reverse geocoding go through the RESTAMP backend, never this key).
 *
 * Same props as the native component. Never renders a default coordinate:
 * returns null without a valid `location`; shows an honest message when the
 * key is missing or the script fails to load.
 */
import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { normalizeLocation } from "../utils/propertyLocationCore.js";

/** Browser Maps JavaScript API key (PUBLIC, referrer-restricted; used only
 * to draw the map on web — search/geocoding go through the backend). */
export function getMapsJsApiKey() {
  const key = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
  return typeof key === "string" ? key.trim() : "";
}

export function isWebMapsConfigured() {
  return getMapsJsApiKey().length > 0;
}

let loaderPromise = null;
let authFailed = false;
const authFailureListeners = new Set();

function notifyAuthFailure() {
  authFailed = true;
  authFailureListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener error
    }
  });
}

function loadMapsJs(key) {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if (authFailed) return Promise.reject(new Error("maps auth failed"));
  if (typeof window.gm_authFailure !== "function" || !window.__restampGmAuthHooked) {
    const prev = typeof window.gm_authFailure === "function" ? window.gm_authFailure : null;
    window.__restampGmAuthHooked = true;
    window.gm_authFailure = () => {
      notifyAuthFailure();
      if (prev) {
        try {
          prev();
        } catch {
          // ignore
        }
      }
    };
  }
  if (window.google && window.google.maps && window.google.maps.Map) return Promise.resolve(window.google.maps);
  if (loaderPromise) return loaderPromise;
  loaderPromise = new Promise((resolve, reject) => {
    const cb = "__restampMapsReady";
    window[cb] = () => {
      if (authFailed) {
        reject(new Error("maps auth failed"));
        return;
      }
      resolve(window.google.maps);
    };
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&callback=${cb}&loading=async&v=weekly`;
    s.async = true;
    s.onerror = () => {
      loaderPromise = null;
      reject(new Error("maps script failed"));
    };
    document.head.appendChild(s);
  });
  return loaderPromise;
}

export default function PropertyLocationMap({ location, editable = false, onChange, height = 220, style }) {
  const loc = normalizeLocation(location);
  const hostRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const listenersRef = useRef([]);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [error, setError] = useState(null);

  const lat = loc ? loc.latitude : null;
  const lng = loc ? loc.longitude : null;

  useEffect(() => {
    const onAuthErr = () =>
      setError("Google Maps authentication failed. Check EXPO_PUBLIC_GOOGLE_MAPS_API_KEY configuration and referrers.");
    authFailureListeners.add(onAuthErr);
    return () => {
      authFailureListeners.delete(onAuthErr);
      listenersRef.current.forEach((l) => {
        try {
          l?.remove?.();
        } catch {
          // ignore cleanup failure
        }
      });
      listenersRef.current = [];
      markerRef.current = null;
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (lat === null || lng === null) return undefined;
    const key = getMapsJsApiKey();
    if (!key) {
      setError("Google Maps is not configured for web (missing EXPO_PUBLIC_GOOGLE_MAPS_API_KEY).");
      return undefined;
    }
    if (authFailed) {
      setError("Google Maps authentication failed. Check EXPO_PUBLIC_GOOGLE_MAPS_API_KEY configuration and referrers.");
      return undefined;
    }
    let cancelled = false;
    loadMapsJs(key)
      .then((maps) => {
        if (cancelled || !hostRef.current) return;
        const pos = { lat, lng };
        if (!mapRef.current) {
          mapRef.current = new maps.Map(hostRef.current, {
            center: pos,
            zoom: 16,
            disableDefaultUI: true,
            zoomControl: true,
            gestureHandling: editable ? "greedy" : "cooperative",
            clickableIcons: false,
          });
          markerRef.current = new maps.Marker({ position: pos, map: mapRef.current, draggable: Boolean(editable) });
          if (editable) {
            const emit = (latLng) => {
              if (latLng && onChangeRef.current) onChangeRef.current(latLng.lat(), latLng.lng());
            };
            listenersRef.current.push(
              markerRef.current.addListener("dragend", (e) => emit(e.latLng)),
              mapRef.current.addListener("click", (e) => emit(e.latLng))
            );
          }
        } else {
          markerRef.current.setDraggable?.(Boolean(editable));
          markerRef.current.setPosition(pos);
          mapRef.current.panTo(pos);
        }
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err && err.message === "maps auth failed"
              ? "Google Maps authentication failed. Check EXPO_PUBLIC_GOOGLE_MAPS_API_KEY configuration and referrers."
              : "Could not load the map. Check your connection and try again."
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [lat, lng, editable]);

  if (!loc) return null;
  return (
    <View style={[styles.wrap, { height }, style]}>
      <View ref={hostRef} style={StyleSheet.absoluteFill} />
      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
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
  errorBox: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
  },
  errorText: { color: "#64748B", fontSize: 13, textAlign: "center" },
});
