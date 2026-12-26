// Regression tests for Android APK photo persistence, URI recovery, and Retry Upload flow.
// Run with: node scripts/android-photo-retry.test.mjs  (plain node, mocked RN/Expo FS + fetch)
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stageRoleDeps, applyRoleImports, stageApiClient } from "./lib/stageRoleDeps.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const SHARED_API = join(SRC, "shared", "api");
const OWNER_API = join(SRC, "features", "owner", "api");
const OWNER_UTILS = join(SRC, "features", "owner", "utils");

const tmp = mkdtempSync(join(tmpdir(), "android-photo-retry-test-"));
stageRoleDeps(tmp);
stageApiClient(tmp);
copyFileSync(join(SHARED_API, "mappers.js"), join(tmp, "mappers.js"));
copyFileSync(join(OWNER_API, "owner.js"), join(tmp, "owner.js"));
copyFileSync(join(OWNER_UTILS, "photoUploadStorage.js"), join(tmp, "photoUploadStorage.js"));

writeFileSync(
  join(tmp, "owner.js"),
  readFileSync(join(tmp, "owner.js"), "utf8")
    .replace(/from "[^"]*client(\.js)?"/g, 'from "./client.js"')
    .replace(/from "[^"]*mappers(\.js)?"/g, 'from "./mappers.js"')
);
applyRoleImports(tmp, ["owner.js"]);

const client = await import(pathToFileURL(join(tmp, "client.js")).href);
const owner = await import(pathToFileURL(join(tmp, "owner.js")).href);
const storage = await import(pathToFileURL(join(tmp, "photoUploadStorage.js")).href);

client.setAuthToken && client.setAuthToken("owner-token-123");
owner.__setUploadRetryDelayMs && owner.__setUploadRetryDelayMs(0);

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

function makeMockAndroidFs() {
  const files = new Map();
  const docDir = "file:///data/user/0/com.restamp.app/files/";
  return {
    files,
    documentDirectory: docDir,
    async makeDirectoryAsync() {},
    async copyAsync({ from, to }) {
      const src = files.get(from);
      if (!src || !src.exists) throw new Error(`ENOENT copy source: ${from}`);
      files.set(to, { exists: true, size: src.size, headB64: src.headB64 });
    },
    async getInfoAsync(uri) {
      const entry = files.get(uri);
      return entry ? { ...entry, uri } : { exists: false, uri };
    },
    async readAsStringAsync(uri) {
      const entry = files.get(uri);
      if (!entry || !entry.exists) throw new Error(`ENOENT read source: ${uri}`);
      return entry.headB64 || "";
    },
    async deleteAsync(uri) {
      files.delete(uri);
    },
  };
}

const screenSrc = readFileSync(join(SRC, "features", "owner", "screens", "OwnerAddPropertyScreen.js"), "utf8");
const expoFsSrc = readFileSync(join(OWNER_UTILS, "expoPhotoFs.js"), "utf8");

// 1. Retry button executes handlePublishProperty and renders Retry Upload (N)
check(
  "1. Retry button wires onPress={handlePublishProperty} with Retry Upload (N) label",
  screenSrc.includes("onPress={handlePublishProperty}") &&
    screenSrc.includes("disabled={isSubmitting}") &&
    screenSrc.includes("`Retry Upload (${pendingUploadPhotos.length})`")
);

// 2 & 5 & 7. Android temporary URI persistence survives cache eviction and step navigation
{
  const mockFs = makeMockAndroidFs();
  const pickerCacheUri = "file:///data/user/0/com.restamp.app/cache/ImagePicker/tmp-abc.jpg";
  mockFs.files.set(pickerCacheUri, { exists: true, size: 245760 });

  const persisted = await storage.persistPickedPhotoUri(
    {
      uri: pickerCacheUri,
      fileName: "1000295401.jpg",
      photoId: "local-1700-1",
      mimeType: "image/jpeg",
      fileSize: 245760,
    },
    { fs: mockFs, os: "android" }
  );

  check(
    "5. Android cache ImagePicker URI copied into persistent documentDirectory storage",
    persisted.persisted === true &&
      persisted.uri.startsWith(mockFs.documentDirectory + storage.PENDING_PHOTOS_SUBDIR + "/") &&
      persisted.uri.endsWith("local-1700-1.jpg"),
    persisted
  );

  // Simulate Android evicting the temporary cache directory while navigating steps / backgrounding
  mockFs.files.delete(pickerCacheUri);
  const verifiedAfterEvict = await storage.verifyOrRecoverUploadUri(
    { uri: persisted.uri, fileName: "1000295401.jpg", photoId: "local-1700-1", fileSize: 245760 },
    { fs: mockFs, os: "android" }
  );
  check(
    "7. Durable documentDirectory copy remains accessible even after Android cache eviction",
    verifiedAfterEvict.accessible === true && verifiedAfterEvict.uri === persisted.uri && verifiedAfterEvict.size === 245760
  );

  // Content URI can also be recovered before upload
  const contentUri = "content://media/picker/0/com.android.providers.media.photopicker/media/1000295402";
  mockFs.files.set(contentUri, { exists: true, size: 120000 });
  const recoveredContent = await storage.verifyOrRecoverUploadUri(
    { uri: contentUri, fileName: "1000295402.jpg", photoId: "local-1700-2", mimeType: "image/jpeg" },
    { fs: mockFs, os: "android" }
  );
  check(
    "5b. Ephemeral content:// URI promoted into persistent documentDirectory before upload",
    recoveredContent.accessible === true &&
      recoveredContent.recovered === true &&
      recoveredContent.uri.startsWith(mockFs.documentDirectory + storage.PENDING_PHOTOS_SUBDIR + "/")
  );
}

// 6. Unavailable Android URI fails cleanly BEFORE fetch with kind='local_uri'
{
  const mockFs = makeMockAndroidFs();
  const deadUri = "file:///data/user/0/com.restamp.app/cache/ImagePicker/gone-1000295401.jpg";
  let fetchCalled = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("Should not hit fetch when local file is missing");
  };
  let caught = null;
  try {
    await owner.uploadListingPhoto(66188, {
      uri: deadUri,
      name: "1000295401.jpg",
      type: "image/jpeg",
      size: 204800,
      clientUploadId: "local-dead-1",
      verifyUri: (arg) => storage.verifyOrRecoverUploadUri({ ...arg, fileName: arg.name, photoId: arg.clientUploadId }, { fs: mockFs, os: "android" }),
    });
  } catch (e) {
    caught = e;
  } finally {
    globalThis.fetch = origFetch;
  }
  check(
    "6. Unavailable local URI throws kind='local_uri' with filename before any network call",
    caught && caught.kind === "local_uri" && caught.message.includes("1000295401.jpg") && fetchCalled === false,
    caught && { kind: caught.kind, message: caught.message, fetchCalled }
  );
}

// 2, 3, 4, 8, 9, 10, 11, 12. Full retry path: partial failure -> network failure -> successful retry -> complete
{
  const mockFs = makeMockAndroidFs();
  const uri1 = "file:///data/user/0/com.restamp.app/files/restamp-pending-photos/local-66188-1.jpg";
  const uri2 = "file:///data/user/0/com.restamp.app/files/restamp-pending-photos/local-66188-2.jpg";
  mockFs.files.set(uri1, { exists: true, size: 111000 });
  mockFs.files.set(uri2, { exists: true, size: 222000 });

  const photos = [
    { id: "local-66188-ok", url: "https://cdn.example/already-uploaded.jpg", fileName: "ok.jpg", isCover: true },
    { id: "local-66188-1", url: uri1, fileName: "1000295401.jpg", mimeType: "image/jpeg", fileSize: 111000, category: "Living Room", isCover: false },
    { id: "local-66188-2", url: uri2, fileName: "1000295402.jpg", mimeType: "image/jpeg", fileSize: 222000, category: "Bedroom", isCover: false },
  ];

  // 8. Quota exhausted after listing 66188 created still allows Retry Upload
  check(
    "8. shouldBypassSubscriptionGate allows Retry Upload when pendingListingId is set (after plan refresh/app state)",
    storage.shouldBypassSubscriptionGate({ isEditing: false, editingListingId: null, pendingListingId: 66188 }) === true &&
      storage.shouldBypassSubscriptionGate({ isEditing: false, editingListingId: null, pendingListingId: null }) === false
  );

  // 4. Only pending local photos are selected (already-uploaded https URL skipped)
  const pending = owner.pendingLocalPhotos(photos, ["local-66188-ok"]);
  check(
    "4. Successful photos are not uploaded again",
    pending.length === 2 && pending.every((p) => p.id !== "local-66188-ok")
  );

  // Simulate network failure on attempt 1, then success on attempt 2 using uploadListingPhoto + completeListingPhotos
  const calls = [];
  const origFetch = globalThis.fetch;
  let failPhoto2 = true;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    calls.push({ url: u, init });
    if (u.endsWith("/photos/complete")) {
      return new Response(JSON.stringify({ ok: true, stored: 3, expected: 3 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (u.endsWith("/owner/listings/66188/photos")) {
      const fd = init?.body;
      const key = fd && typeof fd.get === "function" ? fd.get("client_upload_id") : null;
      if (failPhoto2 && key === "local-66188-2") {
        throw new TypeError("Network request failed");
      }
      return new Response(
        JSON.stringify({ id: key === "local-66188-1" ? 901 : 902, url: `https://cdn.example/${key}.jpg`, category: "Living Room" }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected URL ${u}`);
  };

  try {
    // Retry 1: photo 1 succeeds, photo 2 hits transient offline error -> completion NOT called
    const retry1Errors = [];
    const retry1Ok = [];
    for (const p of pending) {
      try {
        await owner.uploadListingPhoto(66188, {
          uri: p.url,
          name: p.fileName,
          type: p.mimeType,
          size: p.fileSize,
          category: p.category,
          clientUploadId: p.id,
          retryDiagnostics: true,
        });
        retry1Ok.push(p.id);
      } catch (e) {
        retry1Errors.push({ id: p.id, kind: e.kind });
      }
    }
    const nextFailedAfterRetry1 = storage.reconcileFailedIdsAfterRetry(
      ["local-66188-1", "local-66188-2"],
      photos,
      retry1Ok,
      retry1Errors.map((e) => e.id)
    );
    check(
      "3 & 9 & 12. Partial retry updates failed ids cleanly and does NOT call /photos/complete yet",
      JSON.stringify(retry1Ok) === '["local-66188-1"]' &&
        JSON.stringify(nextFailedAfterRetry1) === '["local-66188-2"]' &&
        !calls.some((c) => c.url.endsWith("/photos/complete"))
    );

    // Retry 2: only remaining photo 2 retried with same idempotency key -> then /photos/complete called
    failPhoto2 = false;
    const pending2 = owner.pendingLocalPhotos(
      photos.map((p) => (p.id === "local-66188-1" ? { ...p, url: "https://cdn.example/local-66188-1.jpg" } : p)),
      ["local-66188-ok", ...retry1Ok]
    );
    check("2. Second retry queues only the 1 remaining failed photo", pending2.length === 1 && pending2[0].id === "local-66188-2");
    await owner.uploadListingPhoto(66188, {
      uri: pending2[0].url,
      name: pending2[0].fileName,
      type: pending2[0].mimeType,
      size: pending2[0].fileSize,
      category: pending2[0].category,
      clientUploadId: pending2[0].id,
      retryDiagnostics: true,
    });
    const comp = await owner.completeListingPhotos(66188, { retryDiagnostics: true });
    const uploadKeys = calls
      .filter((c) => c.url.endsWith("/owner/listings/66188/photos"))
      .map((c) => c.init.body.get("client_upload_id"));
    check(
      "9 & 10 & 11 & 12. Second retry succeeds, preserves same client_upload_id key, creates no duplicate listing, and calls /photos/complete",
      uploadKeys.filter((k) => k === "local-66188-2").length >= 2 &&
        calls.some((c) => c.url.endsWith("/owner/listings/66188/photos/complete")) &&
        !calls.some((c) => c.url.endsWith("/owner/listings")) &&
        comp?.stored === 3,
      { uploadKeys, comp }
    );
  } finally {
    globalThis.fetch = origFetch;
  }
}

// 14. Automatic transient retry + 413/422 non-retryable + MIME/size checks + safe diagnostics
{
  // 14a. image/jpg normalizes to image/jpeg; HEIC rejected; >1 MB rejected (1 MB exact allowed)
  const jpgNorm = owner.normalizeUploadFile({ name: "photo.jpg", type: "image/jpg", size: 500000 });
  check("14a-1. image/jpg normalizes to image/jpeg", jpgNorm.type === "image/jpeg" && jpgNorm.name === "photo.jpg", jpgNorm);

  let heicErr = null;
  try {
    owner.normalizeUploadFile({ name: "IMG_1.HEIC", type: "image/heic", size: 500000 });
  } catch (e) {
    heicErr = e;
  }
  check("14a-2. HEIC image rejected cleanly", Boolean(heicErr && /HEIC|Unsupported/i.test(heicErr.message)));

  const exact1Mb = owner.normalizeUploadFile({ name: "exact.jpg", type: "image/jpeg", size: 1024 * 1024 });
  check("14a-3a. exact 1 MB image accepted locally", exact1Mb.type === "image/jpeg" && exact1Mb.name === "exact.jpg");

  let bigErr = null;
  try {
    owner.normalizeUploadFile({ name: "huge.jpg", type: "image/jpeg", size: 1024 * 1024 + 1 });
  } catch (e) {
    bigErr = e;
  }
  check("14a-3. >1 MB image rejected locally", Boolean(bigErr && /1 MB/i.test(bigErr.message)));

  // 14b. Transient 503 recovers automatically using same client_upload_id
  const origFetch = globalThis.fetch;
  const origWarn = console.warn;
  const warnLogs = [];
  console.warn = (...args) => warnLogs.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
  let attemptCount = 0;
  globalThis.fetch = async (url, init) => {
    attemptCount += 1;
    if (attemptCount === 1) {
      return new Response("Bad Gateway", { status: 502 });
    }
    return new Response(
      JSON.stringify({ id: 999, url: "https://api.restamp.in/media/66188/recovered.jpg", replayed: false }),
      { status: 201, headers: { "Content-Type": "application/json" } }
    );
  };
  try {
    const ok = await owner.uploadListingPhoto(66188, {
      uri: "file:///data/user/0/com.restamp.app/files/restamp-pending-photos/auto-1.jpg",
      name: "auto-1.jpg",
      type: "image/jpeg",
      size: 200000,
      category: "Living Room",
      clientUploadId: "local-auto-1",
    });
    const combinedLogs = warnLogs.join("\n");
    check(
      "14b. Transient 502 auto-retried & recovered with diagnostic log (no auth token leaked)",
      attemptCount === 2 &&
        ok.url === "https://api.restamp.in/media/66188/recovered.jpg" &&
        combinedLogs.includes("66188") &&
        combinedLogs.includes("/owner/listings/66188/photos") &&
        combinedLogs.includes("auto-1.jpg") &&
        !combinedLogs.includes("owner-token-123"),
      { attemptCount, combinedLogs }
    );
  } finally {
    console.warn = origWarn;
    globalThis.fetch = origFetch;
  }

  // 14c. Non-retryable 413 fails immediately without retry and preserves clear message
  const origFetch413 = globalThis.fetch;
  let count413 = 0;
  globalThis.fetch = async () => {
    count413 += 1;
    return new Response("<html>413 Request Entity Too Large</html>", { status: 413 });
  };
  let err413 = null;
  try {
    await owner.uploadListingPhoto(66188, {
      uri: "file:///data/user/0/com.restamp.app/files/restamp-pending-photos/big-413.jpg",
      name: "big-413.jpg",
      type: "image/jpeg",
      size: 500000,
      clientUploadId: "local-413-1",
    });
  } catch (e) {
    err413 = e;
  } finally {
    globalThis.fetch = origFetch413;
  }
  check(
    "14c. HTTP 413 is not retried and surfaces readable size-limit error",
    count413 === 1 && err413 && err413.status === 413 && /upload size limit/i.test(err413.message),
    { count413, err413 }
  );
}

// 13. Web upload behavior preserved (persistPickedPhotoUri no-ops on web; toUploadableFile converts blob: to File)
{
  const webPersist = await storage.persistPickedPhotoUri(
    { uri: "blob:https://restamp.in/123", fileName: "web.jpg", photoId: "local-web-1" },
    { fs: null, os: "web" }
  );
  check("13a. Web blob URI is untouched by native persistence", webPersist.persisted === false && webPersist.uri === "blob:https://restamp.in/123");

  const origFetch = globalThis.fetch;
  const origFile = globalThis.File;
  globalThis.File = class FakeFile {
    constructor(parts, name, opts) {
      this.name = name;
      this.type = opts?.type;
      this.size = 512;
    }
  };
  globalThis.fetch = async () => ({
    blob: async () => new Blob([new Uint8Array(512)], { type: "image/jpeg" }),
  });
  try {
    const webFile = await owner.toUploadableFile({ uri: "blob:https://restamp.in/123", name: "web.jpg", type: "image/jpeg" });
    check("13b. Web toUploadableFile still constructs a real File from blob:", webFile instanceof globalThis.File && webFile.name === "web.jpg");
  } finally {
    globalThis.fetch = origFetch;
    globalThis.File = origFile;
  }
}

// 15. Android expo-image-picker magic-byte alignment + multipart FormData contract
{
  const mockFs = makeMockAndroidFs();
  const jpegB64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]).toString("base64");
  const pngB64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]).toString("base64");
  const webpB64 = Buffer.from("RIFF\x24\x00\x00\x00WEBPVP8 ", "latin1").toString("base64");
  const realHeicB64 = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]).toString("base64");

  // 15a. Android .webp file containing JPEG bytes (BitmapCompressFormat bug) -> re-aligned to .jpg + image/jpeg
  const webpCacheUri = "file:///data/user/0/com.restamp.app/cache/ImagePicker/broken.webp";
  mockFs.files.set(webpCacheUri, { exists: true, size: 320000, headB64: jpegB64 });
  const webpPersisted = await storage.persistPickedPhotoUri(
    { uri: webpCacheUri, fileName: "gallery-shot.webp", photoId: "local-webp-jpeg-1", mimeType: "image/webp", fileSize: 320000 },
    { fs: mockFs, os: "android" }
  );
  const webpVerified = await storage.verifyOrRecoverUploadUri(
    { uri: webpPersisted.uri, fileName: "gallery-shot.webp", photoId: "local-webp-jpeg-1", mimeType: "image/webp", fileSize: 320000 },
    { fs: mockFs, os: "android" }
  );
  check(
    "15a. Android .webp containing JPEG bytes aligned to .jpg / image/jpeg (prevents 422)",
    webpPersisted.uri.endsWith("local-webp-jpeg-1.jpg") &&
      webpVerified.fileName === "gallery-shot.jpg" &&
      webpVerified.mimeType === "image/jpeg",
    { webpPersisted, webpVerified }
  );

  // 15b. Android .heic gallery item transcoded to JPEG bytes by ImagePicker -> accepted as .jpg + image/jpeg
  const heicTranscodedUri = "file:///data/user/0/com.restamp.app/cache/ImagePicker/conv.jpeg";
  mockFs.files.set(heicTranscodedUri, { exists: true, size: 410000, headB64: jpegB64 });
  const heicAligned = await storage.alignPhotoMetadataWithFileContent(
    { uri: heicTranscodedUri, fileName: "IMG_2026.heic", mimeType: "image/heic" },
    { fs: mockFs, os: "android" }
  );
  const heicNorm = owner.normalizeUploadFile({ uri: heicTranscodedUri, name: heicAligned.fileName, type: heicAligned.mimeType, size: 410000 });
  check(
    "15b. Android HEIC-transcoded-to-JPEG aligned to IMG_2026.jpg / image/jpeg",
    heicNorm.name === "IMG_2026.jpg" && heicNorm.type === "image/jpeg",
    { heicAligned, heicNorm }
  );

  // 15c. Genuine raw HEIC bytes still rejected cleanly
  const rawHeicUri = "file:///data/user/0/com.restamp.app/cache/ImagePicker/raw.heic";
  mockFs.files.set(rawHeicUri, { exists: true, size: 410000, headB64: realHeicB64 });
  const rawHeicAligned = await storage.alignPhotoMetadataWithFileContent(
    { uri: rawHeicUri, fileName: "RAW_2026.heic", mimeType: "image/heic" },
    { fs: mockFs, os: "android" }
  );
  let rawHeicRejected = false;
  try {
    owner.normalizeUploadFile({ uri: rawHeicUri, name: rawHeicAligned.fileName, type: rawHeicAligned.mimeType, size: 410000 });
  } catch {
    rawHeicRejected = true;
  }
  check(
    "15c. Genuine unconverted HEIC bytes remain rejected",
    rawHeicAligned.changed === false && rawHeicRejected === true,
    rawHeicAligned
  );

  // 15d. True PNG and WebP bytes preserve exact formats
  const detPng = storage.detectImageMimeFromBase64(pngB64);
  const detWebp = storage.detectImageMimeFromBase64(webpB64);
  check(
    "15d. Magic-byte sniffer recognizes real PNG and WebP",
    detPng?.mimeType === "image/png" && detPng?.ext === ".png" &&
      detWebp?.mimeType === "image/webp" && detWebp?.ext === ".webp",
    { detPng, detWebp }
  );

  // 15e. Multipart upload sends exact RN FormData contract + auth without overriding Content-Type boundary
  const origFetchMp = globalThis.fetch;
  const origFormData = globalThis.FormData;
  globalThis.FormData = class RNFormDataStub {
    constructor() { this._parts = []; }
    append(k, v) { this._parts.push([k, v]); }
    get(k) { const hit = this._parts.find(([key]) => key === k); return hit ? hit[1] : undefined; }
  };
  let sentHeaders = null;
  let sentForm = null;
  let sentUrl = null;
  globalThis.fetch = async (url, init) => {
    sentUrl = url;
    sentHeaders = init.headers;
    sentForm = init.body;
    return new Response(
      JSON.stringify({ id: 501, url: "/media/66188/shot.jpg", replayed: false }),
      { status: 201, headers: { "Content-Type": "application/json" } }
    );
  };
  try {
    await owner.uploadListingPhoto(66188, {
      uri: webpVerified.uri,
      name: webpVerified.fileName,
      type: webpVerified.mimeType,
      size: webpVerified.size,
      category: "Exterior",
      clientUploadId: "local-webp-jpeg-1",
    });
    const partFile = sentForm && sentForm.get("file");
    const hasExplicitContentType = sentHeaders && Object.keys(sentHeaders).some((k) => k.toLowerCase() === "content-type");
    check(
      "15e. Android upload sends RN {uri,name,type}, category, client_upload_id, Bearer auth, and omits Content-Type",
      sentUrl.endsWith("/owner/listings/66188/photos") &&
        sentHeaders?.Authorization === "Bearer owner-token-123" &&
        sentHeaders?.Accept === "application/json" &&
        !hasExplicitContentType &&
        partFile?.uri === webpVerified.uri &&
        partFile?.name === "gallery-shot.jpg" &&
        partFile?.type === "image/jpeg" &&
        sentForm.get("category") === "Exterior" &&
        sentForm.get("client_upload_id") === "local-webp-jpeg-1",
      { sentUrl, sentHeaders, partFile }
    );
  } finally {
    globalThis.fetch = origFetchMp;
    globalThis.FormData = origFormData;
  }
}

// Check diagnostic tags and screen wiring
const requiredTags = [
  "Button pressed",
  "Listing ID",
  "Failed photo count",
  "Failed photo metadata",
  "Original image URI",
  "URI accessibility check",
  "FormData prepared",
  "Upload request starting",
  "Upload response",
  "Completion request",
  "Completion response",
  "Final result",
  "[PHOTO_RETRY] LOCAL ERROR",
];
const combinedSrc = `${screenSrc}\n${readFileSync(join(OWNER_API, "owner.js"), "utf8")}\n${readFileSync(join(OWNER_UTILS, "photoUploadStorage.js"), "utf8")}`;
check(
  "Diag. All [PHOTO_RETRY] diagnostic log labels present and expoPhotoFs uses expo-file-system/legacy",
  requiredTags.every((t) => combinedSrc.includes(t)) && expoFsSrc.includes("expo-file-system/legacy")
);

if (failures > 0) {
  console.log(`\n${failures} FAILURE(S)`);
  process.exit(1);
}
console.log("\nall Android photo persistence & retry tests passed");
