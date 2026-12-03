import { isRenderableImageUri } from "../../../shared/utils/imageUri.js";

export const STANDARD_CATEGORIES = [
  "Living Room",
  "Bedroom",
  "Kitchen",
  "Bathroom",
  "Balcony",
  "Exterior",
  "Floor Plan",
];

export const UNCATEGORIZED_GROUP = "Photos";

/**
 * Group property photos strictly by their explicit stored category.
 * Uncategorized objects and legacy category-less string URLs are placed
 * honestly under `UNCATEGORIZED_GROUP` ("Photos") — never guessed by index.
 */
export function groupGalleryPhotos(photos = [], property = null) {
  const sourceList =
    Array.isArray(photos) && photos.length > 0
      ? photos
      : Array.isArray(property?.photos) && property.photos.length > 0
      ? property.photos
      : Array.isArray(property?.images) && property.images.length > 0
      ? property.images
      : property?.image
      ? [property.image]
      : [];

  const groups = {};
  const flatList = [];

  sourceList.forEach((photo, idx) => {
    if (!photo) return;
    const rawUrl = typeof photo === "string" ? photo : photo.url || photo.uri;
    if (typeof rawUrl !== "string") return;
    const url = rawUrl.trim();
    if (!url || !isRenderableImageUri(url)) return;

    const explicitCategory =
      photo && typeof photo === "object" && typeof photo.category === "string"
        ? photo.category.trim()
        : "";
    const category = explicitCategory || UNCATEGORIZED_GROUP;
    if (!groups[category]) groups[category] = [];

    const normalizedItem = {
      id: (photo && typeof photo === "object" && photo.id) || `photo-${idx}`,
      url,
      category,
      isCover: Boolean(
        photo && typeof photo === "object"
          ? photo.isCover ?? photo.is_cover ?? idx === 0
          : idx === 0
      ),
      globalIndex: flatList.length,
    };

    groups[category].push(normalizedItem);
    flatList.push(normalizedItem);
  });

  const sections = [];
  STANDARD_CATEGORIES.forEach((cat) => {
    if (groups[cat] && groups[cat].length > 0) {
      sections.push({
        id: cat,
        title: cat,
        photos: groups[cat],
      });
      delete groups[cat];
    }
  });

  Object.keys(groups).forEach((cat) => {
    if (cat === UNCATEGORIZED_GROUP) return;
    if (groups[cat].length > 0) {
      sections.push({
        id: cat,
        title: cat,
        photos: groups[cat],
      });
    }
  });

  if (groups[UNCATEGORIZED_GROUP] && groups[UNCATEGORIZED_GROUP].length > 0) {
    sections.push({
      id: UNCATEGORIZED_GROUP,
      title: UNCATEGORIZED_GROUP,
      photos: groups[UNCATEGORIZED_GROUP],
    });
  }

  return {
    categorizedSections: sections,
    allFlattenedPhotos: flatList,
  };
}
