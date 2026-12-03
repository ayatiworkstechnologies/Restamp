const { withAndroidManifest } = require("expo/config-plugins");

/**
 * Enables Android cleartext HTTP traffic ONLY when the build's resolved
 * EXPO_PUBLIC_API_BASE_URL explicitly uses plain `http://` (e.g. local LAN
 * testing in preview-device APKs). Production HTTPS builds stay strict by default.
 */
module.exports = function withLocalHttpCleartext(config) {
  const apiUrl = String(process.env.EXPO_PUBLIC_API_BASE_URL || "")
    .trim()
    .toLowerCase();
  if (!apiUrl.startsWith("http://")) {
    return config;
  }
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults?.manifest?.application?.[0];
    if (app && app.$) {
      app.$["android:usesCleartextTraffic"] = "true";
    }
    return cfg;
  });
};
