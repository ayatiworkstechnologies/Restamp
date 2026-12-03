import React, { useState, memo } from "react";
import { Image } from "react-native";
import { isRenderableImageUri } from "../utils/imageUri.js";

export const DEFAULT_PROPERTY_FALLBACK = null;

/**
 * Robust, high-performance image wrapper that intercepts broken URLs (like seed.local),
 * allows valid remote (http/https) AND local device/preview URIs (file://, content://,
 * blob:, data:image/, ph://, assets-library://), and catches load errors seamlessly.
 */
function SafeImageComponent({ source, style, fallbackUri, onError, ...props }) {
  const [errorUri, setErrorUri] = useState(null);

  const rawUri =
    source && typeof source === "object" && typeof source.uri === "string"
      ? source.uri
      : null;

  const isInvalid =
    rawUri !== null && !isRenderableImageUri(rawUri);

  const hasError = Boolean(rawUri && errorUri === rawUri);

  let resolvedSource = source;
  if (!source) {
    resolvedSource = { uri: fallbackUri || DEFAULT_PROPERTY_FALLBACK };
  } else if (rawUri !== null) {
    if (hasError || isInvalid) {
      resolvedSource = { uri: fallbackUri || DEFAULT_PROPERTY_FALLBACK };
    }
  }

  return (
    <Image
      {...props}
      source={resolvedSource}
      style={style}
      onError={(e) => {
        if (rawUri) setErrorUri(rawUri);
        if (onError) onError(e);
      }}
    />
  );
}

export default memo(SafeImageComponent);
