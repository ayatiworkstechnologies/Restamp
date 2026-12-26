/**
 * RESTAMP Owner V1 — listing management API calls.
 *
 * All functions require the user to be authenticated as OWNER.
 * Errors thrown as ApiError (see client.js).
 */
import {
  apiPost as rawApiPost,
  apiGetAuth as rawApiGetAuth,
  apiPutAuth as rawApiPutAuth,
  apiPatchAuth as rawApiPatchAuth,
  apiDelete as rawApiDelete,
  apiUploadAuth as rawApiUploadAuth,
  getAuthTokenSync,
  API_BASE_URL,
} from "../../../shared/api/client.js";
import { setMyRole } from "../../../shared/api/users.js";
import { locationFromListing, locationPayload } from "../../../shared/utils/propertyLocationCore.js";
import { reraPayload, reraFromListing, reraDisplay } from "../../../shared/utils/reraCore.js";

// M9 contact privacy refusal: 422 {"detail": {"code": "CONTACT_DETAILS_NOT_ALLOWED", ...}};
// client.js puts the structured detail on error.data. Kept inline (no import) so
// this module stays loadable on its own; must equal utils/contactPrivacy.js.
const CONTACT_DETAILS_MESSAGE = "Phone numbers can be shared after the buyer unlocks your contact.";
const isContactDetailsRefusal = (error) =>
  !!error && error.status === 422 && !!error.data && error.data.code === "CONTACT_DETAILS_NOT_ALLOWED";

// Owner-mode recovery. The server keeps ONE current role per account; buyer
// screens (e.g. a dealer's Sales Hub) switch it to BUYER, after which every
// /owner/* call answers 403 "OWNER role required". When that exact refusal
// comes back, switch the account back to OWNER (self-serve, same call the
// role menu makes) and retry the request once. Any other error passes through.
let ownerSwitchInFlight = null;
function isOwnerRoleRefusal(e) {
  return !!e && e.status === 403 && /OWNER role required/i.test(String(e.detail || e.message || ""));
}
function ensureOwnerRole() {
  if (!ownerSwitchInFlight) {
    ownerSwitchInFlight = setMyRole("OWNER").finally(() => {
      ownerSwitchInFlight = null;
    });
  }
  return ownerSwitchInFlight;
}
function withOwnerRole(fn) {
  return async (...args) => {
    try {
      return await fn(...args);
    } catch (e) {
      if (!isOwnerRoleRefusal(e)) throw e;
      await ensureOwnerRole();
      return fn(...args);
    }
  };
}
const apiPost = withOwnerRole(rawApiPost);
const apiGetAuth = withOwnerRole(rawApiGetAuth);
const apiPutAuth = withOwnerRole(rawApiPutAuth);
const apiPatchAuth = withOwnerRole(rawApiPatchAuth);
const apiDelete = withOwnerRole(rawApiDelete);
const apiUploadAuth = withOwnerRole(rawApiUploadAuth);
import { PARTNER_LABEL } from "../../../shared/constants/features.js";
import { getCleanImageUrl } from "../../../shared/api/mappers.js";

/**
 * Pan-India 6-digit pincode rule (Phase A). Single frontend source of truth —
 * every form gate and the payload builder share it. Pincodes stay strings
 * end-to-end (never int-converted) so digits stay intact.
 */
export const INDIAN_PINCODE_PATTERN = /^[1-9]\d{5}$/;
export const INDIAN_PINCODE_ERROR = "Please enter a valid 6-digit Indian pincode.";

export const CHENNAI_PINCODE_MIN = 600001;
export const CHENNAI_PINCODE_MAX = 600118;
export const CHENNAI_PINCODE_ERROR = INDIAN_PINCODE_ERROR;

/**
 * True only for valid 6-digit Indian PIN codes (first digit 1-9).
 * Trims surrounding whitespace; null/undefined/"" are invalid.
 */
export function isValidIndianPincode(value) {
  const s = String(value ?? "").trim();
  return INDIAN_PINCODE_PATTERN.test(s);
}

/**
 * Normalize a mandatory Pan-India pincode: trimmed string, or null when missing.
 * Throws INDIAN_PINCODE_ERROR for any present-but-invalid value.
 */
export function requireIndianPincode(value) {
  const s = String(value ?? "").trim();
  if (!s) return null;
  if (!isValidIndianPincode(s)) throw new Error(INDIAN_PINCODE_ERROR);
  return s;
}

export function isValidChennaiPincode(value) {
  return isValidIndianPincode(value);
}

export function requireChennaiPincode(value) {
  return requireIndianPincode(value);
}

/**
 * Owner contact email is optional (Add/Edit Step 1). Blank or
 * whitespace-only means "no email" and maps to null — never a validation
 * error. A non-blank value must match the backend email shape; otherwise
 * callers reject it with OWNER_EMAIL_ERROR.
 */
export const OWNER_EMAIL_ERROR = "Please enter a valid email address";
const OWNER_EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/**
 * True for blank (omitted) or well-formed emails; false only for non-empty
 * malformed addresses. Trims surrounding whitespace before checking.
 */
export function isValidOwnerEmail(value) {
  const s = String(value ?? "").trim();
  if (!s) return true;
  return OWNER_EMAIL_RE.test(s);
}

/**
 * Normalize an optional email: trimmed string, or null when blank.
 * Throws OWNER_EMAIL_ERROR for a present-but-invalid value.
 */
export function normalizeOwnerEmail(value) {
  const s = String(value ?? "").trim();
  if (!s) return null;
  if (!OWNER_EMAIL_RE.test(s)) throw new Error(OWNER_EMAIL_ERROR);
  return s.slice(0, 255);
}

export const MAX_AREA_SQFT = 4294967295;
export const MAX_TOTAL_FLOORS = 65535;
export const MAX_PRICE_RUPEES = 999999999999;

/**
 * Parse a decimal or scientific numeric input strictly without stripping '.' or '-',
 * so "1200.5 sq.ft" -> 1200.5 (not 12005), "1e4" -> 10000 (not 14), and "-5" -> -5.
 * Returns null when blank/absent, NaN when malformed text.
 */
export function parseOwnerNumeric(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  let s = String(value).trim();
  if (!s) return null;
  s = s.replace(/^₹\s*/, "").replace(/\s*sq\.?\s*ft\.?$/i, "").replace(/,/g, "").trim();
  if (!s) return null;
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)) return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Validate owner contact phone matching backend normalize_indian_phone:
 * 10-digit Indian mobile (6-9 start, optional +91/91 prefix) or E.164 +<6-15 digits>.
 */
export function isValidOwnerPhone(value) {
  const s = String(value ?? "").trim();
  if (!s) return false;
  const hasPlus = s.startsWith("+");
  const digits = s.replace(/\D/g, "");
  if (digits.startsWith("91") && digits.length === 12) {
    return /^[6-9]\d{9}$/.test(digits.slice(2));
  }
  if (digits.length === 10) {
    return /^[6-9]\d{9}$/.test(digits);
  }
  if (hasPlus && digits.length >= 6 && digits.length <= 15) {
    return true;
  }
  return false;
}

/**
 * Return a copy of photos ordered with the cover photo at index 0 while
 * preserving the relative order of remaining entries.
 */
export function orderPhotosWithCoverFirst(photosList, coverPhoto) {
  const list = Array.isArray(photosList) ? photosList.filter(Boolean) : [];
  if (list.length <= 1) return [...list];
  const explicitCover =
    coverPhoto ||
    list.find((p) => p && p.isCover);
  const coverUrl =
    typeof explicitCover === "string"
      ? explicitCover
      : explicitCover && typeof explicitCover.url === "string"
      ? explicitCover.url
      : null;
  const coverIdx = list.findIndex((p) =>
    explicitCover && typeof explicitCover === "object" && p === explicitCover
      ? true
      : explicitCover && typeof explicitCover === "object" && explicitCover.id && p.id === explicitCover.id
      ? true
      : coverUrl && p.url === coverUrl
  );
  if (coverIdx <= 0) return [...list];
  const chosen = list[coverIdx];
  return [chosen, ...list.slice(0, coverIdx), ...list.slice(coverIdx + 1)];
}

/** Format BHK/RK value cleanly without duplicating "BHK" on "1 RK". */
export function formatBhkChip(bhk) {
  if (bhk === undefined || bhk === null) return null;
  const raw = String(bhk).trim();
  if (!raw || /^n\/?a$/i.test(raw)) return null;
  if (/\b(bhk|rk)\b/i.test(raw)) return raw;
  return `${raw} BHK`;
}

/** Resolve cover display title: user-entered Property Name always beats generated BHK/type fallback. */
export function formatPropertyTitle({
  propertyName,
  title,
  bhk,
  category,
  propertyType,
  locality,
} = {}) {
  const explicit = String(propertyName || "").trim() || String(title || "").trim();
  if (explicit) return explicit.slice(0, 255);
  const typeLabel = String(propertyType || "").trim();
  const isLand = /^(plot|land|agricultural[_\s]?land)$/i.test(typeLabel) || /\bland\b/i.test(typeLabel);
  const isComm = String(category || "").toLowerCase() === "commercial" || typeLabel.toUpperCase() === "COMMERCIAL";
  const bhkLabel = isLand || isComm ? "" : (formatBhkChip(bhk) || "");
  const parts = isComm
    ? [category || "Commercial", typeLabel !== "COMMERCIAL" ? typeLabel : ""]
    : [bhkLabel, typeLabel || (category || ""), locality ? `in ${String(locality).trim()}` : ""];
  return (parts.filter(Boolean).join(" ") || "Property").slice(0, 255);
}

/**
 * Map a UI property form object to the backend OwnerListingCreate schema.
 *
 * The OwnerAddPropertyScreen stores values in varied formats; this mapper
 * normalises them into what the backend expects.
 *
 * RENT wiring: every form field supported by POST /owner/listings is
 * forwarded here. Chip labels (lock-in, agreement, available-from,
 * furnishing, etc.) are passed through unchanged — the backend owns the
 * label→canonical normalization. Empty optionals become null/omitted;
 * 0 and false are preserved as legitimate values.
 */
export function buildPayload(property) {
  // --- Transaction type ---
  const lookingTo = (property.lookingTo || property.purpose || "RENT").toUpperCase();
  const txMap = {
    RENT: "RENT",
    RESALE: "RESALE",
    BUY: "BUY",
    SELL: "BUY",
    NEW: "BUY",
    LEASE: "LEASE",
    "PG/CO-LIVING": "RENT",
    "PAYING GUEST": "RENT",
  };
  const transaction_type = txMap[lookingTo] || "RENT";

  // --- Property type ---
  const rawUiType = String(property.propertyType || property.category || "APARTMENT").trim();
  const uiType = rawUiType.toUpperCase();
  const propMap = {
    APARTMENT: "APARTMENT",
    "STUDIO APARTMENT": "APARTMENT",
    "BUILDER FLOOR": "APARTMENT",
    VILLA: "VILLA",
    "HOME / VILLA": "VILLA",
    "HOME/VILLA": "VILLA",
    "INDEPENDENT HOUSE / VILLA": "VILLA",
    "INDEPENDENT HOUSE": "HOUSE",
    HOME: "HOUSE",
    HOUSE: "HOUSE",
    COMMERCIAL: "COMMERCIAL",
    OFFICE: "COMMERCIAL",
    SHOP: "COMMERCIAL",
    SHOWROOM: "COMMERCIAL",
    "COMMERCIAL BUILDING": "COMMERCIAL",
    "WAREHOUSE / GODOWN": "COMMERCIAL",
    "COMMERCIAL LAND": "COMMERCIAL",
    "CO-WORKING SPACE": "COMMERCIAL",
    PLOT: "PLOT",
    "PLOT / LAND": "PLOT",
    LAND: "AGRICULTURAL_LAND",
    "AGRICULTURAL LAND": "AGRICULTURAL_LAND",
    AGRICULTURAL_LAND: "AGRICULTURAL_LAND",
  };
  const property_type = propMap[uiType] || "APARTMENT";
  const subtypeMap = {
    "STUDIO APARTMENT": "Studio Apartment",
    "BUILDER FLOOR": "Builder Floor",
    OFFICE: "Office",
    SHOP: "Shop",
    SHOWROOM: "Showroom",
    "COMMERCIAL BUILDING": "Commercial Building",
    "WAREHOUSE / GODOWN": "Warehouse / Godown",
    "COMMERCIAL LAND": "Commercial Land",
    "CO-WORKING SPACE": "Co-working Space",
  };
  const explicitSubtype =
    typeof property.propertySubtype === "string" && property.propertySubtype.trim()
      ? property.propertySubtype.trim().slice(0, 64)
      : typeof property.property_subtype === "string" && property.property_subtype.trim()
      ? property.property_subtype.trim().slice(0, 64)
      : subtypeMap[uiType] || null;
  const property_subtype = explicitSubtype;

  // --- Price ---
  const rawPrice = parseOwnerNumeric(
    property.price ?? property.rentAmount ?? property.salePrice ?? property.monthlyRent
  );
  if (rawPrice === null || isNaN(rawPrice) || rawPrice < 1 || rawPrice > MAX_PRICE_RUPEES) {
    throw new Error("Please enter a valid price greater than zero.");
  }
  const price_rupees = Math.round(rawPrice);

  // --- Price period ---
  const price_period =
    transaction_type === "RENT" || transaction_type === "LEASE" ? "MONTHLY" : "TOTAL";

  // --- Construction status ---
  const availStatus = (property.availabilityStatus || "").toUpperCase();
  let construction_status = null;
  if (availStatus.includes("UNDER")) {
    construction_status = "UNDER_CONSTRUCTION";
  } else if (availStatus.includes("LAUNCH")) {
    construction_status = "NEW_LAUNCH";
  } else if (availStatus.includes("READY") || availStatus.includes("MOVE")) {
    construction_status = "READY_TO_MOVE";
  }

  // --- Location (Pan-India: no hardcoded city fallback) ---
  const rawPincode = String(property.pincode ?? property.postalCode ?? "").trim();
  const pincode = requireIndianPincode(rawPincode);
  if (pincode === null) {
    throw new Error(INDIAN_PINCODE_ERROR);
  }
  const locality = (property.locality || property.area || "").trim();
  if (!locality) {
    throw new Error("Locality is required.");
  }
  if (locality.length > 255) {
    throw new Error("Locality must be 255 characters or fewer.");
  }
  const city = (property.city || property.district || "").trim();
  if (!city) {
    throw new Error("City is required.");
  }
  if (city.length > 255) {
    throw new Error("City must be 255 characters or fewer.");
  }
  const address_line = (property.address || property.landmark || "").trim() || null;
  if (address_line && address_line.length > 500) {
    throw new Error("Address must be 500 characters or fewer.");
  }

  const isLandPayload =
    property_type === "PLOT" ||
    property_type === "AGRICULTURAL_LAND" ||
    property_subtype === "Commercial Land";

  // --- Dimensions ---
  // Prefer Carpet Area for area_value (matches toEditForm: area_value <-> carpetArea,
  // built_up_area <-> builtUpArea); fall back to builtUpArea only if carpet is omitted.
  const rawArea = parseOwnerNumeric(property.carpetArea || property.builtUpArea);
  const roundedArea =
    rawArea !== null && !isNaN(rawArea) && rawArea >= 1 && rawArea <= MAX_AREA_SQFT
      ? Math.round(rawArea)
      : null;
  const area_value = roundedArea && roundedArea > 0 ? roundedArea : null;
  const area_unit = area_value ? "sqft" : null;

  const parseBedOrBath = (val) => {
    if (val === undefined || val === null) return null;
    const s = String(val).trim();
    if (!s || /^n\/?a$/i.test(s)) return null;
    const m = /^(\d+)/.exec(s);
    if (!m) return null;
    const n = parseInt(m[1], 10);
    return Number.isFinite(n) && n >= 0 && n <= 99 ? n : null;
  };
  const bedrooms = isLandPayload ? null : parseBedOrBath(property.bedrooms || property.bhk);
  const bathrooms = isLandPayload ? null : parseBedOrBath(property.bathrooms);

  // --- Title ---
  const bhkLabel = isLandPayload || property_type === "COMMERCIAL"
    ? ""
    : property.bhk && !/^n\/?a$/i.test(String(property.bhk).trim())
      ? property.bhk
      : bedrooms
        ? `${bedrooms} BHK`
        : "";
  const titleParts = [bhkLabel, property_type.charAt(0) + property_type.slice(1).toLowerCase(), "in", locality].filter(Boolean);
  const explicitTitle =
    (typeof property.propertyName === "string" && property.propertyName.trim()) ||
    (typeof property.title === "string" && property.title.trim()) ||
    "";
  const title =
    (explicitTitle || titleParts.join(" ") || "Property").slice(0, 255);

  // --- Description ---
  const desc = (property.description || "").trim() || null;

  // --- Images & Photos (cover first so order_index 0 matches chosen cover) ---
  const rawCoverUrl =
    typeof property.coverPhoto === "string"
      ? property.coverPhoto
      : property.coverPhoto && typeof property.coverPhoto.url === "string"
      ? property.coverPhoto.url
      : (Array.isArray(property.photos) ? property.photos.find((p) => p && p.isCover)?.url : null);
  const coverUrl =
    typeof rawCoverUrl === "string" && rawCoverUrl.startsWith("http")
      ? rawCoverUrl
      : null;
  const rawImages = (property.images || []).filter((url) => typeof url === "string" && url.startsWith("http"));
  const images = (coverUrl
    ? [coverUrl, ...rawImages.filter((u) => u !== coverUrl)]
    : rawImages
  ).slice(0, 20);

  // --- Helpers (null-safe; 0 and false are legitimate values) ---
  const cleanStr = (value, max) => {
    if (value === undefined || value === null) return null;
    const s = String(value).trim();
    if (!s) return null;
    return max ? s.slice(0, max) : s;
  };
  const toIntOrNull = (value, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) => {
    if (value === undefined || value === null) return null;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) return null;
      const rounded = Math.round(value);
      if (rounded < min || rounded > max) return null;
      return rounded;
    }
    let s = String(value).trim();
    if (!s) return null;
    if (/^\d+\+$/.test(s)) s = s.slice(0, -1);
    const n = parseOwnerNumeric(s);
    if (n === null || isNaN(n)) return null;
    const rounded = Math.round(n);
    if (rounded < min || rounded > max) return null;
    return rounded;
  };
  const toBoolOrNull = (value) => {
    if (typeof value === "boolean") return value;
    const s = String(value ?? "").trim().toLowerCase();
    if (["yes", "true", "1", "y"].includes(s)) return true;
    if (["no", "false", "0", "n"].includes(s)) return false;
    return null;
  };
  const toStrArray = (value) => {
    if (!Array.isArray(value)) return [];
    return value
      .filter((v) => typeof v === "string" && v.trim() !== "")
      .map((v) => v.trim());
  };

  // --- Contact (per-listing overrides; identity stays server-side) ---
  // Email is optional: blank/whitespace maps to null (never an error);
  // a present-but-malformed address throws so it can never be POSTed.
  const contact = property.contact || {};
  const contact_phone = cleanStr(contact.phone ?? property.phoneNumber ?? property.phone, 20);
  const contact_email = normalizeOwnerEmail(contact.email ?? property.email);

  // --- Location extras (district falls back server-side to city) ---
  const state = cleanStr(property.state, 100);
  const state_code = cleanStr(property.stateCode ?? property.state_code, 10);
  const district = cleanStr(property.district, 255);
  const sub_locality = cleanStr(property.subLocality ?? property.sub_locality, 255);
  const society_name = cleanStr(property.apartmentSociety ?? property.society_name, 255);
  const house_no = cleanStr(property.houseNo ?? property.house_no, 100);
  const landmark = cleanStr(property.landmark, 255);
  // Exact map pin (Google Maps). Only a COMPLETE, valid location produces
  // the four backend keys; otherwise none are sent. That keeps PATCH from
  // ever sending null coordinates (the backend refuses to clear a pin, and
  // legacy listings without a pin must stay editable) and never invents a
  // coordinate. A create without a location is blocked in the UI first and
  // refused by the backend (422 "latitude and longitude are required").
  const location = locationPayload(
    property.propertyLocation ?? property.location ?? {
      latitude: property.latitude ?? property.lat,
      longitude: property.longitude ?? property.lng,
      google_place_id: property.google_place_id ?? property.googlePlaceId,
      formatted_address: property.formatted_address ?? property.formattedAddress,
    }
  );

  // --- Physical extras ---
  const balconies = isLandPayload ? null : toIntOrNull(property.balconies, { max: 99 });
  const built_up_area = toIntOrNull(property.builtUpArea ?? property.built_up_area, { min: 1, max: MAX_AREA_SQFT });
  const super_built_up_area = toIntOrNull(property.superBuiltUpArea ?? property.super_built_up_area, { min: 1, max: MAX_AREA_SQFT });
  const total_floors = isLandPayload ? null : toIntOrNull(property.totalFloors ?? property.total_floors, { max: MAX_TOTAL_FLOORS });
  const floor_on = isLandPayload ? null : cleanStr(property.floor ?? property.floorOn ?? property.floor_on, 10);
  const is_duplex = isLandPayload ? null : toBoolOrNull(property.isDuplex ?? property.duplex);
  const property_age_band = cleanStr(property.propertyAge ?? property.property_age_band, 20);
  const furnishing = isLandPayload ? null : cleanStr(property.furnishing, 50);
  const covered_parking = toIntOrNull(property.coveredParking ?? property.covered_parking, { max: 99 });
  const open_parking = toIntOrNull(property.openParking ?? property.open_parking, { max: 99 });
  const open_sides = cleanStr(property.openSides ?? property.open_sides, 10);
  const overlooking = cleanStr(property.overlooking, 50);
  const power_backup = cleanStr(property.powerBackup ?? property.power_backup, 50);
  const facing = cleanStr(property.facing, 20);
  const ownership_type = cleanStr(property.ownership ?? property.ownership_type, 50);

  // --- RENT terms (labels passed through; backend normalizes) ---
  // Raw input strings are preferred so a legitimate 0 stays 0; the form's
  // precomputed deposit/maintenance numbers are the fallback.
  const security_deposit_rupees = toIntOrNull(
    property.securityDeposit ?? property.security_deposit_rupees ?? property.deposit,
    { max: MAX_PRICE_RUPEES }
  );
  const maintenance_rupees = toIntOrNull(
    property.maintenanceCharges ?? property.maintenance_rupees ?? property.maintenance,
    { max: MAX_PRICE_RUPEES }
  );
  const rent_terms = (transaction_type === "RENT" || transaction_type === "LEASE")
    ? {
    security_deposit_rupees,
    maintenance_rupees,
    maintenance_period: cleanStr(property.maintenanceFrequency ?? property.maintenance_period, 20),
    is_negotiable: toBoolOrNull(property.rentNegotiable ?? property.negotiable ?? property.is_negotiable),
    available_from: cleanStr(property.availableFrom ?? property.available_from, 50),
    tenant_preference: cleanStr(property.tenantPreference ?? property.tenant_preference, 20),
    lock_in_months: cleanStr(property.lockInPeriod ?? property.lock_in_months, 20),
    agreement_months: cleanStr(
      property.preferredAgreementDuration ?? property.agreement_months, 20
    ),
  }
    // RESALE/BUY listings have no terms row in the database: omit terms so
    // the backend (which explicitly rejects terms on those types) accepts
    // the payload. Mirrors the existing sale-type nulling of
    // tenant/lock-in/agreement in the submit handler.
    : null;

  // --- Amenities / features / rooms (names only; server resolves by name) ---
  const amenities = toStrArray(property.amenities);
  const property_features = toStrArray(property.propertyFeatures ?? property.property_features);
  const other_rooms = isLandPayload ? [] : toStrArray(property.otherRooms ?? property.other_rooms);

  // --- Photos (categorized; order = display order, index 0 = cover) ---
  const rawRemotePhotos = Array.isArray(property.photos) && property.photos.length > 0
    ? property.photos.filter((p) => p && typeof p.url === "string" && p.url.startsWith("http"))
    : [];
  const orderedRemotePhotos = orderPhotosWithCoverFirst(rawRemotePhotos, coverUrl);
  const photos = orderedRemotePhotos.length > 0
    ? orderedRemotePhotos
        .slice(0, 20)
        .map((p) => ({ url: p.url, category: p.category || null }))
    : undefined;

  const posted_as =
    String(property.postedAs ?? property.posted_as ?? "OWNER").trim().toUpperCase() === "MEDIATOR"
      ? "MEDIATOR"
      : "OWNER";

  return {
    posted_as,
    title,
    transaction_type,
    property_type,
    property_subtype,
    price_rupees,
    price_period,
    description: desc,
    construction_status,
    locality,
    city,
    district,
    state,
    state_code,
    pincode,
    address_line,
    sub_locality,
    society_name,
    house_no,
    landmark,
    ...location,
    area_value,
    area_unit,
    bedrooms,
    bathrooms,
    balconies,
    built_up_area,
    super_built_up_area,
    total_floors,
    floor_on,
    is_duplex,
    property_age_band,
    furnishing,
    covered_parking,
    open_parking,
    open_sides,
    overlooking,
    power_backup,
    facing,
    ownership_type,
    contact_phone,
    contact_email,
    rent_terms,
    amenities,
    property_features,
    other_rooms,
    images,
    ...(photos ? { photos } : {}),
    // Optional RERA registration (Yes/No/unanswered; both keys together).
    ...reraPayload(property.hasRera, property.reraNumber),
    // Photo readiness: total photos this listing will have once every picked
    // file is uploaded. Backend keeps the listing unverifiable until
    // completeListingPhotos() confirms them (see photosExpectedFor).
    ...(Number.isInteger(property.photosExpected) && property.photosExpected > 0
      ? { photos_expected: Math.min(property.photosExpected, 20) }
      : {}),
  };
}

/**
 * Number of photos a listing will have after upload: remote photos already in
 * the payload plus every user-picked device file. null when there are none.
 */
export function photosExpectedFor(photosList) {
  const n = (Array.isArray(photosList) ? photosList : []).filter(
    (p) => p && typeof p.url === "string" && (p.url.startsWith("http") || isLocalPhotoUri(p.url))
  ).length;
  return n > 0 ? Math.min(n, 20) : null;
}

/**
 * Tell the backend every photo is uploaded. It re-counts the stored photos
 * and checks each one; only then can the listing be verified (the 2-minute
 * auto-verification wait starts here). Idempotent. Throws the ApiError on
 * failure; 409 detail {code: "PHOTOS_INCOMPLETE", expected, stored,
 * accessible} (on error.data) means some photos are still missing.
 */
export async function completeListingPhotos(listingId, { retryDiagnostics = false } = {}) {
  if (retryDiagnostics) {
    console.log("[PHOTO_RETRY] Completion request", { listingId });
  }
  try {
    const res = await apiPost(`/owner/listings/${listingId}/photos/complete`, {});
    if (retryDiagnostics) {
      console.log("[PHOTO_RETRY] Completion response", {
        listingId,
        ok: true,
        stored: res?.stored ?? null,
        expected: res?.expected ?? null,
      });
    }
    return res;
  } catch (e) {
    if (retryDiagnostics) {
      const d = (e && (e.data || e.detail)) || {};
      console.warn("[PHOTO_RETRY] Completion response", {
        listingId,
        ok: false,
        status: e?.status ?? 0,
        stored: d?.stored ?? null,
        expected: d?.expected ?? null,
        message: e?.message || "Completion failed",
      });
    }
    throw e;
  }
}

/** True when an error from completeListingPhotos means photos are missing. */
export function isPhotosIncompleteError(e) {
  const d = (e && (e.data || e.detail)) || null;
  return !!(e && e.status === 409 && d && d.code === "PHOTOS_INCOMPLETE");
}

/**
 * Create a new owner property listing.
 * @param {object} property - The form data from OwnerAddPropertyScreen
 * @returns {Promise<object>} The created OwnerListingOut object
 */
export async function createOwnerListing(property) {
  const payload = buildPayload(property);
  return apiPost("/owner/listings", payload);
}

/**
 * Max image size accepted by the backend (mirrors server validation so
 * oversized files are rejected locally with a readable message instead of
 * a wasted upload).
 */
export const MAX_UPLOAD_BYTES = 1 * 1024 * 1024; // 1 MB per photo (20 photos max = 20 MB combined)

const EXT_TO_MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

/**
 * Derive a consistent {name, type} multipart pair for an upload.
 *
 * Rules (smallest safe client fix for backend 422s):
 * - Extension must be one of .jpg/.jpeg/.png/.webp, else throw locally.
 * - If the picker MIME exists and agrees with the extension, use it.
 * - If the picker MIME is missing, derive it from the extension
 *   (photo.png + missing MIME -> image/png, never image/jpeg).
 * - If the picker MIME conflicts with a supported extension, normalize to
 *   the extension-derived MIME (extension wins; bytes are untouched).
 * - If size is known and exceeds the limit, throw locally.
 * Never renames the URI, never re-encodes bytes.
 */
const MIME_TO_EXT = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

function resolveOwnerMediaUrl(url) {
  if (typeof url !== "string") return url;
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("file:") || trimmed.startsWith("content:") || trimmed.startsWith("blob:") || trimmed.startsWith("data:")) {
    return trimmed;
  }
  const base = String(API_BASE_URL || "").replace(/\/+$/, "");
  if (!base) return trimmed;
  return trimmed.startsWith("/") ? `${base}${trimmed}` : `${base}/${trimmed}`;
}

function inferExtFromUri(uri) {
  if (typeof uri !== "string") return "";
  const clean = uri.split(/[?#]/)[0];
  const dot = clean.lastIndexOf(".");
  return dot >= 0 ? clean.slice(dot).toLowerCase() : "";
}

export function normalizeUploadFile({ name, type, size, uri } = {}) {
  const cleanName = typeof name === "string" && name.trim() !== "" ? name : null;
  if (typeof size === "number" && Number.isFinite(size) && size > MAX_UPLOAD_BYTES) {
    throw new Error("Each photo must be 1 MB or smaller.");
  }
  const rawDeclared = typeof type === "string" && type.trim() !== "" ? type.split(";")[0].trim().toLowerCase() : "";
  const declared = rawDeclared === "image/jpg" || rawDeclared === "image/pjpeg" ? "image/jpeg" : rawDeclared;
  const dot = cleanName ? cleanName.lastIndexOf(".") : -1;
  let ext = dot >= 0 ? cleanName.slice(dot).toLowerCase() : "";
  if (!cleanName && !ext && uri) {
    const uriExt = inferExtFromUri(uri);
    if (EXT_TO_MIME[uriExt]) ext = uriExt;
  }
  const extMime = EXT_TO_MIME[ext];
  if (!extMime) {
    if (ext === ".jfif" || ext === ".heic" || ext === ".heif") {
      throw new Error(`Unsupported image format (${ext}). Please convert and choose a JPG, PNG, or WebP photo.`);
    }
    throw new Error(
      ext
        ? `Unsupported image format (${ext}). Please choose a JPG, PNG, or WebP photo.`
        : "Photo is missing a file extension. Please choose a JPG, PNG, or WebP photo."
    );
  }
  if (declared === "image/heic" || declared === "image/heif") {
    throw new Error(`Unsupported image format (.${declared.split("/")[1]}). Please convert and choose a JPG, PNG, or WebP photo.`);
  }
  // Reject unsupported non-image MIME values instead of silently masking them.
  if (declared && declared !== "image/jpeg" && declared !== "image/png" && declared !== "image/webp") {
    throw new Error(`Unsupported image format (${declared}). Please choose a JPG, PNG, or WebP photo.`);
  }
  // Consistent pair wins; missing MIME derives from extension; conflicting
  // MIME normalizes to the extension (bytes untouched either way).
  const mime = !declared || declared === extMime ? declared || extMime : extMime;
  const resolvedName = cleanName
    ? (dot >= 0 ? cleanName : `${cleanName}${ext}`)
    : `photo-${Date.now()}${ext}`;
  return { name: resolvedName, type: mime };
}

/**
 * Build the FormData "file" part for an upload.
 *
 * React Native's fetch accepts the {uri, name, type} object form (native
 * bridge streams the file). Browsers do NOT — a plain object is coerced to
 * the text "[object Object]", which FastAPI cannot bind to UploadFile and
 * rejects with 422 "Invalid request". So for browser-resolvable URIs
 * (blob:/data:, as produced by expo-image-picker on web), fetch the bytes
 * and append a real File. Native file:///content:// URIs keep the object
 * form, plus a bytes() method when `readBytes` is given: Expo's global fetch
 * (SDK 58) cannot stream {uri} parts and throws "Unsupported FormDataPart
 * implementation" before sending anything unless the part has bytes(). Throws a retryable offline error when bytes cannot be read, and a
 * readable error when the resolved blob is empty/oversized.
 */
export async function toUploadableFile({ uri, name, type, readBytes }) {
  const needsBytes =
    typeof uri === "string" &&
    (uri.startsWith("blob:") || uri.startsWith("data:")) &&
    typeof File !== "undefined";
  if (!needsBytes) {
    const part = { uri, name, type };
    if (typeof readBytes !== "function") return part;
    let bytes;
    try {
      bytes = await readBytes(uri);
    } catch (cause) {
      const err = new Error(
        `The selected photo (${name}) could not be read on this device. Please remove it and pick it again.`
      );
      err.kind = "local_uri";
      err.causeMessage = cause?.message;
      throw err;
    }
    if (!bytes || !bytes.byteLength) {
      const err = new Error("The selected photo is empty. Please choose another photo.");
      err.kind = "local_uri";
      throw err;
    }
    // Non-enumerable so React Native's own fetch, which copies the part's
    // fields across the native bridge, still sees plain {uri, name, type}.
    Object.defineProperty(part, "bytes", { value: async () => bytes, enumerable: false });
    return part;
  }
  let blob;
  try {
    blob = await (await fetch(uri)).blob();
  } catch {
    const err = new Error(
      "Could not read the selected photo. Please try selecting it again."
    );
    err.kind = "retry";
    err.status = 0;
    throw err;
  }
  if (!blob || blob.size === 0) {
    throw new Error("The selected photo is empty. Please choose another photo.");
  }
  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new Error("Each photo must be 1 MB or smaller.");
  }
  return new File([blob], name, { type: type || blob.type || "image/jpeg" });
}

const TRANSIENT_UPLOAD_RETRY_COUNT = 2;
let uploadRetryDelayMs = 800;
export function __setUploadRetryDelayMs(ms) {
  uploadRetryDelayMs = ms;
}

function isTransientUploadFailure(e) {
  if (!e) return false;
  if (e.kind === "local_uri" || e.kind === "login" || e.kind === "denied" || e.kind === "validation" || e.kind === "missing" || e.kind === "config") {
    return false;
  }
  const s = Number(e.status || 0);
  if (s === 400 || s === 401 || s === 403 || s === 404 || s === 413 || s === 422) {
    return false;
  }
  return e.kind === "timeout" || e.kind === "offline" || s === 408 || s === 429 || (s >= 500 && s < 600) || e.kind === "retry";
}

function safeUploadFilenameForLog(name) {
  const raw = String(name || "").replace(/\\/g, "/").split("/").pop() || "<unnamed>";
  return raw.slice(0, 80);
}

/**
 * Upload one picked image file to an existing owner listing.
 * Uses multipart/form-data with the current auth token (same session as
 * createOwnerListing). Returns the server PhotoUploadOut
 * ({id, url, category, mime_type, byte_size, order_index, is_cover}).
 * Automatically retries transient network/timeout/5xx errors using the same
 * idempotent client_upload_id so partial network drops never duplicate photos.
 * Throws ApiError-compatible Error with `status` on HTTP failures.
 */
export async function uploadListingPhoto(
  listingId,
  { uri, name, type, size, category, clientUploadId, replaceMediaId, verifyUri, readBytes, retryDiagnostics = false }
) {
  const endpoint = `/owner/listings/${listingId}/photos`;
  let effectiveUri = uri;
  let effectiveSize = size;
  if (typeof verifyUri === "function") {
    const verified = await verifyUri({ uri, name, type, size, clientUploadId });
    if (verified && verified.uri) effectiveUri = verified.uri;
    if (verified && typeof verified.size === "number") effectiveSize = verified.size;
  }
  const file = normalizeUploadFile({ name, type, size: effectiveSize, uri: effectiveUri });
  const filePart = await toUploadableFile({ uri: effectiveUri, name: file.name, type: file.type, readBytes });
  const key = uploadKeyFor(clientUploadId);
  const safeFilename = safeUploadFilenameForLog(file.name);

  const buildForm = () => {
    const form = new FormData();
    form.append("file", filePart);
    if (category) form.append("category", category);
    // Stable per-photo key: a retry after a lost response returns the photo
    // already stored (replayed) instead of saving it twice.
    if (key) form.append("client_upload_id", key);
    if (replaceMediaId && Number.isInteger(replaceMediaId) && replaceMediaId > 0) {
      form.append("replace_media_id", String(replaceMediaId));
    }
    return form;
  };

  if (retryDiagnostics) {
    console.log("[PHOTO_RETRY] FormData prepared", {
      listingId,
      endpoint,
      name: safeFilename,
      type: file.type,
      size: effectiveSize ?? null,
      category: category || null,
      clientUploadId: key,
    });
  }

  let lastError = null;
  for (let attempt = 1; attempt <= 1 + TRANSIENT_UPLOAD_RETRY_COUNT; attempt += 1) {
    if (retryDiagnostics) {
      console.log("[PHOTO_RETRY] Upload request starting", {
        listingId,
        endpoint,
        clientUploadId: key,
        name: safeFilename,
        attempt,
      });
    }
    try {
      const res = await apiUploadAuth(endpoint, buildForm());
      if (retryDiagnostics) {
        console.log("[PHOTO_RETRY] Upload response", {
          listingId,
          endpoint,
          ok: true,
          status: res?.replayed ? 200 : 201,
          photoId: res?.id ?? null,
          hasUrl: Boolean(res && res.url),
          attempt,
        });
      }
      return res && res.url ? { ...res, url: resolveOwnerMediaUrl(res.url) } : res;
    } catch (e) {
      lastError = e;
      const canRetry =
        attempt <= TRANSIENT_UPLOAD_RETRY_COUNT && isTransientUploadFailure(e);
      console.warn("[PHOTO_RETRY] Upload response", {
        listingId,
        endpoint,
        filename: safeFilename,
        ok: false,
        status: e?.status ?? 0,
        kind: e?.kind || "retry",
        message: e?.detail || e?.message || "Upload failed",
        cause: e?.causeMessage || null,
        attempt,
        willRetry: canRetry,
      });
      if (!canRetry) break;
      if (uploadRetryDelayMs > 0) {
        await new Promise((r) => setTimeout(r, uploadRetryDelayMs * attempt));
      }
    }
  }

  const e = lastError;
  if (e && (e.kind === "timeout" || e.kind === "offline" || e.kind === "local_uri")) {
    throw e;
  }
  const err = new Error(
    (e && e.detail) || (e && e.message) || `Photo upload failed (${(e && e.status) || 0}).`
  );
  err.kind =
    e?.status === 401
      ? "login"
      : e?.status === 403
        ? "denied"
        : (e?.kind || "retry");
  err.status = e?.status ?? 0;
  err.detail = e?.detail;
  throw err;
}

/**
 * Backend-safe upload key from a form photo id ([A-Za-z0-9_.:-], <= 64);
 * null when there is no usable id.
 */
export function uploadKeyFor(photoId) {
  if (photoId === null || photoId === undefined) return null;
  const key = String(photoId).replace(/[^A-Za-z0-9_.:-]/g, "-").slice(0, 64);
  return key ? key : null;
}

/**
 * True for user-picked device files (expo-image-picker URIs); remote
 * http(s) URLs are legacy/sample entries, not uploads.
 */
export function isLocalPhotoUri(uri) {
  if (typeof uri !== "string") return false;
  return (
    uri.startsWith("file://") ||
    uri.startsWith("content://") ||
    uri.startsWith("blob:") ||
    uri.startsWith("data:")
  );
}

/**
 * Drop ids that no longer exist in photosList (photo deleted from the form).
 * Identity is the stable photo `id` (unique per pick, even for duplicate
 * filenames) — never array indexes.
 */
export function syncIdSetWithPhotos(ids, photosList) {
  const live = new Set((photosList || []).map((p) => p && p.id));
  return (ids || []).filter((id) => live.has(id));
}

/**
 * Local device photos that still need uploading: local URI, not yet
 * confirmed uploaded, in current array order. Remote URLs and already
 * uploaded photos are never included (never re-upload, never upload
 * deleted photos).
 */
export function pendingLocalPhotos(photosList, uploadedOkIds) {
  const done = new Set(uploadedOkIds || []);
  return (photosList || []).filter(
    (p) => p && isLocalPhotoUri(p.url) && !done.has(p.id)
  );
}

// ---------------------------------------------------------------------------
// Persistent owner drafts (server-backed; single authoritative system).
// form_data carries the complete 7-step snapshot incl. photo metadata.
// ---------------------------------------------------------------------------

/**
 * Save a new draft. Returns the created draft ({id, ...}).
 */
export async function createDraft({ transaction_type, title, current_step, form_data }) {
  return apiPost("/owner/drafts", { transaction_type, title, current_step, form_data });
}

/**
 * Replace an existing draft's snapshot. Returns the updated draft.
 */
export async function updateDraft(draftId, { transaction_type, title, current_step, form_data }) {
  return apiPutAuth(`/owner/drafts/${draftId}`, {
    transaction_type, title, current_step, form_data,
  });
}

/**
 * List the authenticated owner's drafts (most recently updated first).
 */
export async function fetchDrafts() {
  const data = await apiGetAuth("/owner/drafts");
  return Array.isArray(data.items) ? data.items : [];
}

/**
 * Get one owned draft. Throws (404) when missing or owned by someone else.
 */
export async function fetchDraft(draftId) {
  return apiGetAuth(`/owner/drafts/${draftId}`);
}

/**
 * Discard a draft. Resolves true on 204; throws otherwise (incl. 404).
 */
export async function deleteDraft(draftId) {
  await apiDelete(`/owner/drafts/${draftId}`);
  return true;
}

/**
 * Fetch the authenticated owner's listings.
 * @param {number} page
 * @param {number} pageSize
 * @returns {Promise<{items: Array, total: number, page: number, page_size: number}>}
 */
export async function fetchOwnerListings(page = 1, pageSize = 20) {
  return apiGetAuth("/owner/listings", { page, page_size: pageSize });
}

/**
 * Fetch EVERY listing of the authenticated owner, following the server's
 * pagination until the owner's own `total` is reached.
 *
 * The backend scopes the list to the bearer token's owner, so this never
 * returns another account's rows. Paging through the whole set (instead of
 * only the first page) keeps the tab counts and the rendered cards
 * consistent for owners with more listings than one page.
 *
 * Listings the owner has removed (backend `removed: true`, soft-deleted)
 * are left out by default so management screens never show them as live;
 * pass includeRemoved to keep them. Their leads stay reachable through
 * GET /owner/leads (see groupOwnerLeads).
 *
 * @param {number} pageSize - server page size (max 100)
 * @param {number} maxPages - safety bound on the number of requests
 * @param {{includeRemoved?: boolean}} opts
 * @returns {Promise<{items: Array, total: number}>}
 */
export async function fetchAllOwnerListings(pageSize = 100, maxPages = 20, { includeRemoved = false } = {}) {
  const items = [];
  let total = 0;
  for (let page = 1; page <= maxPages; page += 1) {
    const resp = await apiGetAuth("/owner/listings", { page, page_size: pageSize });
    const pageItems = Array.isArray(resp?.items) ? resp.items : [];
    items.push(...pageItems);
    total = typeof resp?.total === "number" ? resp.total : items.length;
    if (pageItems.length < pageSize) break;
    if (items.length >= total) break;
  }
  if (includeRemoved) return { items, total: Math.max(total, items.length) };
  const kept = items.filter((row) => row?.removed !== true);
  const removedCount = items.length - kept.length;
  return { items: kept, total: Math.max(total - removedCount, kept.length) };
}

/**
 * Fetch the authenticated owner's buyer-enquiry leads (P3 leads MVP).
 * Only rows the backend authorizes for this owner are ever returned.
 * @param {{propertyListingId?: number, status?: "NEW"|"CONTACTED"|"CLOSED", page?: number, pageSize?: number}} opts
 * @returns {Promise<{items: Array, total: number, page: number, page_size: number}>}
 */
export async function fetchOwnerLeads({ propertyListingId, status, page = 1, pageSize = 50 } = {}) {
  const params = { page, page_size: pageSize };
  if (propertyListingId != null) params.property_listing_id = propertyListingId;
  if (status) params.status = status;
  return apiGetAuth("/owner/leads", params);
}

/**
 * Fetch EVERY lead of the authenticated owner (all properties), following
 * the server's pagination until its `total` is reached — same paging rules
 * as fetchAllOwnerListings. The backend scopes rows to the bearer token's
 * owner, so this never returns another account's leads.
 * @param {number} pageSize - server page size (max 100)
 * @param {number} maxPages - safety bound on the number of requests
 * @returns {Promise<{items: Array, total: number}>}
 */
export async function fetchAllOwnerLeads(pageSize = 100, maxPages = 20) {
  const items = [];
  let total = 0;
  for (let page = 1; page <= maxPages; page += 1) {
    const resp = await fetchOwnerLeads({ page, pageSize });
    const pageItems = Array.isArray(resp?.items) ? resp.items : [];
    items.push(...pageItems);
    total = typeof resp?.total === "number" ? resp.total : items.length;
    if (pageItems.length < pageSize) break;
    if (items.length >= total) break;
  }
  return { items, total: Math.max(total, items.length) };
}

/** Picker id/label for leads whose listing is not one of the owner's current properties. */
export const UNAVAILABLE_LEADS_GROUP_ID = "__unavailable_leads__";
export const UNAVAILABLE_PROPERTY_LABEL = "Property no longer available";

/**
 * Group genuine leads under the owner's current properties (P0 matching:
 * by listing id when both sides have one, by title only for legacy rows
 * without an id). Leads that match no current property — e.g. a listing
 * the owner removed — are kept, never dropped, under one extra entry
 * labelled UNAVAILABLE_PROPERTY_LABEL. That entry carries no price,
 * locality, photo or status: nothing is invented for it.
 * @returns {{entries: Array, leadsFor: (entry: object) => Array}}
 */
export function groupOwnerLeads(properties, leads) {
  const props = Array.isArray(properties) ? properties : [];
  const list = Array.isArray(leads) ? leads : [];
  const byEntry = new Map();
  const claimed = new Set();
  for (const p of props) {
    const matched = list.filter((l) => leadMatchesProperty(l, p));
    matched.forEach((l) => claimed.add(l));
    byEntry.set(p.id, matched);
  }
  const orphans = list.filter((l) => !claimed.has(l));
  const entries = [...props];
  if (orphans.length > 0) {
    entries.push({ id: UNAVAILABLE_LEADS_GROUP_ID, title: UNAVAILABLE_PROPERTY_LABEL, unavailable: true });
    byEntry.set(UNAVAILABLE_LEADS_GROUP_ID, orphans);
  }
  return { entries, leadsFor: (entry) => (entry ? byEntry.get(entry.id) || [] : []) };
}

/**
 * Pick the entry the Leads screen opens on: the first property (server
 * order, newest first) that has at least one genuine lead, then the
 * "no longer available" group when only historical leads exist, otherwise
 * the first property, otherwise null.
 */
export function pickDefaultLeadProperty(properties, leads) {
  const { entries, leadsFor } = groupOwnerLeads(properties, leads);
  if (entries.length === 0) return null;
  return entries.find((e) => leadsFor(e).length > 0) || entries[0];
}

/** Display names for the backend property_type enum (property_listings.property_type). */
const PROPERTY_TYPE_LABELS = {
  APARTMENT: "Apartment",
  VILLA: "Home / Villa",
  HOUSE: "Home / Villa",
  COMMERCIAL: "Commercial",
  PLOT: "Plot",
  AGRICULTURAL_LAND: "Agricultural Land",
};

/**
 * Label for a listing's real property_type, or null when it is missing or
 * unknown — callers show a neutral fallback. Never inferred from a title.
 */
export function propertyTypeLabel(code) {
  const key = typeof code === "string" ? code.trim().toUpperCase() : "";
  return PROPERTY_TYPE_LABELS[key] || null;
}

/**
 * Property label for one lead: its real stored title, marked when the
 * owner has since removed the listing; the neutral fallback only when no
 * title exists. Never invents a property name.
 */
export function leadPropertyLabel(lead) {
  const title = lead && typeof lead.propertyTitle === "string" ? lead.propertyTitle.trim() : "";
  if (!title) return UNAVAILABLE_PROPERTY_LABEL;
  return lead.propertyUnavailable ? `${title} · No longer available` : title;
}

/**
 * Fetch ONE lead (its full detail response) by id.
 * GET /owner/leads/{lead_id} returns OwnerLeadOut + the full message thread;
 * 404 when the lead is missing or belongs to another owner. The response is
 * mapped through the same toOwnerLead used for list rows, so the list card
 * and the detail screen always present identical values from real data.
 */
export async function fetchOwnerLead(leadId) {
  const row = await apiGetAuth(`/owner/leads/${leadId}`);
  return toOwnerLead(row);
}

/**
 * Map one backend OwnerLeadMessageOut ({id, body, sender, created_at}) to
 * the shape the detail screen's message thread renders. created_at follows
 * the same UTC rule as every other lead timestamp; id/created_at are null
 * only for opening messages of enquiries that existed before messages were
 * stored separately.
 */
function toOwnerLeadMessage(row) {
  const created = parseLeadTimestamp(row && row.created_at);
  return {
    id: row && row.id !== undefined && row.id !== null ? row.id : null,
    body: typeof (row && row.body) === "string" ? row.body : "",
    sender: (row && row.sender) || null,
    createdAt: created ? created.toISOString() : null,
    timestamp: created ? formatLocalDateTime(created) : undefined,
  };
}

/**
 * The owner's own internal, private notes for one lead (contract §F).
 * GET /owner/leads/{lead_id}/notes -> {items: [{id, body, created_at}], total},
 * oldest first. These notes exist only behind this endpoint; nothing is ever
 * kept or shown from a device-only store.
 */
export async function fetchLeadNotes(leadId) {
  const data = await apiGetAuth(`/owner/leads/${leadId}/notes`);
  const items = Array.isArray(data && data.items) ? data.items.map(toOwnerLeadNote) : [];
  return {
    items,
    total: typeof (data && data.total) === "number" ? data.total : items.length,
  };
}

/**
 * Map one backend LeadNoteOut ({id, body, created_at}) to the rendered shape.
 */
function toOwnerLeadNote(row) {
  const created = parseLeadTimestamp(row && row.created_at);
  return {
    id: row && row.id !== undefined && row.id !== null ? row.id : null,
    text: typeof (row && row.body) === "string" ? row.body : "",
    createdAt: created ? created.toISOString() : null,
    timestamp: created ? formatLocalDateTime(created) : undefined,
  };
}

/**
 * Save a new internal note for a lead: POST /owner/leads/{lead_id}/notes.
 * The body is trimmed server-side too; it must be 1–2000 chars after
 * trimming, so an empty note never reaches the network. Append-only in v1:
 * callers render the returned server-confirmed note — there is no
 * optimistic or device-only note state anywhere.
 */
export async function addLeadNote(leadId, bodyText) {
  const body = String(bodyText ?? "").trim().slice(0, 2000);
  if (!body) {
    const error = new Error("Write the note before saving it.");
    error.kind = "validation";
    throw error;
  }
  const note = await apiPost(`/owner/leads/${leadId}/notes`, { body });
  return toOwnerLeadNote(note);
}

/** Server limit for one thread message (backend OwnerMessageIn). */
export const OWNER_REPLY_MAX_LENGTH = 2000;

/**
 * Reply to the buyer on one of the owner's leads:
 * POST /owner/leads/{lead_id}/messages {message}. Unlike internal notes the
 * reply is visible to the buyer. The text is trimmed and must be 1–2000
 * characters, so an empty or over-long reply never reaches the network (it
 * is rejected, never silently cut). Returns the server-confirmed message
 * (sender "OWNER"); an identical reply re-sent within the server's
 * double-tap window comes back as the already-stored message (HTTP 200,
 * same id), which mergeLeadMessage keeps only once.
 */
export async function sendOwnerReply(leadId, text) {
  const message = String(text ?? "").trim();
  if (!message || message.length > OWNER_REPLY_MAX_LENGTH) {
    const error = new Error(`Write a reply of 1–${OWNER_REPLY_MAX_LENGTH} characters.`);
    error.kind = "validation";
    throw error;
  }
  const row = await apiPost(`/owner/leads/${leadId}/messages`, { message });
  return toOwnerLeadMessage(row);
}

/**
 * Thread label from the owner's side. Only the backend's "OWNER" marks the
 * owner's own reply; everything else on a lead thread — including opening
 * messages stored before senders were recorded (sender null) — is the
 * buyer's.
 */
export function leadMessageSenderLabel(sender) {
  return String(sender || "").toUpperCase() === "OWNER" ? "Owner" : "Buyer";
}

/**
 * Add one server-confirmed message to a thread exactly once. Messages are
 * matched by server id, so a duplicate reply (the server returning the
 * stored message again) never appears twice; new messages go last, which is
 * chronological because the server only ever returns the newest message.
 */
export function mergeLeadMessage(messages, message) {
  const list = Array.isArray(messages) ? messages : [];
  if (!message) return list;
  if (message.id != null && list.some((m) => m && m.id === message.id)) return list;
  return [...list, message];
}

/**
 * The lead after a server-confirmed owner reply: the thread gains the
 * message once and the summary fields (count, latest message and its time)
 * follow it. A duplicate leaves the lead unchanged.
 */
export function applyOwnerReply(lead, message) {
  if (!lead || !message) return lead;
  const before = Array.isArray(lead.messages) ? lead.messages : [];
  const messages = mergeLeadMessage(before, message);
  if (messages === before) return lead;
  const at = message.createdAt ? new Date(message.createdAt) : null;
  return {
    ...lead,
    messages,
    messageCount: typeof lead.messageCount === "number" ? lead.messageCount + 1 : messages.length,
    lastMessage: message.body,
    lastMessageAt: message.createdAt || null,
    lastMessageAtText: at ? formatLocalDateTime(at) : undefined,
  };
}

/**
 * Honest, specific text for a failed reply. The draft is kept by the
 * screen, so every message tells the owner what happened, never that the
 * reply was sent.
 */
export function ownerReplyErrorMessage(error) {
  // M9: contact details before the buyer unlocked this listing (structured 422 on error.data).
  if (isContactDetailsRefusal(error)) return CONTACT_DETAILS_MESSAGE;
  const status = error && error.status;
  const detail = error && typeof error.detail === "string" ? error.detail : "";
  if (status === 422 && detail === "Lead is closed") {
    return "This lead is closed, so replies are turned off.";
  }
  if (status === 429) {
    return "You've sent a lot of messages on this lead in the last hour. Please wait a while before sending more.";
  }
  if (status === 404) return "This lead is no longer available.";
  if (status === 401 || (error && error.kind === "login")) {
    return "Your session has expired. Please sign in again to reply.";
  }
  if (status === 403) return "Switch to your owner account to reply to buyers.";
  if (status === 422) return detail && detail !== "Invalid request" ? detail : `A reply must be 1–${OWNER_REPLY_MAX_LENGTH} characters.`;
  if (error && error.kind === "validation") return error.message;
  if (error && (error.kind === "offline" || error.kind === "timeout")) return error.message;
  return "Your reply wasn't sent. Please check your connection and try again.";
}

/**
 * The buyer's phone for one of the caller's own leads, for Call Buyer and
 * WhatsApp Chat: POST /owner/leads/{lead_id}/contact -> {phone}. The backend
 * answers only the lead's owner (404 for anyone else, 404 "Contact not
 * available" when the buyer has no phone) and audits every reveal. The
 * number is never stored in lead state or the owner context; screens keep it
 * in memory for the open screen only. Returns the phone string or null.
 */
export async function revealLeadBuyerContact(leadId) {
  const row = await apiPost(`/owner/leads/${Number(leadId)}/contact`);
  return row && typeof row.phone === "string" ? row.phone : null;
}

/**
 * Persist an owner-side lead status change (P4).
 * Status accepts either UI casing ("contacted") or backend casing
 * ("CONTACTED"); it is normalized to the backend vocabulary
 * (NEW/CONTACTED/CLOSED) — anything else rejects with a 422 ApiError.
 * Returns the updated OwnerLeadOut row (phone-free). Callers must render
 * from this server-confirmed response and roll back optimistic flips when
 * the request fails.
 */
export async function updateOwnerLeadStatus(leadId, { status, closingReason } = {}) {
  const normalized = String(status || "").toUpperCase();
  const body = { status: normalized };
  if (closingReason !== undefined && closingReason !== null) {
    body.closing_reason = closingReason;
  }
  return apiPatchAuth(`/owner/leads/${leadId}`, body);
}

/**
 * Paise integer -> short display string (mirrors backend price_display).
 */
// "2030-12-30T11:00:00" style values with no zone designator.
const NAIVE_ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Backend timestamp -> Date, or null. Same UTC rule as visits.js
 * parseApiDateTime: zone-less ISO values are UTC; "Z"/offset values are
 * parsed unchanged (never shifted twice).
 */
function parseLeadTimestamp(value) {
  if (value === null || value === undefined || value === "") return null;
  const s = String(value).trim();
  const parsed = new Date(NAIVE_ISO_DATETIME.test(s) ? `${s}Z` : s);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** "30 Dec 2030, 04:30 PM" in the user's local time zone. */
function formatLocalDateTime(date) {
  const pad = (n) => String(n).padStart(2, "0");
  let h = date.getHours();
  const suffix = h >= 12 ? "PM" : "AM";
  h = h % 12 === 0 ? 12 : h % 12;
  return `${pad(date.getDate())} ${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}, ${pad(h)}:${pad(date.getMinutes())} ${suffix}`;
}

export const LEAD_DATE_UNAVAILABLE = "Date unavailable";

/**
 * When the buyer enquired, for display: the real creation time in local
 * time, or "Date unavailable" for leads created before the backend stored
 * one. Never inferred from ids, listings, or any other field.
 */
export function leadDateLabel(lead) {
  return (lead && lead.timestamp) || LEAD_DATE_UNAVAILABLE;
}

function formatLeadPaise(paise, period) {
  const rupees = Math.floor((paise || 0) / 100);
  const main =
    rupees >= 10000000
      ? `₹${(rupees / 10000000).toFixed(2)} Cr`
      : rupees >= 100000
      ? `₹${(rupees / 100000).toFixed(2)} L`
      : `₹${rupees.toLocaleString("en-IN")}`;
  return period === "MONTHLY" ? `${main}/mo` : main;
}

/**
 * Map a backend OwnerLeadOut to the shape owner lead screens render (P3+§D).
 * Only genuine backend fields are forwarded. The buyer's name is their own
 * chosen display name when the backend returns one (it withholds the
 * phone-number default), otherwise the stable "Buyer #id" label. Buyer
 * phone, avatar, rating, budget, visit, and email have no backend source and
 * stay undefined — callers render honest unavailable states instead of samples.
 * propertyId is the string form of the numeric listing id so the existing
 * selectPropertyLeads matching (same property id) keeps working; status is
 * lowercased to the UI vocabulary ("new"/"contacted"/"closed").
 *
 * §D additions (same values on list and detail rows; times via the same UTC
 * rule as created_at): listing snapshot locality/city, message_count,
 * last_message, last_message_at, and the full `messages` thread when the
 * response carries one (null on list items → undefined). Nothing is inferred
 * from other fields when one of these is missing.
 */
/**
 * Who sent an owner lead, from the backend's source_role: "agent" (BROKER),
 * "buyer" (BUYER), or undefined when the backend sent no role.
 */
export function leadSourceRole(sourceRole) {
  const role = String(sourceRole || "").toUpperCase();
  if (role === "BROKER") return "agent";
  if (role === "BUYER") return "buyer";
  return undefined;
}

export function toOwnerLead(row) {
  const listing = row && row.listing ? row.listing : null;
  const sourceRole = leadSourceRole(row && row.source_role);
  const created = parseLeadTimestamp(row && row.created_at);
  const lastAt = parseLeadTimestamp(row && row.last_message_at);
  return {
    id: row.id,
    propertyId: row.property_listing_id != null ? String(row.property_listing_id) : undefined,
    property_listing_id: row.property_listing_id,
    buyer_user_id: row.buyer_user_id,
    // "buyer" | "agent" | undefined — the Buyer/Agent badge on lead cards.
    sourceRole,
    customerName:
      typeof row.buyer_display_name === "string" && row.buyer_display_name.trim()
        ? row.buyer_display_name.trim()
        : row.buyer_user_id != null
        ? `${sourceRole === "agent" ? PARTNER_LABEL : "Buyer"} #${row.buyer_user_id}`
        : sourceRole === "agent"
        ? `${PARTNER_LABEL} enquiry`
        : "Buyer enquiry",
    phone: undefined,
    avatar: undefined,
    rating: undefined,
    email: undefined,
    message: row.message || undefined,
    status: String(row.status || "NEW").toLowerCase(),
    closedOutcome: row.closing_reason || undefined,
    propertyTitle: listing ? listing.title : "",
    // Removed by the owner since the enquiry (or no listing snapshot at all).
    propertyUnavailable: row.listing_removed === true || !listing,
    propertyPrice: listing ? formatLeadPaise(listing.price_paise, listing.price_period) : "",
    // The listing's real type (owner lead snapshot); undefined when absent.
    propertyType: listing && listing.property_type ? listing.property_type : undefined,
    // Real locality/city of the enquired listing (lead snapshot, §D): empty
    // string when the backend has none — screens show an honest fallback.
    propertyLocality: (listing && listing.locality) || "",
    propertyCity: (listing && listing.city) || "",
    propertyImage: undefined,
    budget: undefined,
    // Real enquiry creation time (backend created_at, UTC) or absent.
    createdAt: created ? created.toISOString() : null,
    timestamp: created ? formatLocalDateTime(created) : undefined,
    // Message thread facts (§D): real counts/summary only, never synthesized.
    messageCount: typeof row.message_count === "number" ? row.message_count : undefined,
    lastMessage:
      typeof row.last_message === "string" && row.last_message ? row.last_message : undefined,
    // Explicit-UTC instant (or null when unknown); *Text is the local display.
    lastMessageAt: lastAt ? lastAt.toISOString() : null,
    lastMessageAtText: lastAt ? formatLocalDateTime(lastAt) : undefined,
    // The full thread when the response carries one (lead detail); list rows
    // send `messages: null` → undefined here, never an invented array.
    messages: Array.isArray(row.messages) ? row.messages.map(toOwnerLeadMessage) : undefined,
    visitData: undefined,
    agency: undefined,
  };
}

/**
 * Fetch a single owner listing by ID.
 * @param {number} listingId
 * @returns {Promise<object>}
 */
export async function fetchOwnerListing(listingId) {
  return apiGetAuth(`/owner/listings/${listingId}`);
}

/**
 * Update an existing owner property listing in place (Edit mode).
 * NEVER creates a new listing: callers must pass the persistent listing_id
 * and must never fall back to createOwnerListing on failure.
 * @param {number} listingId - persistent property_listings.id
 * @param {object} payload - full OwnerListingUpdate-shaped body
 * @returns {Promise<object>} The updated OwnerListingOut object
 */
export async function updateOwnerListing(listingId, payload) {
  return apiPatchAuth(`/owner/listings/${listingId}`, payload);
}

/**
 * Delete one gallery photo from an owned listing. Returns true on 204;
 * throws otherwise (incl. 404 for foreign listings/photos).
 */
export async function deleteListingPhoto(listingId, mediaId) {
  await apiDelete(`/owner/listings/${listingId}/photos/${mediaId}`);
  return true;
}

/**
 * Remove an owned listing (soft delete). Returns true on 204; throws
 * otherwise (incl. 401 login / 403 denied / 404 missing). The removal is
 * confirmed by the caller before this is invoked. Removed listings are
 * hidden from buyers but the record and its history are preserved.
 */
export async function deleteOwnerListing(listingId) {
  await apiDelete(`/owner/listings/${listingId}`);
  return true;
}

/**
 * Explicit listing lifecycle transitions (backend state machine; GETs never
 * verify). Each returns the updated OwnerListingOut. Throws ApiError with
 * `status` (401 login / 403 denied / 404 missing / 422 invalid transition).
 * Same-state repeats are idempotent on the server.
 */
export async function submitListing(listingId) {
  return apiPost(`/owner/listings/${listingId}/submit`);
}

export async function verifyListing(listingId) {
  return apiPost(`/owner/listings/${listingId}/verify`);
}

export async function rejectListing(listingId, reason) {
  const body = reason && String(reason).trim() ? { reason: String(reason).slice(0, 500) } : {};
  return apiPost(`/owner/listings/${listingId}/reject`, body);
}

export async function publishListing(listingId) {
  return apiPost(`/owner/listings/${listingId}/publish`);
}

export async function archiveListing(listingId) {
  return apiPost(`/owner/listings/${listingId}/archive`);
}

export async function updateListingStatus(listingId, { status, closedReason } = {}) {
  const body = { status };
  if (closedReason !== undefined && closedReason !== null && String(closedReason).trim() !== "") {
    body.closed_reason = String(closedReason).slice(0, 500);
  }
  return apiPost(`/owner/listings/${listingId}/status`, body);
}

/**
 * Resolve the persistent listing id for Edit mode from navigation params.
 * Returns a positive integer listing id, or null when the params carry no
 * usable identity (caller must stay in Add mode / refuse to edit).
 * Explicit create/draft modes and draft/local pseudo-ids resolve to null.
 */
export function resolveEditingListingId(routeParams) {
  if (routeParams?.mode === "create" || routeParams?.mode === "draft") {
    return null;
  }
  const p = routeParams?.editingProperty;
  const raw = p
    ? (p.listing_id ?? p.listingId ?? p.id)
    : (routeParams?.listingId ?? routeParams?.listing_id);
  const n = typeof raw === "number" ? raw : parseInt(String(raw ?? ""), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

let _addParamsSeq = 0;
function _nextAddStamp() {
  _addParamsSeq += 1;
  return Date.now() * 1000 + (_addParamsSeq % 1000);
}

/**
 * Fresh Add entry params shared by every "New / Post Property" entry point
 * (Bottom tab +, Dashboard, My Properties header + and EmptyState, Buyer Home
 * Post Property, Reva, PublishSuccess "Add Another", and exit clearing).
 * Explicitly sets mode="create" and nulls BOTH stale edit params AND stale
 * draft params so React Navigation params and screen state never leak drafts.
 */
export function freshAddParams() {
  return {
    mode: "create",
    resetForm: _nextAddStamp(),
    initialStep: 1,
    editingProperty: null,
    listingId: undefined,
    listing_id: undefined,
    draftId: null,
    draft: null,
    openStamp: undefined,
  };
}

/**
 * Explicit Draft Resume entry params — used ONLY by the Drafts section.
 * Explicitly sets mode="draft" with the selected draftId and clears any
 * previous edit/reset flags so the exact selected draft loads cleanly.
 */
export function draftResumeParams(draftId, draft = null) {
  return {
    mode: "draft",
    draftId: draftId ?? draft?.id ?? null,
    draft: draft || null,
    editingProperty: null,
    listingId: undefined,
    listing_id: undefined,
    resetForm: undefined,
    openStamp: _nextAddStamp(),
  };
}

/**
 * Explicit Edit Property entry params — sets mode="edit" with listingId
 * and clears any previous draft/reset params.
 */
export function editListingParams(editingProperty, initialStep = 1) {
  const listingId = resolveEditingListingId({ editingProperty });
  return {
    mode: "edit",
    editingProperty: editingProperty || null,
    listingId: listingId ?? undefined,
    listing_id: undefined,
    initialStep,
    draftId: null,
    draft: null,
    resetForm: undefined,
    openStamp: undefined,
  };
}

/**
 * Deterministically resolve OwnerAddPropertyScreen's active mode:
 * "create" | "draft" | "edit".
 *
 * Explicit resetForm/mode="create" always wins (even if stale keys coexist);
 * explicit mode="draft" and mode="edit" are isolated from each other; legacy
 * callers without `mode` keep working cleanly.
 */
export function resolveAddPropertyMode(routeParams) {
  if (!routeParams || routeParams.resetForm || routeParams.mode === "create") {
    return { mode: "create", listingId: null, draftId: null };
  }
  if (routeParams.mode === "draft") {
    const draftId = routeParams.draftId ?? routeParams.draft?.id ?? null;
    return { mode: "draft", listingId: null, draftId };
  }
  if (routeParams.mode === "edit") {
    const listingId = resolveEditingListingId({
      ...routeParams,
      mode: "edit",
    });
    return { mode: "edit", listingId, draftId: null };
  }
  const listingId = resolveEditingListingId(routeParams);
  if (listingId !== null || routeParams.editingProperty) {
    return { mode: "edit", listingId, draftId: null };
  }
  const draftId = routeParams.draftId ?? routeParams.draft?.id ?? null;
  if (draftId !== null) {
    return { mode: "draft", listingId: null, draftId };
  }
  return { mode: "create", listingId: null, draftId: null };
}

/**
 * Select the leads belonging to one property (P0 honesty rule).
 * Returns only genuinely matching records — possibly an empty array, which
 * callers render as an empty state. Never invents leads: a property with no
 * lead records has no leads. Matching mirrors the previous UI behavior
 * (same property id, or same title case-insensitively).
 */
export function selectPropertyLeads(leads, property) {
  const list = Array.isArray(leads) ? leads : [];
  if (!property) return list;
  return list.filter((l) => leadMatchesProperty(l, property));
}

/**
 * One lead belongs to one property, decided by the stable listing id only.
 * Titles are never used: two listings can share a title, and a lead from a
 * removed listing must never be attached to a different live one. A lead
 * without a listing id matches no property (groupOwnerLeads keeps it under
 * the "no longer available" entry instead of dropping it).
 */
function leadMatchesProperty(lead, property) {
  if (!lead || !property) return false;
  if (lead.propertyId == null || property.id == null) return false;
  return String(lead.propertyId) === String(property.id);
}

/**
 * Derive owner activity totals from genuine property records only (P1).
 * Missing counters count as zero; an empty or absent list totals to honest
 * zeros — never fabricated fallback metrics. Non-array input yields zeros.
 */
export function sumOwnerMetrics(properties) {
  const list = Array.isArray(properties) ? properties : [];
  return {
    totalViews: list.reduce((acc, p) => acc + (p.views || 0), 0),
    totalEnquiries: list.reduce((acc, p) => acc + (p.enquiries || 0), 0),
    totalVisits: list.reduce((acc, p) => acc + (p.visits || 0), 0),
  };
}

/**
 * Build the PATCH /owner/listings/{id} body from the same form object used
 * for creation. Reuses buildPayload so every field maps identically, then
 * applies the Edit-only rule: RESALE/BUY listings carry rent_terms: null
 * because the backend explicitly rejects terms on those types (422).
 * Remote (http) photos ride along as the gallery end-state (order = display
 * order, index 0 = cover); local device files are excluded here and
 * uploaded afterwards via uploadListingPhoto.
 */
export function buildUpdatePayload(property, options = {}) {
  const payload = buildPayload(property);
  // posted_as is immutable once created and must never be sent in PATCH
  delete payload.posted_as;
  if (payload.transaction_type === "RESALE" || payload.transaction_type === "BUY") {
    payload.rent_terms = null;
  }
  // When new local photos still need uploading, omit media end-state from the
  // initial PATCH so existing DB photos are NEVER deleted before new uploads succeed.
  if (options?.omitMediaEndState) {
    delete payload.images;
    delete payload.photos;
    delete payload.photos_expected;
  }
  return payload;
}

const _EDIT_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function _paiseToStr(paise) {
  if (paise === undefined || paise === null) return "";
  const n = Math.round(Number(paise) / 100);
  return Number.isFinite(n) ? String(n) : "";
}

function _isoToFormDate(iso) {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  if (!m) return String(iso);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) return String(iso);
  return `${d.getUTCDate()} ${_EDIT_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function _monthsToLockLabel(months) {
  if (months === undefined || months === null) return "";
  const map = { 6: "6 Months", 12: "1 Year", 24: "2 Years" };
  return map[Number(months)] || String(months);
}

function _monthsToAgreementLabel(months) {
  if (months === undefined || months === null) return "";
  const map = { 11: "11 Months", 12: "1 Year", 24: "2 Years", 36: "3 Years", 60: "5 Years" };
  return map[Number(months)] || String(months);
}

function _countChip(value, plusAt, plusLabel) {
  if (value === undefined || value === null) return "";
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  if (n >= plusAt) return plusLabel;
  return String(Math.trunc(n));
}

/**
 * Map a backend OwnerListingOut (GET /owner/listings/{id}) onto the
 * OwnerAddPropertyScreen form-state keys. This is the SOLE source for Edit
 * hydration — never the lossy display card. Every key buildPayload reads is
 * restored; approved approximations (documented):
 * - commercial subtypes collapse to the closest UI option (the forward
 *   mapper is already lossy there);
 * - bedrooms>=5 → "5"/"5+" chips, bathrooms>=4 → "4"/"4+", balconies>=3 →
 *   "3"/"3+" (exact chip cannot be inferred);
 * - available_from null → "Immediately" (step-4 validation requires a value);
 * - duplex null → "No" (create-path parity coerces null to false);
 * - numeric steppers (parking) map null → 0; other absent strings → "".
 * Returns null when detail is missing.
 */
export function toEditForm(detail) {
  if (!detail || typeof detail !== "object") return null;
  const tx = String(detail.transaction_type || "RENT").toUpperCase();
  const lookingTo = tx === "LEASE" ? "Lease" : tx === "RESALE" ? "Resale" : tx === "BUY" ? "New" : "Rent";
  const category = detail.property_type === "COMMERCIAL" ? "Commercial" : "Residential";
  const rawSubtype = typeof detail.property_subtype === "string" ? detail.property_subtype.trim() : "";
  let propertyType = "Apartment";
  if (category === "Commercial") {
    propertyType = rawSubtype || "Office";
  } else if (detail.property_type === "VILLA" || detail.property_type === "HOUSE") {
    propertyType = "Home / Villa";
  } else if (detail.property_type === "PLOT") {
    propertyType = "Plot";
  } else if (detail.property_type === "AGRICULTURAL_LAND") {
    propertyType = "Land";
  } else if (rawSubtype === "Builder Floor" || (!rawSubtype && /\bbuilder\s*floor\b/i.test(String(detail.title || "")))) {
    propertyType = "Builder Floor";
  } else if (rawSubtype === "Studio Apartment" || (!rawSubtype && /\bstudio\s*apartment\b/i.test(String(detail.title || "")))) {
    propertyType = "Studio Apartment";
  }
  const bd = detail.bedrooms;
  const bhk = category !== "Residential" || propertyType === "Plot" || propertyType === "Land"
    ? "N/A"
    : bd === 1 ? "1 BHK" : bd === 2 ? "2 BHK" : bd === 3 ? "3 BHK"
    : bd === 4 ? "4 BHK" : typeof bd === "number" && bd >= 5 ? "4+ BHK" : "";
  const terms = detail.rent_terms || {};
  const furnishingMap = { UNFURNISHED: "Unfurnished", SEMI_FURNISHED: "Semi-Furnished", FURNISHED: "Furnished" };
  const powerMap = { NONE: "None", PARTIAL: "Partial", FULL: "Full" };
  const ownershipMap = {
    FREEHOLD: "Freehold", LEASEHOLD: "Leasehold",
    COOPERATIVE_SOCIETY: "Co-operative Society", POWER_OF_ATTORNEY: "Power of Attorney",
  };
  const availMap = {
    READY_TO_MOVE: "Ready to Move", UNDER_CONSTRUCTION: "Under Construction", NEW_LAUNCH: "New Launch",
  };
  const maintMap = { MONTHLY: "Monthly", QUARTERLY: "Quarterly", YEARLY: "Yearly" };
  const tenantMap = { FAMILY: "Family", BACHELOR: "Bachelor", COMPANY: "Company", ANY: "Any" };
  const photos = Array.isArray(detail.photos) ? detail.photos : [];
  return {
    editingListingId: detail.listing_id,
    postedAs:
      String(detail.posted_as || "").trim().toUpperCase() === "MEDIATOR"
        ? "MEDIATOR"
        : "OWNER",
    lookingTo,
    category,
    propertyType,
    bhk,
    phoneNumber: detail.contact_phone || "",
    email: detail.contact_email || "",
    state: detail.state || "",
    stateCode: detail.state_code || "",
    city: detail.city || "",
    district: detail.district || "",
    locality: detail.locality || "",
    pincode: detail.pincode || "",
    subLocality: detail.sub_locality || "",
    apartmentSociety: detail.society_name || "",
    houseNo: detail.house_no || "",
    landmark: detail.landmark || "",
    // Saved RERA answer: hasRera "Yes" | "No" | "" (not answered).
    ...reraFromListing(detail),
    // Saved exact pin (null for legacy listings without one).
    propertyLocation: locationFromListing(detail),
    bedrooms: detail.bedrooms === undefined || detail.bedrooms === null ? "" : String(detail.bedrooms),
    bathrooms: _countChip(detail.bathrooms, 5, "4+"),
    balconies: _countChip(detail.balconies, 4, "3+"),
    carpetArea: detail.area_value === undefined || detail.area_value === null ? "" : String(detail.area_value),
    builtUpArea: detail.built_up_area === undefined || detail.built_up_area === null ? "" : String(detail.built_up_area),
    superBuiltUpArea: detail.super_built_up_area === undefined || detail.super_built_up_area === null
      ? "" : String(detail.super_built_up_area),
    totalFloors: detail.total_floors === undefined || detail.total_floors === null ? "" : String(detail.total_floors),
    floorOn: detail.floor_on || "",
    duplex: detail.is_duplex === true ? "Yes" : detail.is_duplex === false ? "No" : "",
    availabilityStatus: availMap[detail.construction_status] || "",
    propertyAge: detail.property_age_band || "",
    monthlyRent: _paiseToStr(detail.price_paise),
    securityDeposit: _paiseToStr(terms.security_deposit_paise),
    maintenanceCharges: _paiseToStr(terms.maintenance_paise),
    maintenanceFrequency: maintMap[terms.maintenance_period] || "",
    rentNegotiable: terms.is_negotiable === true ? "Yes" : terms.is_negotiable === false ? "No" : "",
    availableFrom: _isoToFormDate(terms.available_from),
    tenantPreference: tenantMap[terms.tenant_preference] || "",
    lockInPeriod: _monthsToLockLabel(terms.lock_in_months),
    preferredAgreementDuration: _monthsToAgreementLabel(terms.agreement_months),
    otherRooms: Array.isArray(detail.other_rooms) ? detail.other_rooms : [],
    furnishing: furnishingMap[detail.furnishing] || "",
    coveredParking: typeof detail.covered_parking === "number" ? detail.covered_parking : 0,
    openParking: typeof detail.open_parking === "number" ? detail.open_parking : 0,
    description: detail.description || "",
    ownership: ownershipMap[detail.ownership_type] || "",
    propertyFeatures: Array.isArray(detail.property_features) ? detail.property_features : [],
    selectedAmenities: Array.isArray(detail.amenities) ? detail.amenities : [],
    openSides: detail.open_sides || "",
    overlooking: detail.overlooking || "",
    powerBackup: powerMap[detail.power_backup] || "",
    propertyFacing: detail.facing || "",
    propertyName: detail.title || "",
    photosList: photos.map((p, idx) => ({
      id: p && p.id !== undefined && p.id !== null ? `remote-${p.id}` : `remote-idx-${idx}`,
      mediaId: p && p.id !== undefined && p.id !== null ? p.id : null,
      url: p && p.url ? resolveOwnerMediaUrl(p.url) : "",
      fileName: null,
      mimeType: null,
      fileSize: null,
      category: (p && p.category) || null,
      isCover: idx === 0,
    })),
  };
}

/**
 * Header (top-left) Back decision table (pure; tested).
 * The header ALWAYS exits the whole form — never steps back.
 * @returns {"confirm"|"exit-properties"|"exit-dashboard"}
 */
export function headerExitAction({ isEditing, dirty }) {
  if (dirty) return "confirm";
  return isEditing ? "exit-properties" : "exit-dashboard";
}

/**
 * Map a backend OwnerListingOut to the shape OwnerContext properties use.
 * This allows the UI components to work with both mock and live data.
 */
export function toOwnerProperty(apiListing) {
  const isRent = apiListing.price_period === "MONTHLY";
  const pType = apiListing.property_type === "COMMERCIAL" ? "Commercial" : "Apartment";
  const coverPhoto = getCleanImageUrl(
    apiListing.cover_image_url,
    pType,
    apiListing.listing_id || 0
  );

  return {
    id: String(apiListing.listing_id),
    listing_id: apiListing.listing_id,
    postedAs:
      String(apiListing.posted_as || "").trim().toUpperCase() === "MEDIATOR"
        ? "MEDIATOR"
        : "OWNER",
    title: apiListing.title,
    purpose: apiListing.transaction_type,
    category: apiListing.property_type === "COMMERCIAL" ? "Commercial" : "Residential",
    propertyType: apiListing.property_type,
    propertySubtype: apiListing.property_subtype || null,
    price: isRent ? apiListing.price_paise / 100 : apiListing.price_paise / 100,
    priceFormatted: apiListing.price_display,
    priceUnit: isRent ? "/ month" : "",
    state: apiListing.state || "",
    stateCode: apiListing.state_code || "",
    district: apiListing.district || "",
    city: apiListing.city || "",
    locality: apiListing.locality || "",
    subLocality: apiListing.sub_locality || "",
    pincode: apiListing.pincode || "",
    address: apiListing.address_line || "",
    // Saved exact map pin (null for legacy listings without one).
    location: locationFromListing(apiListing),
    // RERA (number / "Not registered" / null) and photo-upload readiness.
    reraLabel: reraDisplay(apiListing),
    photoUploadPending: apiListing.photo_upload_pending === true,
    builtUpArea: apiListing.area_value ? `${apiListing.area_value} ${apiListing.area_unit || "sqft"}` : "",
    bedrooms: apiListing.bedrooms !== null ? String(apiListing.bedrooms) : "",
    bathrooms: apiListing.bathrooms !== null ? String(apiListing.bathrooms) : "",
    // Full detail fields for the owner preview modal (previously dropped).
    balconies: apiListing.balconies != null ? String(apiListing.balconies) : "",
    bhk: apiListing.bedrooms != null ? String(apiListing.bedrooms) : "",
    carpetArea:
      apiListing.built_up_area != null && apiListing.area_value != null &&
      apiListing.area_value !== apiListing.built_up_area
        ? `${apiListing.area_value} ${apiListing.area_unit || "sqft"}`
        : "",
    superBuiltUpArea: apiListing.super_built_up_area ? `${apiListing.super_built_up_area} sqft` : "",
    furnishing: apiListing.furnishing
      ? { SEMI_FURNISHED: "Semi-Furnished", FURNISHED: "Furnished", UNFURNISHED: "Unfurnished" }[apiListing.furnishing] || apiListing.furnishing
      : "",
    floor: apiListing.floor_on || "",
    totalFloors: apiListing.total_floors != null ? String(apiListing.total_floors) : "",
    facing: apiListing.facing || "",
    propertyAge: apiListing.property_age_band || "",
    coveredParking: apiListing.covered_parking ?? null,
    openParking: apiListing.open_parking ?? null,
    deposit: apiListing.rent_terms?.security_deposit_paise ? apiListing.rent_terms.security_deposit_paise / 100 : null,
    maintenance: apiListing.rent_terms?.maintenance_paise ? apiListing.rent_terms.maintenance_paise / 100 : null,
    availableFrom: apiListing.rent_terms?.available_from || "",
    amenities: (apiListing.amenities || []).map((a) => (typeof a === "string" ? a : a?.name || a?.label)).filter(Boolean),
    photos: (apiListing.photos || []).map((p) => ({ url: resolveOwnerMediaUrl(p.url), category: p.category })),
    // UI status buckets mirror the backend state machine: terminal
    // SOLD/RENTED/LEASED read as closed (off-market); only VERIFIED+AVAILABLE
    // is active. PENDING/REJECTED/CLOSED/EXPIRED keep their own buckets.
    status: (() => {
      const l = apiListing.listing_status;
      if (l === "CLOSED" || l === "SOLD" || l === "RENTED" || l === "LEASED") return "closed";
      if (l === "EXPIRED") return "expired";
      if (apiListing.verification_status === "REJECTED") return "rejected";
      return apiListing.verification_status === "VERIFIED" ? "active" : "pending";
    })(),
    verification_status: apiListing.verification_status,
    listing_status: apiListing.listing_status,
    removed: apiListing.removed === true,
    images:
      Array.isArray(apiListing.gallery) && apiListing.gallery.length
        ? apiListing.gallery.map(resolveOwnerMediaUrl).filter(Boolean)
        : coverPhoto
        ? [resolveOwnerMediaUrl(coverPhoto)]
        : [],
    coverPhoto: resolveOwnerMediaUrl(coverPhoto),
    description: apiListing.description || "",
    // Enquiry/visit totals come from the backend's owner-scoped counters
    // (all statuses); views have no backend counter yet. `calls` is the
    // backend's all-time Call-button tap count (contract §B, counts only —
    // no buyer identity). null until the backend sends the counter, so the
    // detail modal can hide it honestly instead of showing a fake zero.
    views: 0,
    enquiries: typeof apiListing.enquiry_count === "number" ? apiListing.enquiry_count : 0,
    visits: typeof apiListing.visit_count === "number" ? apiListing.visit_count : 0,
    calls: typeof apiListing.call_count === "number" ? apiListing.call_count : null,
    // Of those taps, how many came from agents (counts only, no identities).
    agentCalls: typeof apiListing.agent_call_count === "number" ? apiListing.agent_call_count : null,
  };
}
