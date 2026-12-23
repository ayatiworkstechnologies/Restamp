import assert from "node:assert/strict";
import fs, { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path, { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { applyRoleImports, stageApiClient, stageRoleDeps } from "./lib/stageRoleDeps.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");
const SRC = join(APP_ROOT, "src");

const tmp = mkdtempSync(join(tmpdir(), "posted-as-mobile-test-"));
stageRoleDeps(tmp);
stageApiClient(tmp);
copyFileSync(join(SRC, "shared", "api", "mappers.js"), join(tmp, "mappers.js"));
copyFileSync(join(SRC, "shared", "api", "visits.js"), join(tmp, "visits.js"));
copyFileSync(join(SRC, "features", "buyer", "api", "enquiries.js"), join(tmp, "enquiries.js"));
copyFileSync(join(SRC, "features", "owner", "api", "owner.js"), join(tmp, "owner.js"));
copyFileSync(join(SRC, "features", "reva", "services", "chatService.js"), join(tmp, "chatService.js"));

for (const name of ["owner.js", "enquiries.js", "visits.js", "chatService.js"]) {
  const full = join(tmp, name);
  const src = readFileSync(full, "utf8")
    .replace(/from "[^"]*config\/api(\.js)?"/g, 'from "./api.js"')
    .replace(/from "[^"]*client(\.js)?"/g, 'from "./client.js"')
    .replace(/from "[^"]*mappers(\.js)?"/g, 'from "./mappers.js"')
    .replace(/from "\.\/buyerMode(\.js)?"/g, 'from "./buyerMode.js"')
    .replace(/from "\.\.\/\.\.\/features\/buyer\/api\/buyerMode(\.js)?"/g, 'from "./buyerMode.js"');
  writeFileSync(full, src);
}
applyRoleImports(tmp, ["owner.js", "enquiries.js", "visits.js", "chatService.js"]);

const imp = (file) => import(pathToFileURL(join(tmp, file)).href);

try {
  const { buildPayload, buildUpdatePayload, toEditForm, toOwnerProperty } = await imp("owner.js");
  const { toUiProperty } = await imp("mappers.js");
  const { enquirySenderLabel, toUiEnquiry } = await imp("enquiries.js");
  const { toUiVisit } = await imp("visits.js");
  const { getLocalAiReply } = await imp("chatService.js");
  const {
    contactActionLabel,
    contactRoleLabel,
    formatPostedByBadge,
    MEDIATOR_DISCLOSURE_TEXT,
    POSTED_AS_OPTIONS,
  } = await import(pathToFileURL(join(SRC, "shared", "utils", "propertyClassification.js")).href);

  let passed = 0;
  const check = (name, fn) => {
    fn();
    passed += 1;
    console.log(`ok - ${name}`);
  };

  const baseProperty = {
    title: "3 BHK Home",
    lookingTo: "Resale",
    purpose: "Resale",
    category: "Residential",
    propertyType: "Home / Villa",
    bhk: "3 BHK",
    state: "Tamil Nadu",
    stateCode: "TN",
    district: "Chennai",
    city: "Chennai",
    locality: "Adyar",
    pincode: "600020",
    price: 12000000,
    carpetArea: "1800 sq.ft",
    bedrooms: "3",
    bathrooms: "3",
    propertyLocation: { latitude: 13.0067, longitude: 80.2572 },
    contact: { phone: "+919876543210", email: "" },
  };

  check("create payload includes posted_as OWNER or MEDIATOR while preserving contact_phone", () => {
    const ownerPayload = buildPayload({ ...baseProperty, postedAs: "OWNER" });
    assert.equal(ownerPayload.posted_as, "OWNER");
    assert.equal(ownerPayload.contact_phone, "+919876543210");

    const mediatorPayload = buildPayload({ ...baseProperty, postedAs: "MEDIATOR" });
    assert.equal(mediatorPayload.posted_as, "MEDIATOR");
    assert.equal(mediatorPayload.contact_phone, "+919876543210");
  });

  check("update payload strips posted_as (immutable after creation)", () => {
    const patch = buildUpdatePayload({ ...baseProperty, postedAs: "MEDIATOR" });
    assert.equal("posted_as" in patch, false);
    assert.equal(patch.contact_phone, "+919876543210");
  });

  check("toEditForm and toOwnerProperty preserve posted_as classification", () => {
    const detail = {
      listing_id: 91,
      posted_as: "MEDIATOR",
      title: "3 BHK Villa",
      transaction_type: "RESALE",
      property_type: "VILLA",
      price_paise: 1250000000,
      price_period: "TOTAL",
      price_display: "₹1.25 Cr",
      verification_status: "VERIFIED",
      listing_status: "AVAILABLE",
      locality: "Velachery",
      city: "Chennai",
      pincode: "600042",
      contact_phone: "+919111122222",
      bedrooms: 3,
      bathrooms: 3,
      area_value: 1700,
      area_unit: "sqft",
    };

    const form = toEditForm(detail);
    assert.equal(form.postedAs, "MEDIATOR");
    assert.equal(form.phoneNumber, "+919111122222");

    const card = toOwnerProperty(detail);
    assert.equal(card.postedAs, "MEDIATOR");
  });

  check("buyer listing, enquiry, and visit mappers propagate posted_as", () => {
    const uiCard = toUiProperty({
      listing_id: 12,
      posted_as: "MEDIATOR",
      title: "3 BHK Apartment",
      price_paise: 950000000,
      price_display: "₹95 L",
      transaction_type: "BUY",
      property_type: "APARTMENT",
      locality: "Anna Nagar",
      city: "Chennai",
      pincode: "600040",
      location_label: "Anna Nagar, Chennai",
    });
    assert.equal(uiCard.postedAs, "MEDIATOR");

    const uiEnquiry = toUiEnquiry({
      id: 5,
      property_listing_id: 12,
      status: "NEW",
      listing: { title: "3 BHK Apartment", posted_as: "MEDIATOR", price_display: "₹95 L" },
    });
    assert.equal(uiEnquiry.postedAs, "MEDIATOR");
    assert.equal(enquirySenderLabel("OWNER", uiEnquiry.postedAs), "Mediator");
    assert.equal(enquirySenderLabel("OWNER", "OWNER"), "Owner");

    const uiVisit = toUiVisit({
      id: 7,
      property_listing_id: 12,
      status: "PENDING",
      initiator: "BUYER",
      scheduled_at: "2027-01-01T10:00:00Z",
      listing: { title: "3 BHK Apartment", posted_as: "MEDIATOR" },
    });
    assert.equal(uiVisit.postedAs, "MEDIATOR");
  });

  check("classification helpers and Reva EN/TA answers match specification", () => {
    assert.equal(POSTED_AS_OPTIONS.length, 2);
    assert.equal(formatPostedByBadge("OWNER"), "POSTED BY OWNER");
    assert.equal(formatPostedByBadge("MEDIATOR"), "POSTED BY MEDIATOR");
    assert.equal(contactActionLabel("OWNER"), "Contact Owner");
    assert.equal(contactActionLabel("MEDIATOR"), "Contact Mediator");
    assert.equal(contactRoleLabel("MEDIATOR"), "Mediator");
    assert.match(MEDIATOR_DISCLOSURE_TEXT, /Listed by a Mediator on behalf of the owner/i);

    const en = getLocalAiReply("What is the difference between posted by owner and mediator?", "Buyer", "en");
    assert.match(en.text, /POSTED BY MEDIATOR/i);

    const ta = getLocalAiReply("மத்தியஸ்தர் மற்றும் உரிமையாளர் தரகு விவரம்", "Buyer", "ta");
    assert.match(ta.text, /POSTED BY MEDIATOR/i);
  });

  check("OwnerAddPropertyScreen wires Step 1 mandatory selector, locked edit state, and drafts", () => {
    const src = fs.readFileSync(
      path.join(APP_ROOT, "src/features/owner/screens/OwnerAddPropertyScreen.js"),
      "utf8"
    );
    assert.match(src, /Who are you posting this property as\?/);
    assert.match(src, /Locked after creation/);
    assert.match(src, /collectFormSnapshot\s*=\s*\(\)\s*=>\s*\(\{\s*postedAs,/);
    assert.match(src, /editSnapshotOf\s*=\s*\(form,\s*step\)\s*=>\s*\(\{\s*postedAs:/);
  });

  console.log(`posted-as-classification.test.mjs: ${passed} checks passed`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
