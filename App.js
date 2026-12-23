import { KeyboardSafeProvider } from "./src/shared/components/KeyboardSafe.js";
import React, { useState } from "react";
import { Platform, Alert } from "react-native";
import { enableScreens } from "react-native-screens";
import { SafeAreaProvider } from "react-native-safe-area-context";
import AppNavigator from "./src/shared/navigation/AppNavigator.js";

enableScreens(true);
import { WishlistProvider } from "./src/features/buyer/context/WishlistContext.js";
import { OwnerProvider } from "./src/features/owner/context/OwnerContext.js";
import { AgentProvider } from "./src/features/dealerArea/context/DealerAreaContext.js";
import { AuthProvider } from "./src/features/auth/context/AuthContext.js";
import { RevaProvider, RevaChatbot } from "./src/features/reva/index.js";
import AnimatedSplashScreen from "./src/shared/components/AnimatedSplashScreen.js";
import { installWebAlert } from "./src/shared/utils/webAlert.js";
import { installForegroundNotificationHandler } from "./src/shared/data/expoPushRuntime.js";
import { API_BASE_URL, API_CONFIG, isLocalHostUrl, isPrivateLanUrl } from "./src/config/api.js";

installForegroundNotificationHandler();

// Safe startup diagnostic (prints resolved API base URL + source only; never secrets/PII).
const _apiOriginKind = !API_CONFIG.valid
  ? "UNCONFIGURED"
  : isPrivateLanUrl(API_BASE_URL)
    ? "LOCAL_LAN"
    : isLocalHostUrl(API_BASE_URL)
      ? "LOCALHOST"
      : API_CONFIG.isProduction
        ? "PRODUCTION"
        : "CUSTOM";
console.info(
  `[RESTAMP] API_BASE_URL=${API_BASE_URL || "<unset>"} (kind=${_apiOriginKind}, source=${API_CONFIG.source}, dev=${typeof __DEV__ !== "undefined" ? __DEV__ : false})`
);
if (API_CONFIG.warning) {
  console.warn(`[RESTAMP] API config warning: ${API_CONFIG.warning}`);
}

// react-native-web's Alert.alert is a no-op: without this, web users never
// see error messages and Alert-confirmed actions never run (see webAlert.js).
if (Platform.OS === "web" && typeof window !== "undefined") {
  installWebAlert(Alert, window);
}

// Disable blue focus outline across all fields globally on Web / WebViews
if (Platform.OS === "web" && typeof document !== "undefined") {
  const style = document.createElement("style");
  style.id = "remove-blue-focus-ring";
  style.textContent = `
    input, textarea, select, [contenteditable="true"] {
      outline: none !important;
      outline-width: 0 !important;
      outline-style: none !important;
      outline-color: transparent !important;
      box-shadow: none !important;
      -webkit-tap-highlight-color: transparent !important;
    }
    input:focus, textarea:focus, select:focus, [contenteditable="true"]:focus {
      outline: none !important;
      outline-width: 0 !important;
      outline-style: none !important;
      outline-color: transparent !important;
      box-shadow: none !important;
    }
    *:focus {
      outline: none !important;
      outline-style: none !important;
      box-shadow: none !important;
    }
  `;
  document.head.appendChild(style);
}

// Reva AI is hidden for now; set to true to bring back the button and chat.
const SHOW_REVA = false;

export default function App() {
  const [isSplashVisible, setIsSplashVisible] = useState(true);

  return (
    <KeyboardSafeProvider>
    <SafeAreaProvider style={{ flex: 1, backgroundColor: "#FFFFFF" }}>
      <AuthProvider>
        <WishlistProvider>
          <OwnerProvider>
            <AgentProvider>
              <RevaProvider>
                <AppNavigator />
                {SHOW_REVA && !isSplashVisible && <RevaChatbot />}
                {isSplashVisible && (
                  <AnimatedSplashScreen
                    onAnimationComplete={() => setIsSplashVisible(false)}
                  />
                )}
              </RevaProvider>
            </AgentProvider>
          </OwnerProvider>
        </WishlistProvider>
      </AuthProvider>
    </SafeAreaProvider>
    </KeyboardSafeProvider>
  );
}