// M9 contact privacy (mobile error handling).
// The backend refuses a poster reply / visit-proposal note containing contact
// details before the buyer unlocked this property:
//   422 {"detail": {"code": "CONTACT_DETAILS_NOT_ALLOWED", "message": ...}}
// client.js puts the structured detail on error.data. Checks: recognition by
// code, the exact copy on both reply and proposal paths, unrelated errors
// unchanged, and (source guards) the proposal sheet stays open with the note
// on this refusal while other outcomes close it as before.
// Run with: node scripts/contact-privacy.test.mjs
import { copyFileSync, cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { stageRoleDeps, applyRoleImports , stageApiClient } from "./lib/stageRoleDeps.mjs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const src = (p) => readFileSync(join(SRC, p), "utf8");
const tmp = mkdtempSync(join(tmpdir(), "contact-privacy-test-"));
cpSync(SRC, join(tmp, "src"), { recursive: true });
writeFileSync(join(tmp, "package.json"), '{"type":"module"}');
const statusPath = join(tmp, "src", "shared", "utils", "visitStatus.js");
writeFileSync(statusPath, readFileSync(statusPath, "utf8").replace('from "../constants/colors"', 'from "../constants/colors.js"'));
const load = (rel) => import(pathToFileURL(join(tmp, "src", rel)).href);

const privacy = await load("features/owner/utils/contactPrivacy.js");
const ownerVisits = await load("features/owner/utils/ownerVisits.js");
// owner.js pulls in role helpers that import react-native: stage them like
// scripts/owner-replies.test.mjs does.
const tmp2 = mkdtempSync(join(tmpdir(), "contact-privacy-owner-"));
stageRoleDeps(tmp2, { buyerModeFile: "roleBuyerMode.js" });
stageApiClient(tmp2);
copyFileSync(join(SRC, "shared", "api", "mappers.js"), join(tmp2, "mappers.js"));
writeFileSync(
  join(tmp2, "owner.js"),
  readFileSync(join(SRC, "features", "owner", "api", "owner.js"), "utf8")
    .replace(/from "[^"]*client(\.js)?"/g, 'from "./client.js"')
    .replace(/from "[^"]*mappers(\.js)?"/g, 'from "./mappers.js"')
    .replace(/from "[^"]*buyerMode(\.js)?"/g, 'from "./buyerMode.js"'),
);
writeFileSync(join(tmp2, "buyerMode.js"), "export const withBuyerMode = (fn) => fn();\n");
applyRoleImports(tmp2, ["owner.js"]);
const ownerApi = await import(pathToFileURL(join(tmp2, "owner.js")).href);

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log(`ok - ${name}`);
  else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

const MSG = "Phone numbers can be shared after the buyer unlocks your contact.";
const refusal = { status: 422, kind: "validation", detail: undefined, data: { code: "CONTACT_DETAILS_NOT_ALLOWED", message: "x" } };

check("P1 the exact approved copy", privacy.CONTACT_DETAILS_MESSAGE === MSG);
check(
  "P1b the inline copies in owner.js and ownerVisits.js match the shared module",
  [src("features/owner/api/owner.js"), src("features/owner/utils/ownerVisits.js")].every(
    (t) => t.includes(`const CONTACT_DETAILS_MESSAGE = "${MSG}";`) && t.includes('error.data.code === "CONTACT_DETAILS_NOT_ALLOWED"')
  )
);
check("P2 recognised by code on error.data", privacy.isContactDetailsRefusal(refusal));
check(
  "P3 not recognised without the code / on other statuses",
  !privacy.isContactDetailsRefusal({ status: 422, detail: "Lead is closed" }) &&
    !privacy.isContactDetailsRefusal({ status: 402, data: { code: "CONTACT_DETAILS_NOT_ALLOWED" } }) &&
    !privacy.isContactDetailsRefusal(null)
);
check("R1 reply refusal shows the privacy copy (not the length message)", ownerApi.ownerReplyErrorMessage(refusal) === MSG);
check("R2 closed-lead reply copy unchanged", ownerApi.ownerReplyErrorMessage({ status: 422, detail: "Lead is closed" }) === "This lead is closed, so replies are turned off.");
check("R3 429 reply copy unchanged", /lot of messages/.test(ownerApi.ownerReplyErrorMessage({ status: 429 })));
const v = ownerVisits.ownerVisitErrorMessage(refusal, "propose");
check("V1 proposal refusal shows the privacy copy", v.title === "Couldn't propose visit" && v.message === MSG, v);
check(
  "V2 other proposal 422s keep the server's text",
  ownerVisits.ownerVisitErrorMessage({ status: 422, detail: "Visit already open" }, "propose").message === "Visit already open"
);

// --- source guards (React screens cannot run here) ---
const modal = src("features/owner/screens/OwnerSiteVisitModal.js");
check(
  "S1 the owner sheet holds its close while the request is pending and keeps it open on KEEP_SHEET_OPEN",
  modal.includes("if (pending.current || !onVisitScheduled) return;") &&
    modal.includes("if (!pending.current) onClose();") &&
    modal.includes("if (outcome !== KEEP_SHEET_OPEN) onClose();")
);
for (const screen of ["OwnerLeadDetailScreen.js", "OwnerLeadsScreen.js", "OwnerPropertyLeadsScreen.js"]) {
  const s = src(`features/owner/screens/${screen}`);
  const keep = s.indexOf("if (isContactDetailsRefusal(error)) return KEEP_SHEET_OPEN;");
  const closeAfter = s.indexOf("if (isClosedLeadError(error)) {", keep);
  check(`S2 ${screen}: the privacy refusal returns KEEP_SHEET_OPEN before any sheet-closing branch`, keep > 0 && closeAfter > keep);
}
const detail = src("features/owner/screens/OwnerLeadDetailScreen.js");
check(
  "S3 reply: nothing is added on failure and the draft is kept",
  detail.includes("setLead((prev) => applyOwnerReply(prev, sent));") &&
    detail.indexOf("setReplyText(\"\");") < detail.indexOf("} catch (error) {", detail.indexOf("const handleSendReply")) &&
    detail.includes('Alert.alert("Reply not sent", ownerReplyErrorMessage(error));')
);
check("S4 double-submit guard on replies intact", detail.includes("if (replySending) return;"));

if (failures) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nall contact-privacy checks passed");
