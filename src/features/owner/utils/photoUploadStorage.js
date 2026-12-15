/**
 * Framework-free photo upload persistence, URI accessibility verification,
 * and [PHOTO_RETRY] diagnostic helpers for Add / Edit Property.
 *
 * All native filesystem calls are injected via `fs` (from expoPhotoFs.js in
 * app runtime, or mocks in Node regression tests) so unit tests run directly
 * without React Native or Expo runtime dependencies.
 */

export const PENDING_PHOTOS_SUBDIR = "restamp-pending-photos";

/** Log structured [PHOTO_RETRY] diagnostics without leaking auth tokens or PII. */
export function retryLog(stage, details) {
  const prefix = `[PHOTO_RETRY] ${stage}`;
  if (details === undefined) {
    console.log(prefix);
    return;
  }
  console.log(prefix, details);
}

/** Log local pre-network errors under [PHOTO_RETRY] LOCAL ERROR. */
export function retryLocalError(stage, errorOrMessage, extra = {}) {
  const message =
    typeof errorOrMessage === "string"
      ? errorOrMessage
      : errorOrMessage?.message || "Unknown local upload error";
  const kind = (errorOrMessage && errorOrMessage.kind) || extra.kind || "local_error";
  console.warn("[PHOTO_RETRY] LOCAL ERROR", { stage, kind, message, ...extra });
}

/** Sanitize a URI for console diagnostics (never prints tokens or full user paths). */
export function describePhotoUri(uri) {
  if (typeof uri !== "string" || !uri) return "<empty>";
  const idx = uri.indexOf(":");
  const scheme = idx > 0 ? uri.slice(0, idx).toLowerCase() : "unknown";
  if (scheme === "data") return "data:<inline>";
  const clean = uri.split(/[?#]/)[0];
  const tail = clean.split("/").slice(-2).join("/");
  return `${scheme}://.../${tail}`;
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function decodeBase64Prefix(b64, maxBytes = 16) {
  if (typeof b64 !== "string" || !b64) return [];
  const bytes = [];
  let buf = 0;
  let bits = 0;
  for (let i = 0; i < b64.length && bytes.length < maxBytes; i += 1) {
    const ch = b64[i];
    if (ch === "=") break;
    const val = BASE64_ALPHABET.indexOf(ch);
    if (val === -1) continue;
    buf = (buf << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buf >> bits) & 0xff);
    }
  }
  return bytes;
}

/**
 * Inspect leading file magic bytes (decoded from base64) to determine the true
 * encoded image format (JPEG / PNG / WebP). Returns null when bytes are missing
 * or do not match a supported format (e.g. unconverted HEIC ftypheic).
 */
export function detectImageMimeFromBase64(b64) {
  const bytes = decodeBase64Prefix(b64, 16);
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: "image/jpeg", ext: ".jpg" };
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mimeType: "image/png", ext: ".png" };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mimeType: "image/webp", ext: ".webp" };
  }
  return null;
}

function extMatchesDetectedMime(fileName, detectedMime) {
  if (typeof fileName !== "string") return false;
  const m = /\.(jpe?g|png|webp)$/i.exec(fileName.split(/[?#]/)[0]);
  if (!m) return false;
  const e = m[1].toLowerCase();
  if (detectedMime === "image/jpeg") return e === "jpg" || e === "jpeg";
  if (detectedMime === "image/png") return e === "png";
  if (detectedMime === "image/webp") return e === "webp";
  return false;
}

function replaceOrAppendExt(fileName, ext, uri) {
  const raw = typeof fileName === "string" && fileName.trim() ? fileName.trim() : "";
  if (raw) {
    const clean = raw.split(/[?#]/)[0];
    const dot = clean.lastIndexOf(".");
    const stem = dot > 0 ? clean.slice(0, dot) : clean;
    return `${stem}${ext}`;
  }
  const uriTail = typeof uri === "string" ? uri.split(/[?#]/)[0].split("/").pop() || "" : "";
  const dot = uriTail.lastIndexOf(".");
  const stem = dot > 0 ? uriTail.slice(0, dot) : uriTail || `photo-${Date.now()}`;
  return `${stem}${ext}`;
}

/**
 * On Android, expo-image-picker's Bitmap compressor writes JPEG bytes even when
 * outputFile is .webp, and preserves original .heic filename/mimeType even after
 * transcoding to JPEG. Inspect the actual local file header via readAsStringAsync
 * so filename extension and MIME type always match the encoded bytes on disk.
 */
export async function alignPhotoMetadataWithFileContent(
  { uri, fileName, mimeType } = {},
  { fs, os = "android" } = {}
) {
  if (os === "web" || !isNativeLocalPhotoUri(uri) || !fs || typeof fs.readAsStringAsync !== "function") {
    return { fileName, mimeType, detectedMime: null, changed: false };
  }
  let headB64 = "";
  try {
    headB64 = await fs.readAsStringAsync(uri, { encoding: "base64", position: 0, length: 16 });
  } catch {
    return { fileName, mimeType, detectedMime: null, changed: false };
  }
  const detected = detectImageMimeFromBase64(headB64);
  if (!detected) {
    return { fileName, mimeType, detectedMime: null, changed: false };
  }
  const nextName = extMatchesDetectedMime(fileName, detected.mimeType)
    ? fileName
    : replaceOrAppendExt(fileName, detected.ext, uri);
  const normCurrentMime = typeof mimeType === "string" ? mimeType.split(";")[0].trim().toLowerCase() : "";
  const nextMime = detected.mimeType;
  return {
    fileName: nextName,
    mimeType: nextMime,
    detectedMime: detected.mimeType,
    changed: nextName !== fileName || normCurrentMime !== nextMime,
  };
}

function safeExtFrom(fileName, uri, mimeType) {
  const fromName = typeof fileName === "string" ? fileName.split(/[?#]/)[0] : "";
  const mName = /\.(jpe?g|png|webp)$/i.exec(fromName);
  if (mName) return `.${mName[1].toLowerCase() === "jpeg" ? "jpg" : mName[1].toLowerCase()}`;
  const fromUri = typeof uri === "string" ? uri.split(/[?#]/)[0] : "";
  const mUri = /\.(jpe?g|png|webp)$/i.exec(fromUri);
  if (mUri) return `.${mUri[1].toLowerCase() === "jpeg" ? "jpg" : mUri[1].toLowerCase()}`;
  if (mimeType === "image/png") return ".png";
  if (mimeType === "image/webp") return ".webp";
  return ".jpg";
}

function safeIdSlug(photoId) {
  const raw = String(photoId || `photo-${Date.now()}`).replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 64);
  return raw || `photo-${Date.now()}`;
}

export function isManagedPendingPhotoUri(uri, documentDirectory) {
  if (typeof uri !== "string" || !uri) return false;
  if (documentDirectory) {
    const base = documentDirectory.endsWith("/") ? documentDirectory : `${documentDirectory}/`;
    return uri.startsWith(`${base}${PENDING_PHOTOS_SUBDIR}/`);
  }
  return uri.includes(`/${PENDING_PHOTOS_SUBDIR}/`);
}

export function isNativeLocalPhotoUri(uri) {
  return typeof uri === "string" && (uri.startsWith("file://") || uri.startsWith("content://"));
}

/**
 * Copy a newly picked native image URI (typically cacheDirectory or content://)
 * into durable app document storage so navigating steps, cache eviction,
 * draft reloads, or app backgrounding cannot break later upload retries.
 */
export async function persistPickedPhotoUri(
  { uri, fileName, photoId, mimeType, fileSize },
  { fs, os = "android" } = {}
) {
  if (os === "web" || !isNativeLocalPhotoUri(uri)) {
    return { uri, fileSize: fileSize ?? null, persisted: false };
  }
  const docDir = fs && typeof fs.documentDirectory === "string" ? fs.documentDirectory : "";
  if (!fs || !docDir) {
    return { uri, fileSize: fileSize ?? null, persisted: false };
  }
  if (isManagedPendingPhotoUri(uri, docDir)) {
    return { uri, fileSize: fileSize ?? null, persisted: true };
  }
  try {
    const base = docDir.endsWith("/") ? docDir : `${docDir}/`;
    const targetDir = `${base}${PENDING_PHOTOS_SUBDIR}/`;
    if (typeof fs.makeDirectoryAsync === "function") {
      await fs.makeDirectoryAsync(targetDir, { intermediates: true });
    }
    const aligned = await alignPhotoMetadataWithFileContent(
      { uri, fileName, mimeType },
      { fs, os }
    );
    const ext = safeExtFrom(aligned.fileName, uri, aligned.mimeType);
    const destUri = `${targetDir}${safeIdSlug(photoId)}${ext}`;
    if (typeof fs.copyAsync === "function") {
      await fs.copyAsync({ from: uri, to: destUri });
    } else {
      return { uri, fileSize: fileSize ?? null, persisted: false };
    }
    if (typeof fs.getInfoAsync === "function") {
      const info = await fs.getInfoAsync(destUri, { size: true });
      if (!info || info.exists === false || (typeof info.size === "number" && info.size <= 0)) {
        return { uri, fileSize: fileSize ?? null, persisted: false };
      }
      const nextSize = typeof info.size === "number" && info.size > 0 ? info.size : fileSize ?? null;
      return { uri: destUri, fileSize: nextSize, persisted: true };
    }
    return { uri: destUri, fileSize: fileSize ?? null, persisted: true };
  } catch (e) {
    retryLocalError("persistPickedPhotoUri", e, { uri: describePhotoUri(uri) });
    return { uri, fileSize: fileSize ?? null, persisted: false };
  }
}

/**
 * Verify a local upload URI is readable before FormData + fetch runs on native
 * Android/iOS. Prevents native NetworkingModule/OkHttp from throwing opaque
 * pre-network "Network request failed" exceptions without backend requests.
 *
 * Returns `{ accessible: true, uri, size, recovered }` or throws an Error with
 * `err.kind = "local_uri"` when the file is missing/empty/unreadable.
 */
export async function verifyOrRecoverUploadUri(
  { uri, fileName, photoId, mimeType, fileSize, maxBytes = 10 * 1024 * 1024 },
  { fs, os = "android" } = {}
) {
  if (!isNativeLocalPhotoUri(uri) || os === "web") {
    return { accessible: true, uri, size: fileSize ?? null, recovered: false };
  }
  if (!fs || typeof fs.getInfoAsync !== "function") {
    return { accessible: true, uri, size: fileSize ?? null, recovered: false };
  }

  let checkUri = uri;
  let recovered = false;

  // If the photo is still on an ephemeral content:// or non-managed path, try
  // promoting it into persistent app storage before reading/uploading.
  const docDir = typeof fs.documentDirectory === "string" ? fs.documentDirectory : "";
  if (docDir && !isManagedPendingPhotoUri(checkUri, docDir)) {
    const promoted = await persistPickedPhotoUri(
      { uri: checkUri, fileName, photoId, mimeType, fileSize },
      { fs, os }
    );
    if (promoted.persisted && promoted.uri) {
      checkUri = promoted.uri;
      recovered = checkUri !== uri;
    }
  }

  let info;
  try {
    info = await fs.getInfoAsync(checkUri, { size: true });
  } catch (e) {
    const err = new Error(
      `The selected photo (${fileName || "image"}) is no longer accessible on this device. Please remove it and pick it again.`
    );
    err.kind = "local_uri";
    err.causeMessage = e?.message;
    throw err;
  }

  if (!info || info.exists === false) {
    const err = new Error(
      `The selected photo (${fileName || "image"}) could not be found on this device. Please remove it and select it again.`
    );
    err.kind = "local_uri";
    throw err;
  }

  const actualSize = typeof info.size === "number" ? info.size : fileSize ?? null;
  if (typeof info.size === "number" && info.size <= 0) {
    const err = new Error(
      `The selected photo (${fileName || "image"}) is empty or unreadable. Please remove it and select another photo.`
    );
    err.kind = "local_uri";
    throw err;
  }
  if (typeof actualSize === "number" && actualSize > maxBytes) {
    const err = new Error("Image exceeds the 10 MB limit.");
    err.kind = "local_uri";
    throw err;
  }

  const aligned = await alignPhotoMetadataWithFileContent(
    { uri: checkUri, fileName, mimeType },
    { fs, os }
  );

  return {
    accessible: true,
    uri: checkUri,
    size: actualSize,
    recovered,
    fileName: aligned.fileName,
    mimeType: aligned.mimeType,
  };
}

/** Delete a managed local copy after successful upload or user removal. */
export async function cleanupManagedPhotoUri(uri, { fs } = {}) {
  if (!fs || typeof fs.deleteAsync !== "function") return;
  const docDir = typeof fs.documentDirectory === "string" ? fs.documentDirectory : "";
  if (!isManagedPendingPhotoUri(uri, docDir)) return;
  try {
    await fs.deleteAsync(uri, { idempotent: true });
  } catch {
    // Best-effort cleanup only.
  }
}

/**
 * Derive next failedUploadIds after a retry batch finishes: removes any ids
 * that succeeded in this attempt and retains remaining live failed ids.
 */
export function reconcileFailedIdsAfterRetry(prevFailedIds, orderedPhotos, succeededIds, retryFailedIds) {
  const live = new Set((orderedPhotos || []).map((p) => p && p.id));
  const done = new Set(succeededIds || []);
  const keptPrev = (prevFailedIds || []).filter((id) => live.has(id) && !done.has(id));
  return Array.from(new Set([...keptPrev, ...(retryFailedIds || []).filter((id) => live.has(id))]));
}

/** Whether the new-listing quota check must be skipped for the current action. */
export function shouldBypassSubscriptionGate({ isEditing, editingListingId, pendingListingId }) {
  return Boolean((isEditing && editingListingId) || pendingListingId);
}
