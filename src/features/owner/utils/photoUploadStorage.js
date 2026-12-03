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
    const ext = safeExtFrom(fileName, uri, mimeType);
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

  return { accessible: true, uri: checkUri, size: actualSize, recovered };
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
