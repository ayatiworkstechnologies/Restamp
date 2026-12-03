/**
 * Shared image URI classification helpers used across Owner preview,
 * Buyer discovery/detail, and SafeImage.
 */

export function isRemoteImageUri(uri) {
  if (typeof uri !== "string") return false;
  const s = uri.trim();
  if (!s) return false;
  const lower = s.toLowerCase();
  if (lower.includes("seed.local")) return false;
  return lower.startsWith("http://") || lower.startsWith("https://");
}

export function isLocalImageUri(uri) {
  if (typeof uri !== "string") return false;
  const s = uri.trim();
  if (!s) return false;
  const lower = s.toLowerCase();
  if (lower.includes("seed.local")) return false;
  return (
    lower.startsWith("file://") ||
    lower.startsWith("content://") ||
    lower.startsWith("ph://") ||
    lower.startsWith("assets-library://") ||
    lower.startsWith("blob:") ||
    lower.startsWith("data:image/")
  );
}

export function isRenderableImageUri(uri) {
  return isRemoteImageUri(uri) || isLocalImageUri(uri);
}
