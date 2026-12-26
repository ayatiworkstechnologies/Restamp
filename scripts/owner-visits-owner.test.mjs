// Regression tests for the FE-O owner-side visit slice (contract §C/§E).
// Run with: node scripts/owner-visits-owner.test.mjs  (plain node, no deps)
// Covers: buyer names come only from chosen display names — a phone-shaped
// value is never rendered ("Buyer #<id>" fallback); visit labels/colors come
// from src/utils/visitStatus.js (incl. legacy "Rescheduled") and no owner
// screen renders the raw server status; M6: visit PATCHes carry the status
// only (rescheduling removed, D2), the owner modal is a new-proposal sheet
// only, buttons are exactly the server `actions` flags (D1), refusals show
// the server's text and re-read the visit, OwnerVisits pages through
// /owner/visits (D6) and highlights a notification's visit (D5).
//
// Same tmp-copy harness as visit-status.test.mjs: src/api/*.js use
// extensionless imports (Metro), so they are copied to tmp with extensions
// fixed; the network is fully stubbed via global.fetch — no backend is
// contacted. React screens import React and cannot run here; their wiring
// is guarded by source-text assertions.
process.env.TZ = "Asia/Kolkata";

import { stageApiClient } from "./lib/stageRoleDeps.mjs";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const tmp = mkdtempSync(join(tmpdir(), "owner-visits-test-"));
for (const d of ["api", "utils", "constants"]) mkdirSync(join(tmp, d));
stageApiClient(join(tmp, "api"));
copyFileSync(join(SRC, "features", "buyer", "api", "buyerMode.js"), join(tmp, "api", "buyerMode.js"));
copyFileSync(join(SRC, "features", "buyer", "api", "buyerModeCore.js"), join(tmp, "api", "buyerModeCore.js"));
writeFileSync(
  join(tmp, "api", "buyerMode.js"),
  readFileSync(join(tmp, "api", "buyerMode.js"), "utf8")
    .replace(/from "[^"]*client(\.js)?"/g, 'from "./client.js"')
    .replace(/from "[^"]*buyerModeCore(\.js)?"/g, 'from "./buyerModeCore.js"')
);
writeFileSync(
  join(tmp, "api", "visits.js"),
  readFileSync(join(SRC, "shared", "api", "visits.js"), "utf8")
    .replace(/from "[^"]*client(\.js)?"/g, 'from "./client.js"')
    .replace(/from "[^"]*buyerMode(\.js)?"/g, 'from "./buyerMode.js"')
    .replace(/from "[^"]*buyerModeCore(\.js)?"/g, 'from "./buyerModeCore.js"')
);
writeFileSync(
  join(tmp, "utils", "visitStatus.js"),
  readFileSync(join(SRC, "shared", "utils", "visitStatus.js"), "utf8")
    .replace(/from "[^"]*colors(\.js)?"/g, 'from "../constants/colors.js"')
);
copyFileSync(join(SRC, "shared", "constants", "colors.js"), join(tmp, "constants", "colors.js"));
// visits.js imports ../constants/features.js (PARTNER_LABEL): stage the real module.
copyFileSync(join(SRC, "shared", "constants", "features.js"), join(tmp, "constants", "features.js"));
writeFileSync(
  join(tmp, "utils", "ownerVisits.js"),
  readFileSync(join(SRC, "features", "owner", "utils", "ownerVisits.js"), "utf8")
    .replace(/from "[^"]*visits(\.js)?"/g, 'from "../api/visits.js"')
);

const client = await import(pathToFileURL(join(tmp, "api", "client.js")).href);
const buyerMode = await import(pathToFileURL(join(tmp, "api", "buyerMode.js")).href);
const visits = await import(pathToFileURL(join(tmp, "api", "visits.js")).href);
const ownerVisitUtils = await import(pathToFileURL(join(tmp, "utils", "ownerVisits.js")).href);

const src = (rel) => readFileSync(join(SRC, rel), "utf8");
const visitsScreenSrc = src("features/owner/screens/OwnerVisitsScreen.js");
const leadDetailSrc = src("features/owner/screens/OwnerLeadDetailScreen.js");
const leadsScreenSrc = src("features/owner/screens/OwnerLeadsScreen.js");
const propertyLeadsSrc = src("features/owner/screens/OwnerPropertyLeadsScreen.js");
const ownerSiteVisitModalSrc = src("features/owner/screens/OwnerSiteVisitModal.js");
const scheduleModalSrc = src("features/buyer/components/ScheduleVisitModal.js");

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}
function deepEq(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
async function attempt(body) {
  try {
    return !!(await body());
  } catch (error) {
    console.log("    (threw: " + (error && error.message) + ")");
    return false;
  }
}

// --- fetch stub ------------------------------------------------------------------------
const sent = [];
let respond = null;
global.fetch = async (url, options = {}) => {
  sent.push({ url: String(url), method: options.method || "GET", body: options.body ? JSON.parse(options.body) : null });
  return respond ? respond() : { ok: true, status: 200, json: async () => ({}) };
};

client.setAuthToken("owner-token");
const jsonOk = (data, status = 200) => () => ({ ok: true, status, json: async () => data });

// --- §C: one representative VisitOut ----------------------------------------------------
const row = (extra = {}) => ({
  id: 7,
  property_listing_id: 3,
  buyer_user_id: 29,
  owner_user_id: 4,
  status: "CONFIRMED",
  initiator: "BUYER",
  scheduled_at: "2030-12-30T11:00:00",
  note: "Gate 2",
  listing: { title: "Sea View", price_paise: 100, price_period: "TOTAL", locality: "Besant Nagar", city: "Chennai", property_type: "APARTMENT" },
  ...extra,
});

// --- 1. Buyer names: chosen names only, never a phone ----------------------------------
{
  const named = visits.toUiVisit(row({ buyer_display_name: "Priya Raman" }));
  check("V1 chosen buyer name shown", named.buyerName === "Priya Raman" && named.buyerLabel === "Priya Raman");
  const anon = visits.toUiVisit(row());
  check("V2 no chosen name -> honest 'Buyer #<id>' fallback", anon.buyerName === null && anon.buyerLabel === "Buyer #29" && anon.ownerLabel === "Owner");
  const phoneish = visits.toUiVisit(row({ buyer_display_name: "+91 98765 43210" }));
  check("V3 phone-shaped names never render", phoneish.buyerName === null && phoneish.buyerLabel === "Buyer #29");
  check(
    "V4 the visits screen renders buyerLabel (never fabricates a name or phone)",
    visitsScreenSrc.includes("{visit.buyerLabel || \"Buyer\"}") &&
      visitsScreenSrc.includes("visit.note ?")
  );
  check(
    "V5 no owner screen builds a fallback Buyer label itself",
    [visitsScreenSrc, leadDetailSrc, leadsScreenSrc, propertyLeadsSrc].every((s) => !s.includes("Buyer #${"))
  );
}

// --- 2. Status labels from visitStatus.js (incl. Rescheduled) ---------------------------
{
  const requestedByBuyer = visits.toUiVisit(row({ status: "REQUESTED" }));
  const { getVisitDisplay: d } = await import(pathToFileURL(join(tmp, "utils", "visitStatus.js")).href);
  check("V6 labels come from visitStatus.js for every open state", d(requestedByBuyer, "owner").label === "Requested by buyer" && d(visits.toUiVisit(row()), "owner").label === "Confirmed");
  const moved = visits.toUiVisit(row({ rescheduled_at: "2030-12-29T08:00:00Z" }));
  check("V7 open visit + rescheduled_at -> 'Rescheduled', server status preserved", d(moved, "owner").key === "rescheduled" && d(moved, "owner").label === "Rescheduled" && d(moved, "owner").serverStatus === "CONFIRMED");
  check("V8 declined is not 'Rescheduled'", d(visits.toUiVisit(row({ status: "DECLINED", rescheduled_at: "2030-12-29T08:00:00Z" })), "owner").key === "declined");
  check(
    "V9 the visits screen uses getVisitDisplay for badge key + label and never the raw status",
    visitsScreenSrc.includes("getVisitDisplay(visit, \"owner\")") &&
      visitsScreenSrc.includes("<StatusBadge status={visitDisplay.key} label={visitDisplay.label} />") &&
      !visitsScreenSrc.includes("<StatusBadge status={visit.serverStatus}") &&
      !visitsScreenSrc.includes("{visit.serverStatus}")
  );
  check(
    "V10 lead screens word their visit tags through the display label too",
    leadsScreenSrc.includes("getVisitDisplay(leadVisit, \"owner\")") &&
      leadsScreenSrc.includes("{leadVisitDisplay.label}: {leadVisit.date || \"Date unavailable\"}, {leadVisit.time || \"Time unavailable\"}") &&
      propertyLeadsSrc.includes("getVisitDisplay(leadVisit, \"owner\")") &&
      propertyLeadsSrc.includes("{leadVisitDisplay.label}: {leadVisit.date || \"Date unavailable\"}, {leadVisit.time || \"Time unavailable\"}")
  );
  check(
    // Redesign: the status is shown as the shared label inside the "Visit" fact
    // (actions live on the Visits screen); the raw server status is never printed.
    "V11 the lead detail visit uses the shared display label",
    leadDetailSrc.includes('getVisitDisplay(ownerVisit, "owner").label') &&
      !leadDetailSrc.includes("VISIT {ownerVisit.serverStatus") &&
      !leadDetailSrc.includes("{ownerVisit.serverStatus}")
  )
}

// --- 3. Status-only PATCH (rescheduling removed, M6 D2) --------------------------------
check(
  "R1 a time/note is never sent, even when passed (status only)",
  await attempt(async () => {
    sent.length = 0;
    respond = jsonOk();
    await visits.updateOwnerVisit(7, { status: "REJECTED", scheduledAtISO: "2030-12-31T05:00:00.000Z", note: "x" });
    const patch = sent[sent.length - 1];
    return patch.method === "PATCH" && patch.url.endsWith("/owner/visits/7") && deepEq(patch.body, { status: "REJECTED" });
  })
);
check(
  "R2 a PATCH without a status is refused before any request",
  await attempt(async () => {
    sent.length = 0;
    try {
      await visits.updateOwnerVisit(7, { scheduledAtISO: "2030-12-31T05:00:00.000Z" });
      return false;
    } catch {
      return sent.length === 0;
    }
  })
);
check(
  "R4 a status-only PATCH never touches the note",
  await attempt(async () => {
    sent.length = 0;
    respond = jsonOk();
    await visits.updateOwnerVisit(7, { status: "CONFIRMED" });
    return deepEq(sent[sent.length - 1].body, { status: "CONFIRMED" });
  })
);
{
  const picker = (await import(pathToFileURL(join(tmp, "api", "visits.js")).href)).toVisitPayload;
  check(
    "R5 the modal's chosen slot converts to the same UTC instant (round-trip, new proposals)",
    picker({ date: "30 Dec 2030", time: "04:30 pm" }).scheduled_at === "2030-12-30T11:00:00.000Z"
  );
  check(
    "R6 no owner screen sends a time on an existing visit",
    [visitsScreenSrc, leadDetailSrc, leadsScreenSrc, propertyLeadsSrc].every((t) => !t.includes("scheduledAtISO") && !t.includes("noteChanged"))
  );
}

// --- 4. The owner modal is a NEW proposal only -------------------------------------------
{
  check("M1 the reschedule prefill helper no longer exists", visits.toScheduleModalInitial === undefined);
  check(
    "M2 the visits screen has no schedule/reschedule modal at all",
    !visitsScreenSrc.includes("ScheduleVisitModal") && !visitsScreenSrc.includes("rescheduleVisit")
  );
  check(
    "M3 the owner modal wrapper takes no existing visit",
    !ownerSiteVisitModalSrc.includes("visit = null,") && !ownerSiteVisitModalSrc.includes("toScheduleModalInitial") &&
      !ownerSiteVisitModalSrc.includes("initialDate={")
  );
  check(
    "M4 the wrapper only feeds the shared note field and a real locale",
    ownerSiteVisitModalSrc.includes("note: notes,") &&
      ownerSiteVisitModalSrc.includes("location: lead.propertyLocality || \"\"") &&
      !ownerSiteVisitModalSrc.includes("preferredLocality")
  );
  check(
    "M5 no screen passes an existing visit to the wrapper (D3: no second proposal while open)",
    [leadDetailSrc, leadsScreenSrc, propertyLeadsSrc].every((t) => !/visit=\{/.test(t)) &&
      leadDetailSrc.includes("visible={showVisitModal && !ownerVisitIsOpen}") &&
      [leadsScreenSrc, propertyLeadsSrc].every((t) => t.includes("if (lead && activeVisitByBuyer.get(Number(lead.buyer_user_id))) {"))
  );
  check(
    "M6 lead screens offer Propose only when no visit is open and the visit state is known",
    leadsScreenSrc.includes("{leadVisit || visitsLoading ? null : visitsError ? (") &&
      propertyLeadsSrc.includes('{leadVisit || visitsState === "loading" ? null : visitsState === "error" ? (') &&
      !leadsScreenSrc.includes('"Update Visit"') && !propertyLeadsSrc.includes('"Update Visit"') && !leadDetailSrc.includes('"Update Visit"')
  );
  check(
    "M7 lead screens read every page of the listing's visits (an open visit is never missed)",
    [leadDetailSrc, leadsScreenSrc, propertyLeadsSrc].every((t) => t.includes("fetchAllOwnerVisits({ propertyListingId:")) &&
      [leadDetailSrc, leadsScreenSrc, propertyLeadsSrc].every((t) => t.includes("isOpenVisitStatus("))
  );
}

// --- 5. Honest failure copy: the server's 422 text surfaces ----------------------------
{
  const err = (payload) => {
    const e = new Error("Request failed.");
    e.status = payload.status;
    e.detail = payload.detail;
    return e;
  };
  check(
    "E1 a proposal's 422 static server text is shown verbatim",
    (() => {
      const copy = ownerVisitUtils.ownerVisitErrorMessage(err({ status: 422, detail: "Visit already open" }), "propose");
      return copy.title === "Couldn't propose visit" && copy.message === "Visit already open";
    })()
  );
  check(
    "E2 a refused status change keeps the server's text and says the visit was refreshed",
    (() => {
      const a = ownerVisitUtils.ownerVisitErrorMessage(err({ status: 422, detail: "Invalid status transition" }), "reject");
      const b = ownerVisitUtils.ownerVisitErrorMessage(err({ status: 422 }), "confirm");
      const c = ownerVisitUtils.ownerVisitErrorMessage(err({ status: 422, detail: "Invalid request" }), "cancel");
      return a.title === "Couldn't reject visit" && a.message.startsWith("Invalid status transition") && /refreshed/.test(a.message) &&
        /refreshed/.test(b.message) && !c.message.includes("Invalid request");
    })()
  );
  check(
    "E3 403/401/404 keep their dedicated copy",
    ownerVisitUtils.ownerVisitErrorMessage(err({ status: 403 })).title === "Owner Mode Required" &&
      ownerVisitUtils.ownerVisitErrorMessage(err({ status: 401 })).title === "Session Expired" &&
      ownerVisitUtils.ownerVisitErrorMessage(err({ status: 404 }), "confirm").message === "The visit or listing could not be found."
  );
  check(
    "E4 every visit-changing owner path shows the served copy through ownerVisitErrorMessage",
    visitsScreenSrc.includes("const copy = ownerVisitErrorMessage(error, action);") &&
      leadDetailSrc.includes("const copy = ownerVisitErrorMessage(error, action);") &&
      leadDetailSrc.includes("const copy = ownerVisitErrorMessage(error, \"propose\");") &&
      leadsScreenSrc.includes("const copy = ownerVisitErrorMessage(error, \"propose\");") &&
      propertyLeadsSrc.includes("const copy = ownerVisitErrorMessage(error, \"propose\");") &&
      [visitsScreenSrc, leadDetailSrc, leadsScreenSrc, propertyLeadsSrc].every((s) => s.includes("Alert.alert(copy.title, copy.message);"))
  );
}

// --- 6. Refetch + card facts ------------------------------------------------------------
check(
  "F1 a change shows the server's row; a refusal re-reads that visit; pull-to-refresh reloads",
  visitsScreenSrc.includes("setVisits((current) => replaceVisit(current, visit.id, toUiVisit(row)));") &&
    visitsScreenSrc.includes("await refreshVisit(visit.id);") &&
    visitsScreenSrc.includes("const row = await fetchOwnerVisit(visitId);") &&
    visitsScreenSrc.includes("onRefresh={() => loadVisits(true)}")
);
check(
  "F2 the lead screens refetch their visit state after a change",
  leadDetailSrc.includes("await loadOwnerVisit();") &&
    leadsScreenSrc.includes("loadOwnerVisits();") &&
    propertyLeadsSrc.includes("loadOwnerVisits();")
);
check(
  "F3 visit cards carry the property's real title + locality/city and the shared note block",
  visitsScreenSrc.includes("{visit.propertyTitle || \"Property visit\"}") &&
    visitsScreenSrc.includes("[visit.propertyLocality, visit.propertyCity]") &&
    visitsScreenSrc.includes('<Text style={styles.noteLabel}>Notes for Visit</Text>') &&
    visitsScreenSrc.includes("{visit.note}</Text>")
);
check(
  "F4 actions follow the server flags only (M6 D1), each sending its one status",
  visitsScreenSrc.includes("const actions = ownerVisitActions(visit);") &&
    !visitsScreenSrc.includes("ownerVisitActions(visit.serverStatus)") &&
    visitsScreenSrc.includes("const status = VISIT_ACTION_STATUS[action];") &&
    visitsScreenSrc.includes("!ownerVisitActions(visit)[action]") &&
    ['{actions.confirm && button("confirm"', '{actions.reject && button("reject"', '{actions.decline && button("decline"',
      '{actions.cancel && button("cancel"', '{actions.complete && button("complete"'].every((t) => visitsScreenSrc.includes(t)) &&
    visitsScreenSrc.includes("const row = await updateOwnerVisit(visit.id, { status });") &&
    leadDetailSrc.includes(".filter(([action]) => ownerVisitButtons[action])")
);
check(
  "F5 one action at a time (synchronous in-flight ref + disabled buttons)",
  visitsScreenSrc.includes("if (inFlight.current) return;") && visitsScreenSrc.includes("inFlight.current = true;") &&
    visitsScreenSrc.includes("inFlight.current = false;") && visitsScreenSrc.includes("disabled={busy}") &&
    leadDetailSrc.includes("visitInFlight.current = true;")
);
check(
  "F8 D6: the visits screen pages through /owner/visits and merges without duplicates",
  visitsScreenSrc.includes("fetchOwnerVisits({ page: page + 1, pageSize: OWNER_VISITS_PAGE_SIZE })") &&
    visitsScreenSrc.includes("mergeVisitPages(current,") && visitsScreenSrc.includes("hasMoreOwnerVisits(visits.length, total)")
);
check(
  "F9 D5: a notification's visit id is highlighted, pinned first, fetched alone when off-page",
  visitsScreenSrc.includes("highlightVisitId(route?.params?.visitId)") &&
    visitsScreenSrc.includes("pinHighlightedVisit(") && visitsScreenSrc.includes("styles.cardHighlighted") &&
    visitsScreenSrc.includes("fetchOwnerVisit(id).then(")
);
check(
  "F6 proposals go through toVisitPayload's rules via the shared helper",
  leadDetailSrc.includes("await proposeVisitForLead(lead, visitData);") &&
    leadsScreenSrc.includes("await proposeVisitForLead(lead, visitData);") &&
    propertyLeadsSrc.includes("await proposeVisitForLead(lead, visitDetails);")
);
check(
  "F7 the shared modal keeps its own honest defaults for fresh proposals",
  scheduleModalSrc.includes('initialNote = "",') && scheduleModalSrc.includes("notes: visitNotes.trim(),")
);

if (failures) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nall owner-visits-owner checks passed");
