// Regression tests for the two-way site-visit lifecycle in the app:
//   T  Buyer Activity has a reachable Visits tab (removed by 90e68f5 while
//      its panel, loader and handlers stayed in SavedScreen)
//   P  Owner "Propose Visit": leads on listings that are not live (closed,
//      removed, under review) say so instead of offering a proposal the
//      backend must refuse — previously shown as "The visit or listing
//      could not be found"
//   C  Owner/Dealer visit buttons are EXACTLY the server's per-viewer
//      `actions` flags (M6 D1); rescheduling/counter-proposals are gone (D2)
//   B  Buyer answers an owner-proposed time only through the server's
//      flags, never "reschedules" it, and sees who set the time
// Run with: node scripts/visit-lifecycle.test.mjs  (plain node, no deps)
//
// src/ is copied to a tmp dir as an ES module tree so pure modules import
// for real; React screens are guarded by source-text assertions.
process.env.EXPO_PUBLIC_API_BASE_URL ??= "https://api.example.invalid";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const src = (p) => readFileSync(join(SRC, p), "utf8");
const tmp = mkdtempSync(join(tmpdir(), "visit-lifecycle-test-"));
cpSync(SRC, join(tmp, "src"), { recursive: true });
writeFileSync(join(tmp, "package.json"), '{"type":"module"}');
const statusPath = join(tmp, "src", "shared", "utils", "visitStatus.js");
writeFileSync(statusPath, readFileSync(statusPath, "utf8").replace('from "../constants/colors"', 'from "../constants/colors.js"'));
const load = (rel) => import(pathToFileURL(join(tmp, "src", rel)).href);

const ownerVisits = await load("features/owner/utils/ownerVisits.js");
const visitStatus = await load("shared/utils/visitStatus.js");

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

// --- T: Buyer Activity Visits tab ------------------------------------------
const savedSrc = src("features/buyer/screens/SavedScreen.js");
check(
  "T1 Activity has a Visits tab button wired to the visits panel",
  savedSrc.includes('onPress={() => setActiveTab("visits")}') &&
    /activeTab === "visits" && styles\.tabButtonTextActive\]\}>\s*Visits\s*<\/Text>/.test(savedSrc) &&
    savedSrc.includes('{activeTab === "visits" && (')
);
check(
  "T2 the tab shows the server-backed visit count and the panel loads GET /buyer/visits",
  savedSrc.includes("{siteVisits.length}") && savedSrc.includes("fetchBuyerVisits({ page: 1, pageSize: 50 })")
);
check(
  "T3 the existing tabs are all still present (Agents tab removed)",
  ["wishlist", "call", "messages", "visits", "viewed"].every((t) => savedSrc.includes(`onPress={() => setActiveTab("${t}")}`)) &&
    !savedSrc.includes('setActiveTab("agents")')
);
check(
  "T4 SavedScreen is the Activity tab in the real navigator",
  src("shared/navigation/AppNavigator.js").includes('<Tab.Screen name="Activity" component={SavedScreen} />')
);
check(
  "T5 visits reload when Activity regains focus (owner changes show up)",
  /loadServerVisits\(\)\.catch\(\(\) => \{\}\);[\s\S]{0,200}\[refreshWishlist, loadServerVisits/.test(savedSrc)
);

// --- P: propose only on live listings ---------------------------------------
const blocked = ownerVisits.leadVisitBlockedReason;
const live = { verification_status: "VERIFIED", listing_status: "AVAILABLE" };
check("P1 live listing -> proposal allowed", blocked(live, {}) === null);
check("P2 unknown property (not loaded) -> server decides", blocked(null, {}) === null && blocked({}, {}) === null);
check("P3 closed/sold listing -> blocked with a reason", /isn't live/.test(blocked({ verification_status: "VERIFIED", listing_status: "CLOSED" }, {}) || ""));
check("P4 under review -> blocked", /under review/.test(blocked({ verification_status: "PENDING", listing_status: "AVAILABLE" }, {}) || ""));
check("P5 rejected -> blocked", /wasn't approved/.test(blocked({ verification_status: "REJECTED", listing_status: "AVAILABLE" }, {}) || ""));
check(
  "P6 removed listing (lead flag or 'no longer available' group) -> blocked",
  /removed/.test(blocked(live, { propertyUnavailable: true }) || "") && /removed/.test(blocked({ unavailable: true }, {}) || "")
);
for (const screen of ["OwnerLeadsScreen.js", "OwnerPropertyLeadsScreen.js", "OwnerLeadDetailScreen.js"]) {
  check(`P7 ${screen} gates "Propose" on leadVisitBlockedReason`, src(`features/owner/screens/${screen}`).includes("leadVisitBlockedReason("));
}
check(
  "P8 the payload still carries the lead's own listing and buyer ids",
  JSON.stringify(
    (({ listingId, buyerUserId }) => ({ listingId, buyerUserId }))(
      ownerVisits.buildOwnerVisitPayload(
        { property_listing_id: 41, buyer_user_id: 7 },
        { date: (() => { const d = new Date(Date.now() + 3 * 864e5); return `${d.getDate()} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][d.getMonth()]} ${d.getFullYear()}`; })(), time: "11:00 AM" }
      )
    )
  ) === JSON.stringify({ listingId: 41, buyerUserId: 7 })
);
check(
  "P9 server 422 detail (e.g. not live) is shown verbatim, 404 keeps its copy",
  ownerVisits.ownerVisitErrorMessage({ status: 422, detail: "Visits can only be scheduled on a live listing" }, "propose").message ===
    "Visits can only be scheduled on a live listing" &&
    ownerVisits.ownerVisitErrorMessage({ status: 404 }, "propose").title === "Couldn't propose visit"
);

// --- C: owner/Dealer actions follow the server flags (M6 D1/D2) -------------
const actions = ownerVisits.ownerVisitActions;
const allFlags = { confirm: true, reject: true, decline: true, cancel: true, complete: true };
const none = (a) => Object.values(a).every((v) => v === false);
check("C1 the status alone never yields a button (a bare status string or row)", none(actions("REQUESTED")) && none(actions({ serverStatus: "PENDING" })) && none(actions({ serverStatus: "CONFIRMED" })));
check("C2 a PENDING row shows exactly what the server offered (confirm/reject/cancel)",
  JSON.stringify(actions({ serverStatus: "PENDING", actions: { confirm: true, reject: true, decline: false, cancel: true, complete: false } })) ===
    JSON.stringify({ confirm: true, reject: true, decline: false, cancel: true, complete: false }));
check("C3 missing visit / missing flags -> no buttons", none(actions(null)) && none(actions({ actions: {} })) && none(actions({ actions: { confirm: "yes", cancel: 1 } })));
check("C4 a closed lead hides every button even if flags say otherwise", none(actions({ actions: allFlags }, { leadClosed: true })));
check("C5 no reschedule key and no reschedule helpers remain", !("reschedule" in actions({ actions: allFlags })) &&
  ownerVisits.ownerRescheduleLabel === undefined && ownerVisits.ownerRescheduleSuccess === undefined);
check("C6 success copy follows the status actually sent",
  ownerVisits.ownerVisitSuccess("REJECTED").title === "Visit Rejected" && ownerVisits.ownerVisitSuccess("CONFIRMED").title === "Visit Confirmed" &&
    ownerVisits.ownerVisitSuccess("CANCELLED").title === "Visit Cancelled" && ownerVisits.ownerVisitSuccess("COMPLETED").title === "Visit Completed" &&
    ownerVisits.ownerVisitSuccess("DECLINED").title === "Visit Declined");
const ownerScreens = ["OwnerLeadsScreen.js", "OwnerPropertyLeadsScreen.js", "OwnerLeadDetailScreen.js", "OwnerVisitsScreen.js"];
check(
  "C7 no owner screen PATCHes a time or opens a reschedule sheet",
  ownerScreens.every((s) => {
    const text = src(`features/owner/screens/${s}`);
    // Code only: comments may still mention the legacy "Rescheduled" display label.
    return !text.includes("scheduledAtISO") && !text.includes("toScheduleModalInitial") &&
      !/["'`](Reschedule(?!d)|Propose New Time)/.test(text) && !/setReschedule|rescheduleVisit|submitReschedule|ownerReschedule/.test(text);
  })
);
check("C8 a refused status change says the visit was refreshed; a refused proposal keeps the server's text",
  /refreshed/.test(ownerVisits.ownerVisitErrorMessage({ status: 422, detail: "Invalid status transition" }, "confirm").message) &&
    ownerVisits.ownerVisitErrorMessage({ status: 422, detail: "Visit already open" }, "propose").message === "Visit already open");

// --- B: buyer side ------------------------------------------------------------
const origin = visitStatus.getVisitOriginLabel;
check("B1 owner-started proposal", origin({ serverStatus: "PROPOSED", initiator: "OWNER" }, "buyer") === "Proposed by the owner");
check("B2 owner counter to the buyer's request", origin({ serverStatus: "PROPOSED", initiator: "BUYER" }, "buyer") === "Owner proposed a new time");
check("B3 buyer's own request", origin({ serverStatus: "REQUESTED", initiator: "BUYER" }, "buyer") === "Requested by you");
check("B4 owner view", origin({ serverStatus: "REQUESTED", initiator: "BUYER" }, "owner") === "Requested by the buyer");
check("B5 unknown initiator/status -> no claim", origin({ serverStatus: "PROPOSED" }, "buyer") === null && origin({ initiator: "OWNER" }, "buyer") === null);
check("B6 status label still comes from the server status", visitStatus.getVisitDisplay({ serverStatus: "CONFIRMED" }, "buyer").label === "Confirmed");
check("B7 the Visits card shows who set the time", savedSrc.includes('getVisitOriginLabel(item, "buyer")'));
const modalSrc = src("features/buyer/components/PropertyDetailModal.js");
check(
  "B8 property modal never branches on a status for its visit buttons (server flags only)",
  !/serverStatus === "(CONFIRMED|PROPOSED|REQUESTED|PENDING)"/.test(modalSrc) &&
    !/scheduledVisit\.status === "(CONFIRMED|PROPOSED)"/.test(modalSrc) &&
    modalSrc.includes("buyerVisitButtons(scheduledVisit)")
);
check(
  "B9 the open visit is answered through its flags, never rescheduled or re-requested",
  modalSrc.includes("updateBuyerVisit(visit.id, { status })") && !modalSrc.includes("scheduledAtISO: payload.scheduled_at })\n") &&
    !/text: "Reschedule"/.test(modalSrc) && /if \(scheduledVisit\) \{\s*setIsScheduleVisitOpen\(false\);\s*return;/.test(modalSrc)
);
check("B10 success copy points at Activity > Visits", !modalSrc.includes("Saved > Visits") && modalSrc.includes("Activity > Visits"));

// --- P14-P18: lead detail gates a NEW proposal on the same live-listing rule as the backend --
const detail = src("features/owner/screens/OwnerLeadDetailScreen.js");
check("P14 lead detail: Propose Visit is disabled with the reason shown when the listing is not live",
  /const proposeBlockedReason =\s*lead && !leadClosed && !ownerVisitIsOpen \? leadVisitBlockedReason\(matchedProperty, lead\) : null;/.test(detail) &&
    detail.includes("disabled={!!proposeBlockedReason || visitBusy || visitsLoading || visitsError}") && detail.includes("{proposeBlockedReason}"));
check("P15 lead detail: the submit handler refuses a blocked proposal before calling the API",
  /if \(proposeBlockedReason\) \{[\s\S]{0,120}Alert\.alert\("Couldn't propose visit", proposeBlockedReason\);[\s\S]{0,30}return;/.test(detail) &&
    detail.indexOf("if (proposeBlockedReason) {") < detail.indexOf("await proposeVisitForLead(lead, visitData)"));
{
  const copy = ownerVisits.ownerVisitErrorMessage({ status: 422, detail: "Visits can only be scheduled on a live listing" }, "propose");
  check("P16 a backend refusal (422) is shown with the server's own reason",
    copy.title === "Couldn't propose visit" && copy.message === "Visits can only be scheduled on a live listing");
}
for (const [label, prop] of [["pending", { verification_status: "PENDING", listing_status: "AVAILABLE" }],
  ["rejected", { verification_status: "REJECTED", listing_status: "AVAILABLE" }],
  ["closed", { verification_status: "VERIFIED", listing_status: "CLOSED" }],
  ["removed", { unavailable: true }]]) {
  check(`P17 ${label} listing blocks a new proposal`, typeof ownerVisits.leadVisitBlockedReason(prop, { status: "new" }) === "string");
}
check("P18 a live (VERIFIED + AVAILABLE) listing allows a proposal",
  ownerVisits.leadVisitBlockedReason({ verification_status: "VERIFIED", listing_status: "AVAILABLE" }, { status: "new" }) === null);

if (failures) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nall visit-lifecycle checks passed");
