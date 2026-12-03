/**
 * Detail helper. Single-record fetch mapped onto the UI shape.
 * Honest data rules (P0): a failed or missing record rejects so callers can
 * show an error/not-found state — never a matching mock object. The gallery
 * keeps neutral type-based placeholders only when the real record carries no
 * usable photos (a visual fallback, not a fabricated property).
 */
import { reraDisplay } from "../../../shared/utils/reraCore.js";
import { apiGet, apiGetAuth, getAuthTokenSync, resolveMediaUrl } from "../../../shared/api/client.js";
import { toUiProperty } from "../../../shared/api/mappers.js";
import { locationFromListing } from "../../../shared/utils/propertyLocationCore.js";

function normalizeListingMedia(ui, rawCard) {
  if (!ui) return ui;
  const rawCover = rawCard && rawCard.cover_image_url;
  const resolvedCover = ui.image || (typeof rawCover === "string" ? resolveMediaUrl(rawCover) : null);
  return resolvedCover && resolvedCover !== ui.image ? { ...ui, image: resolvedCover } : ui;
}

// scope "agent": the agent's own endpoints (GET /broker/listings/{id}[/similar]),
// which the backend restricts to the areas in the agent's plan (402
// AGENT_AREA_NOT_IN_PLAN outside them). Default: the public buyer endpoints.
export async function fetchListingDetail(listingId, { scope } = {}) {
  // scope "owner": the owner's own listing (any status, incl. paused/draft).
  const data = scope === "agent"
    ? await apiGetAuth(`/broker/listings/${listingId}`)
    : scope === "owner"
    ? await apiGetAuth(`/owner/listings/${listingId}`)
    : getAuthTokenSync()
    // Signed-in viewers send their session so the backend can include the
    // exact map location (guests get it nulled server-side; an agent gets
    // it only inside its plan area). Guests keep the public request.
    ? await apiGetAuth(`/buyer/listings/${listingId}`)
    : await apiGet(`/buyer/listings/${listingId}`);
  if (!data || typeof data !== "object") {
    throw new Error(`Property not found (${listingId}).`);
  }
  const ui = normalizeListingMedia(toUiProperty(data), data);
  const rawPhotos = Array.isArray(data.photos) ? data.photos : [];
  const photos = rawPhotos
    .map((ph, idx) => {
      if (!ph || typeof ph !== "object") return null;
      const resolvedUrl = resolveMediaUrl(ph.url || ph.uri);
      if (
        typeof resolvedUrl !== "string" ||
        !resolvedUrl.startsWith("http") ||
        resolvedUrl.includes("seed.local")
      ) {
        return null;
      }
      return {
        id: ph.id ?? `photo-${idx}`,
        url: resolvedUrl,
        category: typeof ph.category === "string" && ph.category.trim() ? ph.category.trim() : null,
        orderIndex: typeof ph.order_index === "number" ? ph.order_index : idx,
        isCover: Boolean(ph.is_cover ?? idx === 0),
      };
    })
    .filter(Boolean);

  const rawGallery = Array.isArray(data.gallery) && data.gallery.length > 0
    ? data.gallery
    : photos.map((p) => p.url);
  const validGallery = rawGallery
    .map((u) => resolveMediaUrl(u))
    .filter((u) => typeof u === "string" && u.startsWith("http") && !u.includes("seed.local"));
  // No stock/fallback photographs: a detail with no real photos shows an
  // honest empty gallery instead of presenting stock images as the property.
  const gallery = validGallery.length > 0 ? validGallery : photos.map((p) => p.url);
  // Owner-entered details shown in the Property Details grid (null when absent).
  return {
    ...ui,
    gallery,
    photos,
    photoCount: photos.length > 0 ? photos.length : gallery.length || ui.photoCount,
    furnishing: data.furnishing || ui.furnishing,
    facing: data.facing || null,
    floorOn: data.floor_on ?? null,
    totalFloors: data.total_floors ?? null,
    // Owner-declared RERA registration (format-checked only, never
    // "verified"): the number, "Not registered", or null (not answered).
    reraLabel: reraDisplay(data),
    // Exact map pin, exactly as the backend returned it: null for guests,
    // for agents outside their plan area, and for legacy listings without
    // a saved pin. Detail only — never added to listing cards.
    exactLocation: locationFromListing(data),
  };
}

/**
 * Similar properties (Phase 4). Returns UI-shaped cards (max 5, deterministic
 * backend order), [] for an empty result, or null when the source has no
 * numeric backend id (no fetch attempted). API failures reject so callers can
 * render an honest empty state instead of mock substitution.
 */
export async function fetchSimilar(listingId, limit = 5, { scope } = {}) {
  if (typeof listingId !== "number") return null;
  const data = scope === "agent"
    ? await apiGetAuth(`/broker/listings/${listingId}/similar`, { limit })
    : await apiGet(`/buyer/listings/${listingId}/similar`, { limit });
  if (!Array.isArray(data)) return [];
  return data.map((item) => normalizeListingMedia(toUiProperty(item), item));
}
