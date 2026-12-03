/**
 * Concrete Expo Notifications + Expo Device runtime adapter (native + web safe).
 * Kept separate from pushStore.js so pushStore can be unit-tested in plain Node.
 */
import { Platform } from "react-native";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { ANDROID_DEFAULT_CHANNEL_ID, DEFAULT_EAS_PROJECT_ID } from "./pushCore.js";

let foregroundHandlerInstalled = false;
let androidChannelPromise = null;

export function installForegroundNotificationHandler() {
  if (foregroundHandlerInstalled || Platform.OS === "web") return;
  foregroundHandlerInstalled = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

function mapPermission(res) {
  if (!res) return "undetermined";
  if (res.granted || res.status === "granted") return "granted";
  if (res.status === "denied") return "denied";
  return "undetermined";
}

export const expoPushRuntime = {
  getPlatform() {
    if (Platform.OS === "ios" || Platform.OS === "android") return Platform.OS;
    return null;
  },

  async isPhysicalDevice() {
    return !!Device.isDevice;
  },

  getProjectId() {
    return (
      Constants?.expoConfig?.extra?.eas?.projectId ||
      Constants?.easConfig?.projectId ||
      DEFAULT_EAS_PROJECT_ID
    );
  },

  getDeviceMetadata() {
    const appVersion =
      Constants?.expoConfig?.version ||
      Constants?.nativeAppVersion ||
      null;
    const deviceName = Device?.deviceName || Device?.modelName || null;
    return { appVersion, deviceName };
  },

  async setupAndroidChannel() {
    if (Platform.OS !== "android") return;
    if (!androidChannelPromise) {
      androidChannelPromise = Notifications.setNotificationChannelAsync(ANDROID_DEFAULT_CHANNEL_ID, {
        name: "RESTAMP Notifications",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#2563EB",
        sound: "default",
      }).catch((e) => {
        androidChannelPromise = null;
        throw e;
      });
    }
    return androidChannelPromise;
  },

  async getPermissionStatus() {
    const res = await Notifications.getPermissionsAsync();
    return mapPermission(res);
  },

  async requestPermission() {
    const res = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: true,
        allowSound: true,
      },
    });
    return mapPermission(res);
  },

  async getExpoPushToken(projectId) {
    const res = await Notifications.getExpoPushTokenAsync({
      projectId: projectId || DEFAULT_EAS_PROJECT_ID,
    });
    return res && typeof res.data === "string" ? res.data : null;
  },
};
