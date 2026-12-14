// Regression tests for centralized API URL config (src/config/api.js) & shared client.
// Run with: node scripts/api-url.test.mjs  (plain node, no deps)
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "src");
const readFile = (rel) => readFileSync(join(ROOT, rel), "utf8");

async function loadModules(envBaseUrl, devFlag = undefined, appEnv = undefined) {
  const tmp = mkdtempSync(join(tmpdir(), "api-url-test-"));
  cpSync(SRC, join(tmp, "src"), { recursive: true });
  writeFileSync(join(tmp, "package.json"), '{"type":"module"}');

  const hadBase = Object.prototype.hasOwnProperty.call(process.env, "EXPO_PUBLIC_API_BASE_URL");
  const prevBase = process.env.EXPO_PUBLIC_API_BASE_URL;
  const hadAppEnv = Object.prototype.hasOwnProperty.call(process.env, "EXPO_PUBLIC_APP_ENV");
  const prevAppEnv = process.env.EXPO_PUBLIC_APP_ENV;
  const hadDevGlobal = Object.prototype.hasOwnProperty.call(globalThis, "__DEV__");
  const prevDevGlobal = globalThis.__DEV__;

  if (envBaseUrl === undefined) delete process.env.EXPO_PUBLIC_API_BASE_URL;
  else process.env.EXPO_PUBLIC_API_BASE_URL = envBaseUrl;

  if (appEnv === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
  else process.env.EXPO_PUBLIC_APP_ENV = appEnv;

  if (devFlag === undefined) delete globalThis.__DEV__;
  else globalThis.__DEV__ = devFlag;

  const errors = [];
  const warns = [];
  const origError = console.error;
  const origWarn = console.warn;
  console.error = (...args) => errors.push(args.join(" "));
  console.warn = (...args) => warns.push(args.join(" "));
  let apiCfg;
  let client;
  let chat;
  let payments;
  try {
    const q = `?t=${Date.now()}-${Math.random()}`;
    apiCfg = await import(pathToFileURL(join(tmp, "src/config/api.js")).href + q);
    client = await import(pathToFileURL(join(tmp, "src/shared/api/client.js")).href + q);
    chat = await import(pathToFileURL(join(tmp, "src/features/reva/services/chatService.js")).href + q);
    payments = await import(pathToFileURL(join(tmp, "src/shared/api/payments.js")).href + q);
  } finally {
    console.error = origError;
    console.warn = origWarn;
    if (hadBase) process.env.EXPO_PUBLIC_API_BASE_URL = prevBase;
    else delete process.env.EXPO_PUBLIC_API_BASE_URL;
    if (hadAppEnv) process.env.EXPO_PUBLIC_APP_ENV = prevAppEnv;
    else delete process.env.EXPO_PUBLIC_APP_ENV;
    if (hadDevGlobal) globalThis.__DEV__ = prevDevGlobal;
    else delete globalThis.__DEV__;
  }
  return { apiCfg, client, chat, payments, errors, warns };
}

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

// 1. Resolution & validation behavior
const { apiCfg } = await loadModules(undefined, undefined);
const {
  resolveApiBaseUrl,
  resolveApiConfig,
  validateApiConfig,
  isLocalHostUrl,
  isPrivateLanHost,
  isPrivateLanUrl,
  isProductionSafeUrl,
  buildApiUrl,
  resolveMediaUrl,
} = apiCfg;

check(
  "C1 production trims trailing slashes and accepts valid HTTPS URL",
  resolveApiBaseUrl({ envUrl: "https://api.restamp.in///", isDev: false }) === "https://api.restamp.in"
);
check(
  "C2 production rejects missing env URL without falling back to a hardcoded URL",
  resolveApiConfig({ envUrl: "", isDev: false }).valid === false &&
    resolveApiBaseUrl({ envUrl: "", isDev: false }) === ""
);
check(
  "C3 production rejects localhost, private LAN IP, and plain http:// URLs",
  resolveApiBaseUrl({ envUrl: "http://127.0.0.1:8000", isDev: false }) === "" &&
    resolveApiBaseUrl({ envUrl: "https://localhost:8000", isDev: false }) === "" &&
    resolveApiBaseUrl({ envUrl: "http://192.168.1.10:8020", isDev: false }) === "" &&
    resolveApiBaseUrl({ envUrl: "https://192.168.1.10:8020", isDev: false }) === "" &&
    resolveApiBaseUrl({ envUrl: "http://api.restamp.in", isDev: false }) === ""
);
check(
  "D1 dev accepts configured local IP/port and loopback while trimming trailing slashes",
  resolveApiBaseUrl({ envUrl: "http://192.168.1.10:8020///", isDev: true }) === "http://192.168.1.10:8020" &&
    resolveApiBaseUrl({ envUrl: "http://127.0.0.1:8000/", isDev: true }) === "http://127.0.0.1:8000" &&
    resolveApiBaseUrl({ envUrl: "https://staging.example.com/", isDev: true }) === "https://staging.example.com"
);
check(
  "V1 validateApiConfig fails on missing, malformed, or unsafe prod URLs",
  validateApiConfig({ envUrl: "", isDev: true }).valid === false &&
    validateApiConfig({ envUrl: "not-a-url", isDev: true }).valid === false &&
    validateApiConfig({ envUrl: "ftp://api.restamp.in", isDev: true }).valid === false &&
    validateApiConfig({ envUrl: "http://192.168.1.10:8020", isDev: false }).valid === false &&
    validateApiConfig({ envUrl: "https://api.restamp.in", isDev: false }).valid === true &&
    validateApiConfig({ envUrl: "http://192.168.1.10:8020", isDev: true }).valid === true
);

check(
  "L1 URL predicates accurately classify loopback, private LAN, and production HTTPS",
  isLocalHostUrl("http://localhost:8000") === true &&
    isLocalHostUrl("http://127.0.0.1:8000") === true &&
    isPrivateLanHost("192.168.1.10") === true &&
    isPrivateLanHost("10.0.0.5") === true &&
    isPrivateLanUrl("http://172.16.0.1:8000") === true &&
    isProductionSafeUrl("https://api.restamp.in") === true &&
    isProductionSafeUrl("http://192.168.1.10:8020") === false
);

// 2. Endpoint & media URL construction
check(
  "B1 buildApiUrl prevents duplicate/missing slashes and formats query params",
  buildApiUrl("health", {}, "http://192.168.1.10:8020/") === "http://192.168.1.10:8020/health" &&
    buildApiUrl("///owner/listings", { page: 2, q: "adyar" }, "https://api.restamp.in///") ===
      "https://api.restamp.in/owner/listings?page=2&q=adyar"
);
let threwUnconfigured = false;
try {
  buildApiUrl("/health", {}, "");
} catch {
  threwUnconfigured = true;
}
check("B2 buildApiUrl fails closed when API base URL is unconfigured", threwUnconfigured);
check(
  "M1 resolveMediaUrl preserves external HTTPS media URLs and resolves relative /media paths via base URL",
  resolveMediaUrl("https://api.restamp.in/media/1/abc.jpg", "https://api.restamp.in") ===
    "https://api.restamp.in/media/1/abc.jpg" &&
    resolveMediaUrl("/media/1/abc.jpg", "http://192.168.1.10:8020/") ===
      "http://192.168.1.10:8020/media/1/abc.jpg" &&
    resolveMediaUrl("https://seed.local/a.jpg", "https://api.restamp.in") === null
);

// 3. End-to-end environment switching via EXPO_PUBLIC_API_BASE_URL only
const lanMod = await loadModules("http://192.168.1.10:8020/", true);
const prodMod = await loadModules("https://api.restamp.in/", false);
check(
  "E1 switching EXPO_PUBLIC_API_BASE_URL switches client, Reva chat/transcribe, and payments identically",
  lanMod.client.API_BASE_URL === "http://192.168.1.10:8020" &&
    lanMod.chat.getResolvedChatUrl() === "http://192.168.1.10:8020/chat" &&
    lanMod.chat.getResolvedTranscribeUrl() === "http://192.168.1.10:8020/transcribe" &&
    prodMod.client.API_BASE_URL === "https://api.restamp.in" &&
    prodMod.chat.getResolvedChatUrl() === "https://api.restamp.in/chat" &&
    prodMod.chat.getResolvedTranscribeUrl() === "https://api.restamp.in/transcribe" &&
    prodMod.payments.isDealerTestPurchaseEnabled() === false
);

// 4. Verify live HTTP requests (auth headers + multipart upload) route through centralized URL
const seenRequests = [];
globalThis.fetch = async (url, opts = {}) => {
  seenRequests.push({ url: String(url), method: opts.method || "GET", headers: opts.headers || {} });
  return {
    ok: true,
    status: 200,
    json: async () => ({ ok: true }),
  };
};
lanMod.client.setAuthToken("jwt-test-123");
await lanMod.client.apiGetAuth("/owner/listings", { page: 1 });
await lanMod.client.apiUploadAuth("/owner/listings/5/photos", new FormData());
await lanMod.chat.sendRevaChat({ question: "Apartments in Adyar", accessToken: "jwt-test-123" });
check(
  "E2 authenticated GET, multipart upload, and Reva chat all hit EXPO_PUBLIC_API_BASE_URL with auth header preserved",
  seenRequests.length === 3 &&
    seenRequests[0].url === "http://192.168.1.10:8020/owner/listings?page=1" &&
    seenRequests[0].headers.Authorization === "Bearer jwt-test-123" &&
    seenRequests[1].url === "http://192.168.1.10:8020/owner/listings/5/photos" &&
    seenRequests[1].headers.Authorization === "Bearer jwt-test-123" &&
    !seenRequests[1].headers["Content-Type"] &&
    seenRequests[2].url === "http://192.168.1.10:8020/chat",
  seenRequests
);

// 5. Verify no hardcoded backend URLs or old env vars remain in app source
const configSrc = readFile("src/config/api.js");
const clientSrc = readFile("src/shared/api/client.js");
const chatSrc = readFile("src/features/reva/services/chatService.js");
const appSrc = readFile("App.js");
const cleartextPluginSrc = readFile("plugins/withLocalHttpCleartext.js");
const combinedSrc = `${configSrc}\n${clientSrc}\n${chatSrc}\n${appSrc}\n${cleartextPluginSrc}`;
check(
  "H1 zero hardcoded RESTAMP backend URLs or secondary backend env vars remain in app & plugin code",
  !/https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|api\.restamp\.in|[^"'\s]*onrender\.com)/.test(combinedSrc) &&
    !combinedSrc.includes("EXPO_PUBLIC_API_URL") &&
    !combinedSrc.includes("EXPO_PUBLIC_DEVICE_API_URL") &&
    !combinedSrc.includes("EXPO_PUBLIC_BACKEND_PORT") &&
    !combinedSrc.includes("EXPO_PUBLIC_CHAT_API_URL") &&
    cleartextPluginSrc.includes("EXPO_PUBLIC_API_BASE_URL")
);

// 6. Preview APK (__DEV__ === false + EXPO_PUBLIC_APP_ENV=preview) allows private LAN HTTP while production stays strictly HTTPS
const previewMod = await loadModules("http://192.168.1.182:8000/", false, "preview");
const prodExplicitMod = await loadModules("http://192.168.1.182:8000/", false, "production");
const easJson = JSON.parse(readFile("eas.json"));
check(
  "P1 preview release APK accepts configured LAN HTTP URL and rejects non-LAN plain HTTP",
  previewMod.apiCfg.API_BASE_URL === "http://192.168.1.182:8000" &&
    previewMod.apiCfg.API_CONFIG.source === "env-preview" &&
    previewMod.apiCfg.API_CONFIG.isPreview === true &&
    previewMod.apiCfg.API_CONFIG.isProduction === false &&
    resolveApiBaseUrl({ envUrl: "http://api.restamp.in", isDev: false, appEnv: "preview" }) === ""
);
check(
  "P2 production rejects LAN HTTP even with explicit appEnv='production'",
  prodExplicitMod.apiCfg.API_BASE_URL === "" &&
    prodExplicitMod.apiCfg.API_CONFIG.valid === false &&
    prodExplicitMod.apiCfg.API_CONFIG.isProduction === true
);
check(
  "P3 eas.json tags preview/preview-device as preview and production as production",
  easJson.build?.["preview-device"]?.env?.EXPO_PUBLIC_APP_ENV === "preview" &&
    easJson.build?.preview?.env?.EXPO_PUBLIC_APP_ENV === "preview" &&
    easJson.build?.production?.env?.EXPO_PUBLIC_APP_ENV === "production" &&
    easJson.build?.production?.env?.EXPO_PUBLIC_API_BASE_URL === "https://api.restamp.in" &&
    easJson.build?.["production-apk"]?.extends === "production"
);

// 7. Release-build config guard in app.config.js fails fast on localhost / private LAN / HTTP URLs
const { createRequire } = await import("node:module");
const require = createRequire(import.meta.url);
const appConfigFn = require(join(ROOT, "app.config.js"));
function evalAppConfig(envOverrides) {
  const keys = ["EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_APP_ENV", "EAS_BUILD_PROFILE", "NODE_ENV"];
  const prev = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) {
    if (envOverrides[k] === undefined) delete process.env[k];
    else process.env[k] = envOverrides[k];
  }
  try {
    return appConfigFn({ config: { plugins: [] } });
  } finally {
    for (const k of keys) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
}
const rejectsReleaseUrl = (url, extra = {}) => {
  try {
    evalAppConfig({
      EXPO_PUBLIC_APP_ENV: "production",
      EAS_BUILD_PROFILE: "production",
      EXPO_PUBLIC_API_BASE_URL: url,
      ...extra,
    });
    return false;
  } catch (err) {
    return /Release build aborted/i.test(String(err?.message || ""));
  }
};
check(
  "P4 app.config.js rejects missing, HTTP, localhost, and private LAN API URLs in release builds",
  rejectsReleaseUrl("") &&
    rejectsReleaseUrl("http://api.restamp.in") &&
    rejectsReleaseUrl("https://localhost:8000") &&
    rejectsReleaseUrl("http://127.0.0.1:8000") &&
    rejectsReleaseUrl("http://10.0.2.2:8000") &&
    rejectsReleaseUrl("https://192.168.1.10:8020") &&
    rejectsReleaseUrl("https://172.16.0.5:8000") &&
    Boolean(
      evalAppConfig({
        EXPO_PUBLIC_APP_ENV: "production",
        EAS_BUILD_PROFILE: "production-apk",
        EXPO_PUBLIC_API_BASE_URL: "https://api.restamp.in",
      })
    )
);

console.log(failures ? `\n${failures} failure(s)` : "\nall centralized api-url checks passed");
process.exit(failures ? 1 : 0);
