// M6 regression tests: mobile site-visit lifecycle driven by the backend's
// per-viewer `actions` flags.
//   D1 buttons = exactly the server flags (buyer and owner/Dealer helpers)
//   D2 no rescheduling anywhere
//   D3 no second visit while one is open (fetch-all paging, open statuses)
//   D5 a visit notification passes its id; OwnerVisits highlights it
//   D6 OwnerVisits paging helpers (merge without duplicates, has-more)
//   D7 PENDING labels per viewer
// Run with: node scripts/visit-actions.test.mjs  (plain node, no deps)
//
// src/ is copied to a tmp dir as an ES module tree so pure modules import for
// real; React screens are guarded by source-text assertions.
process.env.EXPO_PUBLIC_API_BASE_URL ??= "https://api.example.invalid";
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const src = (p) => readFileSync(join(SRC, p), "utf8");
const tmp = mkdtempSync(join(tmpdir(), "visit-actions-test-"));
cpSync(SRC, join(tmp, "src"), { recursive: true });
writeFileSync(join(tmp, "package.json"), '{"type":"module"}');
const statusPath = join(tmp, "src", "shared", "utils", "visitStatus.js");
writeFileSync(statusPath, readFileSync(statusPath, "utf8").replace('from "../constants/colors"', 'from "../constants/colors.js"'));
const load = (rel) => import(pathToFileURL(join(tmp, "src", rel)).href);

const visits = await load("shared/api/visits.js");
const status = await load("shared/utils/visitStatus.js");
const owner = await load("features/owner/utils/ownerVisits.js");
const buyer = await load("features/buyer/utils/buyerVisits.js");

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log(`ok - ${name}`);
  else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

const row = (over = {}) => ({
  id: 5, property_listing_id: 9, buyer_user_id: 3, owner_user_id: 4, status: "PENDING", initiator: "BUYER",
  scheduled_at: "2030-12-30T11:00:00", note: "", listing: { title: "Flat" }, ...over,
});
const flags = (on = []) => Object.fromEntries(["can_confirm", "can_reject", "can_decline", "can_cancel", "can_complete"].map((k) => [k, on.includes(k)]));
const ui = (over) => visits.toUiVisit(row(over));

// --- D1: buyer buttons are exactly the server flags --------------------------------
{
  const pendingBuyer = ui({ status: "PENDING", actions: flags(["can_cancel"]) });
  check("B1 buyer PENDING with can_cancel -> only Cancel", JSON.stringify(buyer.buyerVisitButtons(pendingBuyer).map((b) => b.action)) === '["cancel"]');
  const proposed = ui({ status: "PROPOSED", initiator: "OWNER", actions: flags(["can_confirm", "can_decline", "can_cancel"]) });
  check("B2 legacy owner-PROPOSED: confirm + decline + cancel, in that order",
    JSON.stringify(buyer.buyerVisitButtons(proposed).map((b) => b.action)) === '["confirm","decline","cancel"]');
  check("B3 no actions object -> no buttons (fail safe)", buyer.buyerVisitButtons(ui({ status: "CONFIRMED" })).length === 0);
  check("B4 all-false flags (terminal / closed lead) -> no buttons", buyer.buyerVisitButtons(ui({ status: "CANCELLED", actions: flags() })).length === 0);
  check("B5 a status never adds a button on its own", ["PENDING", "REQUESTED", "PROPOSED", "CONFIRMED"].every((s) => buyer.buyerVisitButtons(ui({ status: s })).length === 0));
  check("B6 truthy non-boolean flags never show a button", buyer.buyerVisitButtons({ actions: { cancel: 1, confirm: "true" } }).length === 0);
  check("B7 null visit is safe", buyer.buyerVisitButtons(null).length === 0 && Object.values(buyer.buyerVisitActions(undefined)).every((v) => v === false));
  check(
    "B8 success copy follows the status actually sent (cancel says Cancelled)",
    buyer.buyerVisitSuccess("CANCELLED").title === "Visit Cancelled" && buyer.buyerVisitSuccess("CONFIRMED").title === "Visit Confirmed" &&
      buyer.buyerVisitSuccess("DECLINED").title === "Visit Declined" && buyer.buyerVisitSuccess("REJECTED").title === "Visit Rejected" &&
      buyer.buyerVisitSuccess("WEIRD").title === "Visit Updated"
  );
  check("B9 failure titles per action", buyer.buyerVisitFailureTitle("cancel") === "Couldn't cancel visit" && buyer.buyerVisitFailureTitle("x") === "Couldn't update visit");
  check(
    "B10 refusals (422/409/404/400) reload the visit; network/auth errors are not 'changed'",
    [422, 409, 404, 400].every((s) => buyer.shouldReloadAfterVisitError({ status: s })) &&
      !buyer.shouldReloadAfterVisitError({ status: 401 }) && !buyer.shouldReloadAfterVisitError({ kind: "offline" }) && !buyer.shouldReloadAfterVisitError(null)
  );
  check("B11 every prompt names its action", ["confirm", "decline", "reject", "cancel", "complete"].every((a) => typeof buyer.buyerVisitPrompt(a, { date: "1 Jan", time: "10 AM" }).button === "string"));
}

// --- D1: owner / Dealer buttons are exactly the server flags -----------------------
{
  const pendingOwner = ui({ status: "PENDING", actions: flags(["can_confirm", "can_reject", "can_cancel"]) });
  const a = owner.ownerVisitActions(pendingOwner);
  check("O1 owner PENDING: confirm + reject + cancel; never decline/complete", a.confirm && a.reject && a.cancel && !a.decline && !a.complete);
  const legacy = owner.ownerVisitActions(ui({ status: "REQUESTED", actions: flags(["can_confirm", "can_decline", "can_cancel"]) }));
  check("O2 owner legacy REQUESTED: decline (not reject)", legacy.decline && !legacy.reject);
  const confirmed = owner.ownerVisitActions(ui({ status: "CONFIRMED", actions: flags(["can_cancel", "can_complete"]) }));
  check("O3 owner CONFIRMED: cancel + complete", confirmed.cancel && confirmed.complete && !confirmed.confirm);
  check("O4 a Dealer row is treated identically (no app-mode branching)", JSON.stringify(owner.ownerVisitActions({ ...pendingOwner, requesterRole: "BROKER" })) === JSON.stringify(a));
  check("O5 the action -> status table sends REJECTED only for reject and DECLINED only for decline",
    visits.VISIT_ACTION_STATUS.reject === "REJECTED" && visits.VISIT_ACTION_STATUS.decline === "DECLINED");
  check("O7 owner PENDING with no flags -> no buttons (status never implies confirm/reject)",
    !visits.hasAnyVisitAction(owner.ownerVisitActions(ui({ status: "PENDING" }))) &&
      !visits.hasAnyVisitAction(owner.ownerVisitActions(ui({ status: "PENDING", actions: flags() }))));
  check("O8 server flags that are not exactly true map to false through toUiVisit",
    !visits.hasAnyVisitAction(ui({ status: "PENDING", actions: { can_confirm: "true", can_reject: 1, can_cancel: "yes" } }).actions));
  check("O6 hasAnyVisitAction on an all-false owner row is false", !visits.hasAnyVisitAction(owner.ownerVisitActions(ui({ status: "COMPLETED", actions: flags() }))));
}

// --- D7 / statuses ---------------------------------------------------------------
check("S1 D7 PENDING labels", status.getVisitDisplay({ serverStatus: "PENDING" }, "buyer").label === "Awaiting owner" &&
  status.getVisitDisplay({ serverStatus: "PENDING" }, "owner").label === "Awaiting your decision");
check("S2 REJECTED is terminal and in the closed UI bucket", !status.isOpenVisitStatus("REJECTED") && ui({ status: "REJECTED" }).status === "cancelled");
check("S3 owner filters: PENDING awaits, REJECTED is closed",
  owner.matchesOwnerVisitFilter({ serverStatus: "PENDING" }, "awaiting") && owner.matchesOwnerVisitFilter({ serverStatus: "REJECTED" }, "closed") &&
    !owner.matchesOwnerVisitFilter({ serverStatus: "REJECTED" }, "awaiting") && owner.matchesOwnerVisitFilter({ serverStatus: "X" }, "all"));

// --- D6: OwnerVisits paging helpers ---------------------------------------------------
{
  const p1 = [{ id: 1, v: "a" }, { id: 2, v: "a" }];
  const merged = owner.mergeVisitPages(p1, [{ id: 2, v: "b" }, { id: 3, v: "b" }, null, { v: "no id" }]);
  check("P1 pages merge without duplicates; a shifted row is replaced in place",
    JSON.stringify(merged) === JSON.stringify([{ id: 1, v: "a" }, { id: 2, v: "b" }, { id: 3, v: "b" }]));
  check("P2 merge never mutates the loaded page", p1[1].v === "a" && p1.length === 2);
  check("P3 has-more follows the server total", owner.hasMoreOwnerVisits(50, 120) && !owner.hasMoreOwnerVisits(120, 120) && !owner.hasMoreOwnerVisits(3, undefined));
  check("P4 page size stays within the backend limit", owner.OWNER_VISITS_PAGE_SIZE >= 1 && owner.OWNER_VISITS_PAGE_SIZE <= 100);
  check("P5 replaceVisit swaps a row, adds an unseen one first, and removes on null (404)",
    JSON.stringify(owner.replaceVisit(p1, 2, { id: 2, v: "z" })) === JSON.stringify([{ id: 1, v: "a" }, { id: 2, v: "z" }]) &&
      owner.replaceVisit(p1, 9, { id: 9 })[0].id === 9 && JSON.stringify(owner.replaceVisit(p1, 1, null)) === JSON.stringify([{ id: 2, v: "a" }]));
}

// --- D5: highlight helpers ----------------------------------------------------------
check("H1 visit id parsing is strict", owner.highlightVisitId("12") === 12 && owner.highlightVisitId(0) === null &&
  owner.highlightVisitId("x") === null && owner.highlightVisitId(1.5) === null && owner.highlightVisitId(undefined) === null);
check("H2 the highlighted visit is pinned first; others keep server order",
  JSON.stringify(owner.pinHighlightedVisit([{ id: 1 }, { id: 2 }, { id: 3 }], 3).map((v) => v.id)) === "[3,1,2]" &&
    JSON.stringify(owner.pinHighlightedVisit([{ id: 1 }, { id: 2 }], 9).map((v) => v.id)) === "[1,2]" &&
    JSON.stringify(owner.pinHighlightedVisit([{ id: 1 }], null).map((v) => v.id)) === "[1]");

// --- D3: fetch-all paging ---------------------------------------------------------
{
  const pages = (total) => {
    const calls = [];
    const fetchPage = async ({ page, pageSize, propertyListingId }) => {
      calls.push({ page, pageSize, propertyListingId });
      const start = (page - 1) * pageSize;
      const items = Array.from({ length: Math.max(0, Math.min(pageSize, total - start)) }, (_, i) => ({ id: start + i + 1 }));
      return { items, page, page_size: pageSize, total };
    };
    return { calls, fetchPage };
  };
  const big = pages(250);
  const all = await visits.fetchAllOwnerVisits({ propertyListingId: 9 }, big.fetchPage);
  check("F1 every page is read until the total (250 rows -> 3 pages of 100)",
    all.items.length === 250 && all.total === 250 && big.calls.length === 3 && big.calls.every((c) => c.pageSize === 100 && c.propertyListingId === 9));
  const one = pages(7);
  const few = await visits.fetchAllBuyerVisits({}, one.fetchPage);
  check("F2 a short first page stops after one request", few.items.length === 7 && one.calls.length === 1);
  const dup = await visits.fetchAllVisitPages(async ({ page }) => ({ items: page === 1 ? Array.from({ length: 100 }, (_, i) => ({ id: i + 1 })) : [{ id: 100 }, { id: 101 }], total: 101 }));
  check("F3 a row repeated across pages is kept once", dup.items.length === 101 && new Set(dup.items.map((r) => r.id)).size === 101);
  let n = 0;
  const capped = await visits.fetchAllVisitPages(async () => ({ items: Array.from({ length: 100 }, () => ({ id: ++n })), total: 1e9 }));
  check("F4 the page cap bounds a runaway total", capped.items.length === visits.OWNER_VISITS_MAX_PAGES * 100);
  let rejected = false;
  try {
    await visits.fetchAllVisitPages(async ({ page }) => {
      if (page === 2) throw new Error("offline");
      return { items: Array.from({ length: 100 }, (_, i) => ({ id: i + 1 })), total: 200 };
    });
  } catch {
    rejected = true;
  }
  check("F5 a failed page rejects (no partial list treated as the truth)", rejected);
}

// --- Screen wiring (source guards) -------------------------------------------------
{
  const notif = src("features/buyer/screens/NotificationScreen.js");
  check("W1 D5: the owner-visit notification passes its visit id", notif.includes('navigation.navigate("OwnerVisits", { visitId: id });'));
  const modal = src("features/buyer/components/PropertyDetailModal.js");
  check("W2 D3: property detail finds the open visit across every page with the shared open set",
    modal.includes("fetchAllBuyerVisits()") && (modal.match(/isOpenVisitStatus\(v\.serverStatus\)/g) || []).length === 2 && !modal.includes("fetchBuyerVisits("));
  check("W3 D3: an open visit blocks a new request before any POST",
    modal.indexOf("if (scheduledVisit) {\n      setIsScheduleVisitOpen(false);\n      return;\n    }") > -1 &&
      modal.indexOf("if (scheduledVisit) {\n      setIsScheduleVisitOpen(false);") < modal.indexOf("const request = createBuyerVisit({"));
  check("W4 property detail's buyer action path has an in-flight guard and re-reads on refusal",
    modal.includes("if (visitActionInFlight.current) return;") && modal.includes("reloadScheduledVisit(visit.id);"));
  const saved = src("features/buyer/screens/SavedScreen.js");
  check("W5 Activity visit writes: in-flight guard, refusal reload, flag re-check at send time",
    saved.includes("if (visitWriteInFlight.current) return;") && saved.includes("reloadVisitAfterError(visit.id);") &&
      saved.includes("!buyerVisitActions(visit)[action]"));
  const all = [
    "features/owner/screens/OwnerVisitsScreen.js", "features/owner/screens/OwnerLeadDetailScreen.js",
    "features/owner/screens/OwnerLeadsScreen.js", "features/owner/screens/OwnerPropertyLeadsScreen.js",
    "features/owner/screens/OwnerSiteVisitModal.js", "features/buyer/screens/SavedScreen.js",
    "features/buyer/components/PropertyDetailModal.js", "shared/api/visits.js",
  ].map(src);
  check("W6 D2: no reschedule helper, PATCH time or reschedule button remains in visit code",
    all.every((t) => !t.includes("toScheduleModalInitial") && !t.includes("visitPatchBody") && !/["'`](Reschedule(?!d)|Propose New Time)/.test(t)));
  const jsFiles = (dir) => readdirSync(join(SRC, dir), { recursive: true }).filter((f) => String(f).endsWith(".js")).map((f) => join(dir, String(f)));
  const linkers = jsFiles(".").filter((f) => src(f).includes('navigate("OwnerVisits"'));
  check("W7 D4: no new visit entry point (only Owner Dashboard, Owner Profile, notifications and push navigation)",
    JSON.stringify(linkers.map((f) => f.split("/").pop()).sort()) ===
      JSON.stringify(["NotificationScreen.js", "OwnerDashboardScreen.js", "OwnerProfileScreen.js", "pushNavigation.js"]), linkers);
}

if (failures) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nall visit-actions checks passed");
