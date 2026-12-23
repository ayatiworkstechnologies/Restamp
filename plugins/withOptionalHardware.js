const { withAndroidManifest } = require("expo/config-plugins");

/**
 * CAMERA, RECORD_AUDIO and location permissions make Google Play treat the
 * matching hardware as required and hide the app from devices without it.
 * None of it is needed to use the app, so declare it all optional.
 */
const OPTIONAL_FEATURES = [
  "android.hardware.camera",
  "android.hardware.camera.autofocus",
  "android.hardware.microphone",
  "android.hardware.location",
  "android.hardware.location.gps",
  "android.hardware.location.network",
  "android.hardware.screen.portrait",
];

module.exports = function withOptionalHardware(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const others = (manifest["uses-feature"] || []).filter(
      (f) => !OPTIONAL_FEATURES.includes(f.$?.["android:name"])
    );
    manifest["uses-feature"] = [
      ...others,
      ...OPTIONAL_FEATURES.map((name) => ({
        $: { "android:name": name, "android:required": "false" },
      })),
    ];
    return cfg;
  });
};
