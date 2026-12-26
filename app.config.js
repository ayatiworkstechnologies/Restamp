/**
 * Dynamic Expo config layered over app.json.
 * Google Maps keys are supplied through build environment variables.
 *
 * Android release builds keep R8 (the SDK 58 template default) and add two
 * keep rules. react-native-maps pulls in androidx.work:work-runtime 2.9.1,
 * which brings androidx.room 2.5.0. Under R8 full mode their consumer rules
 * keep the WorkDatabase_Impl and InputMerger classes but not their no-arg
 * constructors, and WorkManager creates those classes by reflection. The
 * 2026-11-30 preview APK had no constructor on WorkDatabase_Impl, so
 * WorkManagerInitializer crashed at startup ("Failed to create an instance
 * of class androidx.work.impl.WorkDatabase"). These rules are the ones that
 * Room 2.7+ and WorkManager 2.10+ ship upstream.
 */
const WORKMANAGER_R8_RULES = [
  "# Room/WorkManager: keep no-arg constructors used via reflection (upstream Room 2.7+, WorkManager 2.10+ rules)",
  "-keep class * extends androidx.room.RoomDatabase { void <init>(); }",
  "-keepclassmembers class * extends androidx.work.InputMerger { void <init>(); }",
].join("\n");

function isPrivateOrLocalReleaseHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local")
  ) {
    return true;
  }
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
  if (m172) {
    const second = Number(m172[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

function assertReleaseBuildApiUrl() {
  const appEnv = String(process.env.EXPO_PUBLIC_APP_ENV || "").trim().toLowerCase();
  const easProfile = String(process.env.EAS_BUILD_PROFILE || "").trim().toLowerCase();
  const isPreviewOrDevProfile =
    appEnv === "preview" ||
    appEnv === "development" ||
    easProfile === "preview" ||
    easProfile === "preview-device" ||
    easProfile === "development";
  const isReleaseBuild =
    !isPreviewOrDevProfile &&
    (appEnv === "production" ||
      easProfile === "production" ||
      easProfile === "production-apk" ||
      process.env.NODE_ENV === "production");

  if (!isReleaseBuild) return;

  const rawUrl = String(process.env.EXPO_PUBLIC_API_BASE_URL || "").trim();
  if (!rawUrl) {
    throw new Error(
      "[RESTAMP] Release build aborted: EXPO_PUBLIC_API_BASE_URL is required and must be https://api.restamp.in."
    );
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(
      `[RESTAMP] Release build aborted: invalid EXPO_PUBLIC_API_BASE_URL "${rawUrl}".`
    );
  }
  if (parsed.protocol !== "https:" || isPrivateOrLocalReleaseHost(parsed.hostname)) {
    throw new Error(
      `[RESTAMP] Release build aborted: EXPO_PUBLIC_API_BASE_URL ("${rawUrl}") must use HTTPS and never localhost or a private address.`
    );
  }
}

module.exports = ({ config }) => {
  assertReleaseBuildApiUrl();
  const androidKey = (process.env.GOOGLE_MAPS_ANDROID_API_KEY || "").trim();
  const iosKey = (process.env.GOOGLE_MAPS_IOS_API_KEY || "").trim();

  const mapsPluginOptions = {};
  if (androidKey) mapsPluginOptions.androidGoogleMapsApiKey = androidKey;
  if (iosKey) mapsPluginOptions.iosGoogleMapsApiKey = iosKey;

  const plugins = (config.plugins || []).filter(
    (p) =>
      p !== "react-native-maps" &&
      !(Array.isArray(p) && p[0] === "react-native-maps") &&
      p !== "expo-build-properties" &&
      !(Array.isArray(p) && p[0] === "expo-build-properties")
  );

  plugins.push([
    "expo-build-properties",
    {
      android: {
        enableMinifyInReleaseBuilds: true,
        extraProguardRules: WORKMANAGER_R8_RULES,
      },
    }
  ]);

  plugins.push(["react-native-maps", mapsPluginOptions]);

  return {
    ...config,
    android: {
      ...(config.android || {}),
      versionCode: 3,
    },
    plugins,
  };
};
