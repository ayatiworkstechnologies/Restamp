import { readFileSync, mkdtempSync, copyFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stageRoleDeps, applyRoleImports, stageApiClient } from "./lib/stageRoleDeps.mjs";
import { isRenderableImageUri, isLocalImageUri, isRemoteImageUri } from "../src/shared/utils/imageUri.js";
import { groupGalleryPhotos, UNCATEGORIZED_GROUP } from "../src/features/buyer/utils/galleryPhotos.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const tmp = mkdtempSync(path.join(tmpdir(), "phase-c-test-"));
stageRoleDeps(tmp);
stageApiClient(tmp);
copyFileSync(path.join(root, "src/shared/api/mappers.js"), path.join(tmp, "mappers.js"));
copyFileSync(path.join(root, "src/shared/utils/propertyLocationCore.js"), path.join(tmp, "propertyLocationCore.js"));
copyFileSync(path.join(root, "src/features/buyer/api/listings.js"), path.join(tmp, "listings.js"));
writeFileSync(
  path.join(tmp, "listings.js"),
  readFileSync(path.join(tmp, "listings.js"), "utf8")
    .replace(/from "[^"]*client(\.js)?"/g, 'from "./client.js"')
    .replace(/from "[^"]*mappers(\.js)?"/g, 'from "./mappers.js"')
    .replace(/from "[^"]*propertyLocationCore(\.js)?"/g, 'from "./propertyLocationCore.js"')
);
applyRoleImports(tmp, ["listings.js"]);
const { fetchListingDetail } = await import(pathToFileURL(path.join(tmp, "listings.js")).href);

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

// 1. SafeImage / URI handling: remote + local URIs allowed, seed.local/empty blocked
check("C1 isRenderableImageUri allows http(s) and local device/preview URIs",
  isRenderableImageUri("https://cdn.example/a.jpg")
  && isRenderableImageUri("http://192.168.1.182:8000/media/1/a.jpg")
  && isRenderableImageUri("file:///var/mobile/photo.jpg")
  && isRenderableImageUri("content://media/external/images/media/99")
  && isRenderableImageUri("ph://ASSET-123")
  && isRenderableImageUri("assets-library://asset/asset.JPG")
  && isRenderableImageUri("blob:http://localhost:8081/1234")
  && isRenderableImageUri("data:image/jpeg;base64,/9j/4AAQ")
  && isLocalImageUri("file:///tmp/x.jpg")
  && isRemoteImageUri("https://cdn.example/a.jpg"));

check("C2 isRenderableImageUri rejects empty, non-image, and seed.local URIs",
  !isRenderableImageUri("")
  && !isRenderableImageUri("   ")
  && !isRenderableImageUri("https://seed.local/a.jpg")
  && !isRenderableImageUri("ftp://example.com/a.jpg")
  && !isRenderableImageUri(null));

// 2. Gallery grouping preserves exact categories & removes index-based guessing
const mixedOwnerPhotos = [
  { id: "p1", url: "file:///tmp/1.jpg", category: "Kitchen", isCover: true },
  { id: "p2", url: "content://media/2.jpg", category: "Balcony", isCover: false },
  { id: "p3", url: "file:///tmp/3.jpg", category: "Kitchen", isCover: false },
  { id: "p4", url: "file:///tmp/4.jpg", category: null, isCover: false },
];
const groupedOwner = groupGalleryPhotos(mixedOwnerPhotos);
check("C3 Owner review preserves all 4 local photos with real categories & Photos for uncategorized",
  groupedOwner.allFlattenedPhotos.length === 4
  && groupedOwner.categorizedSections.map((s) => s.id).join(",") === "Kitchen,Balcony,Photos"
  && groupedOwner.categorizedSections[0].photos.length === 2
  && groupedOwner.categorizedSections[1].photos.length === 1
  && groupedOwner.categorizedSections[2].photos.length === 1);

// Legacy string URLs must NEVER be guessed as Exterior/Living Room/Bedroom by position!
const legacyUrls = [
  "https://cdn.test/1.jpg",
  "https://cdn.test/2.jpg",
  "https://cdn.test/3.jpg",
];
const groupedLegacy = groupGalleryPhotos(legacyUrls);
check("C4 legacy category-less URLs group under Photos (never guessed by index)",
  groupedLegacy.allFlattenedPhotos.length === 3
  && groupedLegacy.categorizedSections.length === 1
  && groupedLegacy.categorizedSections[0].id === UNCATEGORIZED_GROUP);

const modalSrc = readFileSync(path.join(root, "src/features/buyer/components/PropertyGalleryModal.js"), "utf8");
check("C5 PropertyGalleryModal has no fallbackCategorySequence index inference",
  !modalSrc.includes("fallbackCategorySequence"));

// 3. Buyer fetchListingDetail preserves structured photo metadata alongside gallery
const origFetch = globalThis.fetch;
const mockPayload = {
  listing_id: 91,
  title: "2 BHK Kitchen-First Flat",
  price_paise: 500000000,
  price_period: "TOTAL",
  price_display: "₹50 L",
  transaction_type: "BUY",
  property_type: "APARTMENT",
  locality: "Anna Nagar",
  city: "Chennai",
  pincode: "600040",
  location_label: "Anna Nagar, Chennai 600040",
  verification_status: "VERIFIED",
  listing_status: "AVAILABLE",
  cover_image_url: "/media/91/kitchen.jpg",
  photo_count: 2,
  gallery: ["/media/91/kitchen.jpg", "/media/91/balcony.jpg"],
  photos: [
    { id: 10, url: "/media/91/kitchen.jpg", category: "Kitchen", order_index: 0, is_cover: true },
    { id: 11, url: "/media/91/balcony.jpg", category: "Balcony", order_index: 1, is_cover: false },
  ],
};
globalThis.fetch = async () => ({
  ok: true,
  status: 200,
  json: async () => mockPayload,
  text: async () => JSON.stringify(mockPayload),
});
const detail = await fetchListingDetail(91);
globalThis.fetch = origFetch;
check("C6 fetchListingDetail preserves structured photos & categories",
  Array.isArray(detail.photos) && detail.photos.length === 2
  && detail.photos[0].category === "Kitchen" && detail.photos[0].isCover === true
  && detail.photos[1].category === "Balcony" && detail.photos[1].isCover === false
  && detail.photoCount === 2 && detail.gallery.length === 2);

if (failures > 0) process.exit(1);
