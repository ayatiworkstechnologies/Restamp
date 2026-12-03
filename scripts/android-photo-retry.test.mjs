// Regression tests for Android APK photo persistence, URI recovery, and Retry Upload flow.
// Run with: node scripts/android-photo-retry.test.mjs  (plain node, mocked RN/Expo FS + fetch)
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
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

const client = await import(join(tmp, "client.js"));
const owner = await import(join(tmp, "owner.js"));
const storage = await import(join(tmp, "photoUploadStorage.js"));

client.setAuthToken && client.setAuthToken("owner-token-123");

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
      files.set(to, { exists: true, size: src.size });
    },
    async getInfoAsync(uri) {
      const entry = files.get(uri);
      return entry ? { ...entry, uri } : { exists: false, uri };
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
      uploadKeys.filter((k) => k === "local-66188-2").length === 2 &&
        calls.some((c) => c.url.endsWith("/owner/listings/66188/photos/complete")) &&
        !calls.some((c) => c.url.endsWith("/owner/listings")) &&
        comp?.stored === 3,
      { uploadKeys, comp }
    );
  } finally {
    globalThis.fetch = origFetch;
  }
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
