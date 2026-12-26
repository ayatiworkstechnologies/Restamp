// Regression tests for Add Property navigation entry isolation, draft separation,
// and step scroll-to-top guarantees.
// Run with: node scripts/add-property-navigation-scroll-drafts.test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stageRoleDeps, applyRoleImports , stageApiClient } from "./lib/stageRoleDeps.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = join(ROOT, "..");
const SRC = join(APP_ROOT, "src");

const tmp = mkdtempSync(join(tmpdir(), "add-prop-nav-scroll-"));
stageRoleDeps(tmp);
copyFileSync(join(SRC, "features", "owner", "api", "owner.js"), join(tmp, "owner.js"));
stageApiClient(tmp);
copyFileSync(join(SRC, "shared", "api", "mappers.js"), join(tmp, "mappers.js"));
copyFileSync(
  join(SRC, "features", "owner", "utils", "addPropertyScroll.js"),
  join(tmp, "addPropertyScroll.js")
);
writeFileSync(
  join(tmp, "owner.js"),
  readFileSync(join(tmp, "owner.js"), "utf8")
    .replace(/from "[^"]*client(\.js)?"/g, 'from "./client.js"')
    .replace(/from "[^"]*mappers(\.js)?"/g, 'from "./mappers.js"')
);
applyRoleImports(tmp, ["owner.js"]);

const {
  freshAddParams,
  draftResumeParams,
  editListingParams,
  resolveAddPropertyMode,
  resolveEditingListingId,
} = await import(pathToFileURL(join(tmp, "owner.js")).href);
const { scrollScrollViewToTop } = await import(pathToFileURL(join(tmp, "addPropertyScroll.js")).href);

const readSrc = (rel) => readFileSync(join(SRC, rel), "utf8");
const ownerNavSrc = readSrc("features/owner/navigation/OwnerNavigator.js");
const addScreenSrc = readSrc("features/owner/screens/OwnerAddPropertyScreen.js");
const dashboardSrc = readSrc("features/owner/screens/OwnerDashboardScreen.js");
const propertiesSrc = readSrc("features/owner/screens/OwnerPropertiesScreen.js");
const homeSrc = readSrc("features/buyer/screens/HomeScreen.js");
const menuSrc = readSrc("features/buyer/screens/MenuScreen.js");
const revaSrc = readSrc("features/reva/components/RevaChatbot.js");
const publishSuccessSrc = readSrc("features/owner/screens/OwnerPublishSuccessScreen.js");
const usersSrc = readSrc("shared/api/users.js");

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failures += 1;
    console.log(`FAIL - ${name} :: ${e.message}`);
  }
}

// 1. Bottom + always starts a new property even when drafts exist
check("1. Bottom + tabPress forces freshAddParams (mode='create', draftId=null)", () => {
  const addIdx = ownerNavSrc.indexOf('name="Add"');
  const nextIdx = ownerNavSrc.indexOf("<Tab.Screen", addIdx + 1);
  const block = ownerNavSrc.slice(addIdx, nextIdx === -1 ? undefined : nextIdx);
  assert.ok(block.includes('initialParams={{ mode: "create" }}'));
  assert.ok(block.includes("tabPress"));
  assert.ok(block.includes("e.preventDefault()"));
  assert.ok(block.includes('navigation.navigate("Add", freshAddParams())'));
  const mergedOverDraft = { ...draftResumeParams(42, { id: 42 }), ...freshAddParams() };
  assert.deepEqual(resolveAddPropertyMode(mergedOverDraft), {
    mode: "create",
    listingId: null,
    draftId: null,
  });
});

// 2. Menu / Buyer Home / Reva / enterOwnerFlow Post Property always start create
check("2. Buyer Home, Menu, Reva, and enterOwnerFlow start create (never drafts)", () => {
  assert.ok(homeSrc.includes('enterOwnerFlow(navigation, auth, "Add", freshAddParams())'));
  assert.ok(revaSrc.includes('enterOwnerFlow(navigationRef, auth, "Add", freshAddParams())'));
  assert.ok(menuSrc.includes('enterOwnerFlow(navigation, auth, "Dashboard")'));
  assert.ok(usersSrc.includes('ownerScreen === "Add" && !ownerParams'));
  assert.ok(usersSrc.includes('mode: "create"'));
  assert.ok(publishSuccessSrc.includes("params: freshAddParams()"));
});

// 3. Owner dashboard & My Properties Post Property CTAs use freshAddParams
check("3. OwnerDashboard and OwnerProperties Add CTAs use freshAddParams", () => {
  assert.ok(dashboardSrc.includes('navigation.navigate("Add", freshAddParams())'));
  assert.ok(propertiesSrc.includes('onPress={() => navigation.navigate("Add", freshAddParams())}'));
  assert.ok(propertiesSrc.includes('onAdd={() => navigation.navigate("Add", freshAddParams())}'));
});

// 4. Only Draft section uses draftResumeParams with exact draftId
check("4. Draft section opens exact selected draft via draftResumeParams", () => {
  assert.ok(propertiesSrc.includes("draftResumeParams(property.draftId, draft || null)"));
  const p = draftResumeParams(77, { id: 77, title: "Draft 77" });
  assert.equal(p.mode, "draft");
  assert.equal(p.draftId, 77);
  assert.equal(p.editingProperty, null);
  assert.equal(p.resetForm, undefined);
  assert.deepEqual(resolveAddPropertyMode(p), {
    mode: "draft",
    listingId: null,
    draftId: 77,
  });
});

// 5. Draft changes update the same draftId in OwnerAddPropertyScreen
check("5. Draft changes update existing draftId via updateDraft", () => {
  assert.ok(addScreenSrc.includes("updateDraft(draftId, body)"));
  assert.ok(addScreenSrc.includes(": await createDraft(body)"));
});

// 6. New Property after Draft Resume clears draft state & exitToDashboard clears params
check("6. New Property after Draft Resume clears draftId, pendingListingId, and route params", () => {
  const afterDraft = {
    ...draftResumeParams(19, { id: 19, title: "Old Draft" }),
    ...freshAddParams(),
  };
  assert.equal(afterDraft.draftId, null);
  assert.equal(afterDraft.draft, null);
  assert.equal(afterDraft.mode, "create");
  assert.deepEqual(resolveAddPropertyMode(afterDraft), {
    mode: "create",
    listingId: null,
    draftId: null,
  });
  assert.ok(addScreenSrc.includes("const exitToDashboard = () => {"));
  assert.ok(addScreenSrc.includes("navigation.setParams(freshAddParams());"));
  assert.ok(addScreenSrc.includes("setDraftId(null);"));
  assert.ok(addScreenSrc.includes("setPendingListingId(null);"));
});

// 7. Multiple drafts stay isolated + async fetchDraft race is cancelled on switch
check("7. Multiple drafts keep separate draftIds and fetchDraft uses cancellation guard", () => {
  const d1 = draftResumeParams(101, { id: 101, title: "Draft One" });
  const d2 = draftResumeParams(202, { id: 202, title: "Draft Two" });
  assert.notEqual(d1.draftId, d2.draftId);
  assert.notEqual(d1.openStamp, d2.openStamp);
  assert.equal(resolveAddPropertyMode(d1).draftId, 101);
  assert.equal(resolveAddPropertyMode(d2).draftId, 202);
  // Ensure fetchDraft has async cancellation cleanup so fast switches cannot overwrite.
  const draftFetchIdx = addScreenSrc.indexOf("fetchDraft(id).then(");
  assert.ok(draftFetchIdx !== -1);
  const windowSrc = addScreenSrc.slice(draftFetchIdx - 120, draftFetchIdx + 600);
  assert.ok(windowSrc.includes("let cancelled = false;"));
  assert.ok(windowSrc.includes("if (cancelled) return;"));
  assert.ok(windowSrc.includes("cancelled = true;"));
});

// 8. Every Add Property step scroll reset hits top (0) & handles ScrollView / Responder
check("8. Main ScrollView scrolls cleanly to y=0 across steps 1..7 & ignores child controls", () => {
  const calls = [];
  const fakeScroll = {
    scrollTo: (opts) => calls.push({ via: "scrollTo", ...opts }),
    getScrollResponder: () => ({
      scrollTo: (opts) => calls.push({ via: "responder", ...opts }),
    }),
  };
  for (let step = 1; step <= 7; step += 1) {
    assert.equal(scrollScrollViewToTop(fakeScroll), true);
  }
  assert.equal(calls.filter((c) => c.via === "scrollTo").length, 7);
  assert.ok(calls.every((c) => c.x === 0 && c.y === 0 && c.animated === false));
  // Safely handles null / missing scrollTo
  assert.equal(scrollScrollViewToTop(null), false);
  // OwnerAddPropertyScreen wires mainScrollRef + rAF + onContentSizeChange + onScrollBeginDrag
  assert.ok(addScreenSrc.includes("ref={mainScrollRef}"));
  assert.ok(addScreenSrc.includes("requestAnimationFrame(() => {"));
  assert.ok(addScreenSrc.includes("onContentSizeChange={() => {"));
  assert.ok(addScreenSrc.includes("onScrollBeginDrag={() => {"));
  assert.ok(!addScreenSrc.includes("setTimeout(() => scrollScrollViewToTop"));
});

// 9. Back navigation updates currentStep and triggers [currentStep, scrollResetSeq] reset
check("9. Back transitions decrement step and trigger scroll-to-top effect", () => {
  assert.ok(addScreenSrc.includes("setCurrentStep(currentStep - 1);"));
  assert.ok(addScreenSrc.includes("}, [currentStep, scrollResetSeq]);"));
});

// 10. Validation-driven step changes & same-step validation errors trigger bumpScrollReset
check("10. Validation step jumps and failures trigger bumpScrollReset", () => {
  const pubIdx = addScreenSrc.indexOf("for (let s = 1; s <= 5; s++)");
  assert.ok(pubIdx !== -1);
  const pubBlock = addScreenSrc.slice(pubIdx, pubIdx + 250);
  assert.ok(pubBlock.includes("setCurrentStep(s);"));
  assert.ok(pubBlock.includes("bumpScrollReset();"));
  const nextIdx = addScreenSrc.indexOf("const handleNext = () => {");
  const nextBlock = addScreenSrc.slice(nextIdx, nextIdx + 300);
  assert.ok(nextBlock.includes("bumpScrollReset();"));
});

// 11. Edit property flow still resolves listingId and clears draftId
check("11. Edit property resolves mode='edit', keeps initialStep, and clears draftId", () => {
  const ep = editListingParams({ listing_id: 555, title: "Villa" }, 5);
  assert.equal(ep.mode, "edit");
  assert.equal(ep.initialStep, 5);
  assert.equal(ep.draftId, null);
  assert.equal(resolveEditingListingId(ep), 555);
  assert.deepEqual(resolveAddPropertyMode(ep), {
    mode: "edit",
    listingId: 555,
    draftId: null,
  });
  // Unwrapped legacy edit param shape continues working
  assert.deepEqual(resolveAddPropertyMode({ editingProperty: { listing_id: 77 } }), {
    mode: "edit",
    listingId: 77,
    draftId: null,
  });
});

// 12. Existing publish & photo retry flows remain intact
check("12. Publish and photo retry paths stay intact and never create duplicates", () => {
  assert.ok(addScreenSrc.includes("if (pendingListingId) {"));
  assert.ok(addScreenSrc.includes("const pending = pendingLocalPhotos(photosList, uploadedOkIds);"));
  assert.ok(addScreenSrc.includes("failUploadsStayOnReview("));
});

if (failures > 0) {
  console.log(`${failures} FAILURE(S)`);
  process.exit(1);
}
console.log("all add-property navigation, scroll, and draft isolation tests passed");
