/**
 * Backend card -> legacy UI property shape (Phase 2).
 * Every key below is either authoritative backend data or an explicit,
 * documented UI fallback. Fields the backend does not send (rating,
 * furnishing) stay undefined — never sample values.
 */
export const PROPERTY_TYPE_FALLBACK_IMAGES = {
  Apartment: [
    "https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=1000&q=80",
  ],
  Villa: [
    "https://images.unsplash.com/photo-1613490493576-7fde63acd811?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1613977257363-707ba9348227?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1000&q=80",
  ],
  House: [
    "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1580587771525-78b9dba3b914?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1000&q=80",
  ],
  Plot: [
    "https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1000&q=80",
  ],
  Commercial: [
    "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1497366811353-6870744d04b2?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1000&q=80",
  ],
};

const FALLBACK_IMAGE = PROPERTY_TYPE_FALLBACK_IMAGES.Apartment[0];

const CONSTRUCTION_LABELS = {
  READY_TO_MOVE: "Ready to move",
  UNDER_CONSTRUCTION: "Under Construction",
  NEW_LAUNCH: "New Launch",
};

export function titleCaseType(t, subtype) {
  if (typeof subtype === "string" && subtype.trim()) {
    return subtype.trim();
  }
  if (!t) return "Apartment";
  const upper = String(t).trim().toUpperCase();
  if (upper === "HOUSE") return "House";
  if (upper === "AGRICULTURAL_LAND") return "Land";
  const lower = upper.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export const STANDARD_PROPERTY_TYPES = [
  "Apartment",
  "Home / Villa",
  "Builder Floor",
  "Plot",
  "Land",
  "Studio Apartment",
  "Commercial",
];

export function canonicalPropertyTypeLabel(t, subtype) {
  const upper = String(t || "").trim().toUpperCase();
  const sub = String(subtype || "").trim().toLowerCase();
  if (upper === "HOUSE" || upper === "VILLA" || upper === "HOME" || upper === "HOME_VILLA") {
    return "Home / Villa";
  }
  if (upper === "APARTMENT") {
    if (sub.includes("builder floor")) return "Builder Floor";
    if (sub.includes("studio")) return "Studio Apartment";
    return "Apartment";
  }
  if (upper === "PLOT") return "Plot";
  if (upper === "AGRICULTURAL_LAND" || upper === "LAND") return "Land";
  if (upper === "COMMERCIAL") return "Commercial";
  return titleCaseType(t, subtype);
}
// ONLY on confident patterns, leaving everything else as text for the
// backend multi-term matcher. Rules:
// - BHK: "<digit> bhk" (1-9) -> bedrooms. Nothing else is inferred.
// - Price: "under|below|max|up to <number> <unit>" -> max_price_paise,
//   "above|over|min|more than <number> <unit>" -> min_price_paise, with
//   lakh(lac)/crore/cr/k units. Unit-less numbers are ambiguous -> kept.
// - Type: standalone villa/apartment/flat/commercial/plot only. house/home
//   are ambiguous in titles (e.g. "Home ECR starter") -> kept as text.
// - Stopwords (in/near/at/for/...) are dropped from the text remainder.
// - Ambiguous input keeps normal text search; explicit UI selections always
//   win and are applied by the caller, never here.
const SMART_STOPWORDS = new Set([
  "in", "near", "at", "for", "with", "and", "the", "a", "an", "of", "to",
  "from", "on", "by",
]);
const SMART_TYPE_WORDS = {
  villa: "VILLA",
  apartment: "APARTMENT",
  flat: "APARTMENT",
  commercial: "COMMERCIAL",
  plot: "PLOT",
};
const SMART_PRICE_UNITS = {
  lakh: 100000, lakhs: 100000, lac: 100000, lacs: 100000, l: 100000,
  crore: 10000000, crores: 10000000, cr: 10000000, crs: 10000000,
  k: 1000, thousand: 1000, thousands: 1000,
};

// Localities people often type without spaces or dots ("annanagar",
// "tnagar"). Matched on the compact form and rewritten to the listed name so
// the every-word text search still finds them.
const SMART_LOCALITY_ALIASES = {
  annanagar: "anna nagar",
  tnagar: "t. nagar",
  kknagar: "kk nagar",
  ashoknagar: "ashok nagar",
  besantnagar: "besant nagar",
};

// Compact locality spellings -> listed names. Checks a word on its own and
// joined with the next one ("t.nagar", "t nagar", "annanagar").
export function normalizeLocalityAliases(text) {
  const toks = String(text || "").split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const one = toks[i].toLowerCase().replace(/\./g, "");
    const two = i + 1 < toks.length ? one + toks[i + 1].toLowerCase().replace(/\./g, "") : null;
    if (two && SMART_LOCALITY_ALIASES[two]) {
      // Already written as the listed name: keep the user's own casing.
      const asTyped = `${toks[i]} ${toks[i + 1]}`;
      out.push(asTyped.toLowerCase() === SMART_LOCALITY_ALIASES[two] ? asTyped : SMART_LOCALITY_ALIASES[two]);
      i++;
    } else if (SMART_LOCALITY_ALIASES[one]) {
      out.push(SMART_LOCALITY_ALIASES[one]);
    } else {
      out.push(toks[i]);
    }
  }
  return out.join(" ");
}

export function parseSmartQuery(text) {
  const out = { q: "", bedrooms: null, property_type: null, min_price_paise: null, max_price_paise: null };
  const cleaned = String(text || "").trim().replace(/\s+/g, " ");
  if (!cleaned) return out;
  let working = ` ${cleaned.toLowerCase()} `;

  // Price bounds first (they consume their unit words).
  const priceRe =
    /\b(under|below|max|up\s*to|upto|less\s*than|above|over|min|more\s*than)\s*([\d]+(?:\.[\d]+)?)\s*(lakhs|lakh|lacs|lac|crores|crore|crs|cr|thousands|thousand|k|l)\b/g;
  working = working.replace(priceRe, (m, dir, num, unit) => {
    const rupees = parseFloat(num) * (SMART_PRICE_UNITS[unit] || 0);
    if (!Number.isFinite(rupees) || rupees <= 0) return m;
    const paise = Math.round(rupees * 100);
    if (/^(under|below|max|up|upto|less)/.test(dir.replace(/\s+/g, ""))) {
      if (out.max_price_paise == null) out.max_price_paise = paise;
    } else {
      if (out.min_price_paise == null) out.min_price_paise = paise;
    }
    return " ";
  });

  // BHK count.
  working = working.replace(/\b([1-9])\s*bhk\b/g, (m, n) => {
    if (out.bedrooms == null) out.bedrooms = parseInt(n, 10);
    return " ";
  });

  // Property type (conservative word list only).
  working = working.replace(/\b(villa|apartment|flat|commercial|plot)\b/g, (m, w) => {
    if (out.property_type == null) out.property_type = SMART_TYPE_WORDS[w];
    return " ";
  });

  working = ` ${normalizeLocalityAliases(working)} `;

  // Stopwords, then re-join the confident remainder as text.
  const words = working
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w && !SMART_STOPWORDS.has(w));
  out.q = words.join(" ");
  return out;
}

export function getCleanImageUrl(url, propertyType = "Apartment", seed = 0) {
  if (
    url &&
    typeof url === "string" &&
    url.startsWith("http") &&
    !url.includes("seed.local")
  ) {
    return url;
  }
  // No stock/fallback photographs: return null so callers render no image
  // instead of presenting a stock photo as the property's picture.
  return null;
}

export function toUiProperty(card) {
  const areaNum = card.area_value ?? undefined;
  const pType = titleCaseType(card.property_type, card.property_subtype);
  const image = getCleanImageUrl(card.cover_image_url, pType, card.listing_id || 0);

  return {
    id: card.listing_id,
    title: card.title,
    price: card.price_display,
    pricePeriod: "",
    rawPrice: Math.round(card.price_paise / 100),
    rating: undefined, // no backend rating exists; the detail sheet hides the badge
    location: card.location_label,
    // Structured location (Pan-India geo filters & address display).
    locality: card.locality || undefined,
    subLocality: card.sub_locality || undefined,
    city: card.city || undefined,
    district: card.district || undefined,
    state: card.state || undefined,
    stateCode: card.state_code || undefined,
    pincode: card.pincode || undefined,
    address: card.address_line || card.location_label,
    beds: card.bedrooms ?? undefined,
    baths: card.bathrooms ?? undefined,
    sqft: areaNum != null ? areaNum.toLocaleString("en-IN") : undefined,
    // Backend unit for `sqft` (e.g. "sqft"); undefined when not sent.
    areaUnit: card.area_unit || undefined,
    isVerified: true, // server guarantees VERIFIED
    badge: card.badge || "Verified",
    // Real value only: the buyer API sends no furnishing today, so this is
    // usually undefined and the detail sheet says "Not specified".
    furnishing: card.furnishing || undefined,
    constructionStatus: CONSTRUCTION_LABELS[card.construction_status] || undefined,
    image,
    photoCount:
      typeof card.photo_count === "number" && Number.isFinite(card.photo_count)
        ? Math.max(0, Math.floor(card.photo_count))
        : Array.isArray(card.gallery)
        ? card.gallery.filter((u) => typeof u === "string" && u.trim() !== "").length
        : 0,
    description: card.description || undefined,
    type: pType,
    propertyTypeLabel: card.property_type_label || canonicalPropertyTypeLabel(card.property_type, card.property_subtype),
    propertyTypeCode: card.property_type || undefined,
    propertySubtype: card.property_subtype || undefined,
    transactionType: card.transaction_type,
    postedAs:
      String(card.posted_as || "").trim().toUpperCase() === "MEDIATOR"
        ? "MEDIATOR"
        : "OWNER",
    backendId: card.listing_id,
    contactAccessible: card.contact_accessible ?? null,
    contactAccessReason: card.contact_access_reason ?? null,
    // Safe owner display name from the backend detail response (null when
    // the owner has no safe saved name). Never a phone number — the server
    // sanitizes it. Callers fall back to a neutral label when absent.
    ownerName:
      typeof card.owner_name === "string" && card.owner_name.trim() !== ""
        ? card.owner_name
        : undefined,
  };
}

// UI filter state -> GET /buyer/listings query params. Returns plain object.
// Rupee budgets (preset and/or numeric, Infinity allowed) are merged then converted
// to paise: effective floor = max of the two, effective ceiling = min of the two.
export function buildListingParams(ui, page, pageSize) {
  const params = { page, page_size: pageSize };
  const dealMap = {
    Buy: "BUY",
    Resale: "RESALE",
    Rent: "RENT",
    Lease: "LEASE",
    BUY: "BUY",
    RESALE: "RESALE",
    RENT: "RENT",
    LEASE: "LEASE",
  };
  const dealVal = ui.dealTab || ui.dealType;
  if (dealVal && dealMap[dealVal]) params.deal = dealMap[dealVal];

  const typeMap = {
    Apartment: "APARTMENT",
    Apartments: "APARTMENT",
    Flat: "APARTMENT",
    "Builder Floor": "BUILDER_FLOOR",
    "Studio Apartment": "STUDIO_APARTMENT",
    "Home / Villa": "HOME_VILLA",
    Villa: "VILLA",
    Villas: "HOME_VILLA",
    House: "HOME_VILLA",
    Home: "HOUSE",
    "Independent House": "HOME_VILLA",
    Commercial: "COMMERCIAL",
    Plot: "PLOT",
    Plots: "PLOT",
    Land: "AGRICULTURAL_LAND",
    APARTMENT: "APARTMENT",
    BUILDER_FLOOR: "BUILDER_FLOOR",
    STUDIO_APARTMENT: "STUDIO_APARTMENT",
    VILLA: "VILLA",
    HOUSE: "HOUSE",
    HOME: "HOME",
    HOME_VILLA: "HOME_VILLA",
    COMMERCIAL: "COMMERCIAL",
    PLOT: "PLOT",
    LAND: "AGRICULTURAL_LAND",
    AGRICULTURAL_LAND: "AGRICULTURAL_LAND",
  };
  const typeVal = ui.selectedType || ui.propertyType;
  if (typeVal && typeVal !== "All Types" && typeMap[typeVal]) {
    params.property_type = typeMap[typeVal];
  }
  if (ui.searchQuery && ui.searchQuery.trim()) {
    // Backend searches title/description/locality/address/city; locality-only chips also map here.
    // Normalized lightly (trim + collapse repeats): the backend splits terms
    // and requires every term, so "  villa   anna " behaves like "villa anna".
    params.q = normalizeLocalityAliases(ui.searchQuery.trim().replace(/\s+/g, " "));
  } else if (ui.locality && String(ui.locality).trim()) {
    params.locality = String(ui.locality).trim();
  }
  if (ui.state && String(ui.state).trim()) params.state = String(ui.state).trim();
  if (ui.district && String(ui.district).trim()) params.district = String(ui.district).trim();
  if (ui.city && String(ui.city).trim()) params.city = String(ui.city).trim();
  if (ui.pincode && String(ui.pincode).trim()) params.pincode = String(ui.pincode).trim();
  if (ui.bhk === "4+ BHK") params.bedrooms_min = 4;
  else if (ui.bhk && ui.bhk !== "All BHK") {
    const n = parseInt(ui.bhk, 10);
    if (!Number.isNaN(n)) params.bedrooms = n;
  }
  // Construction status has a real backend filter (exact canonical match).
  // Unknown labels are omitted (never invented); the screens keep their
  // client-side pass as a second layer for legacy shapes.
  const statusMap = {
    "Ready to move": "READY_TO_MOVE",
    "Under Construction": "UNDER_CONSTRUCTION",
    "New Launch": "NEW_LAUNCH",
    READY_TO_MOVE: "READY_TO_MOVE",
    UNDER_CONSTRUCTION: "UNDER_CONSTRUCTION",
    NEW_LAUNCH: "NEW_LAUNCH",
  };
  const statusVal = ui.constructionStatus || ui.status;
  if (statusVal && statusVal !== "All Status" && statusMap[statusVal]) {
    params.construction_status = statusMap[statusVal];
  }
  // UI budgets are rupees; API takes paise.
  const lo = Math.max(ui.presetMinRupees || 0, ui.minRupees || 0, ui.budgetMin || 0);
  const rawHi = Math.min(
    ui.presetMaxRupees == null ? Infinity : ui.presetMaxRupees,
    ui.maxRupees == null ? Infinity : ui.maxRupees,
    ui.budgetMax == null ? Infinity : ui.budgetMax
  );
  if (lo > 0) params.min_price_paise = Math.round(lo * 100);
  if (rawHi < Infinity) params.max_price_paise = Math.round(rawHi * 100);
  const sortMap = {
    relevance: "relevance",
    price_asc: "price_asc",
    price_desc: "price_desc",
    area_desc: "area_desc",
    rating: "relevance",
  };
  params.sort = sortMap[ui.sort] || "relevance";
  return params;
}

export const __testables = { titleCaseType, CONSTRUCTION_LABELS, FALLBACK_IMAGE };
