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

module.exports = ({ config }) => {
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

  return { ...config, plugins };
};
