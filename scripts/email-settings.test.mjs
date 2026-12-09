// Notification system Phase 3 (mobile): contact email + verification +
// email preferences. API contract, pure helpers, honest states and wiring.
// Run with: node scripts/email-settings.test.mjs  (plain node, no deps)
//
// Pure modules are copied to a tmp dir and imported for real (the API module
// runs on the real client.js against a mocked fetch). React screens import
// React Native and cannot run here; their wiring is guarded by source-text
// assertions.
import { stageApiClient } from "./lib/stageRoleDeps.mjs";
import { mkdtempSync, copyFileSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const src = (p) => readFileSync(join(SRC, p), "utf8");
const tmp = mkdtempSync(join(tmpdir(), "email-settings-test-"));
stageApiClient(tmp);
copyFileSync(join(SRC, "shared/api/email.js"), join(tmp, "email.js"));
copyFileSync(join(SRC, "shared/data/emailCore.js"), join(tmp, "emailCore.js"));
const imp = (f) => import(pathToFileURL(join(tmp, f)).href);
const client = await imp("client.js");
const api = await imp("email.js");
const core = await imp("emailCore.js");

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

// ---------------------------------------------------------------------------
// A. API contract (real client.js, mocked fetch)
// ---------------------------------------------------------------------------
const calls = [];
let nextResponse = () => ({ status: 200, body: {} });
globalThis.fetch = async (url, opts = {}) => {
  calls.push({ url: String(url), method: opts.method || "GET", headers: opts.headers || {}, body: opts.body });
  const r = nextResponse();
  return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
};
client.setAuthToken("tok-E");
const base = client.API_BASE_URL;
const STATUS = { email: "me@example.com", verified: false, verified_at: null, delivery_available: true,
  preferences: { enquiries: true, visits: false, listings: true }, debug_code: null };
nextResponse = () => ({ status: 200, body: STATUS });

await api.fetchEmailStatus();
check("A1 status -> GET /users/me/email with the Bearer token",
  calls.at(-1).method === "GET" && calls.at(-1).url === `${base}/users/me/email` && calls.at(-1).headers.Authorization === "Bearer tok-E", calls.at(-1));
await api.saveEmailAddress("Me@Example.com");
check("A2 save -> PUT /users/me/email {email} (server normalises)",
  calls.at(-1).method === "PUT" && calls.at(-1).url === `${base}/users/me/email` && JSON.parse(calls.at(-1).body).email === "Me@Example.com", calls.at(-1));
await api.resendEmailCode();
check("A3 resend -> POST /users/me/email/verification", calls.at(-1).method === "POST" && calls.at(-1).url === `${base}/users/me/email/verification`);
await api.verifyEmailCode("123456");
check("A4 verify -> POST /users/me/email/verify {code}",
  calls.at(-1).method === "POST" && calls.at(-1).url === `${base}/users/me/email/verify` && JSON.parse(calls.at(-1).body).code === "123456");
await api.saveEmailPreferences({ enquiries: false, visits: 1, listings: undefined });
check("A5 preferences -> PUT /users/me/email/preferences with strict booleans",
  calls.at(-1).method === "PUT" && calls.at(-1).url === `${base}/users/me/email/preferences` &&
  calls.at(-1).body === JSON.stringify({ enquiries: false, visits: true, listings: false }), calls.at(-1).body);
nextResponse = () => ({ status: 204, body: null });
check("A6 remove -> DELETE /users/me/email (204 -> null)", (await api.removeEmailAddress()) === null && calls.at(-1).method === "DELETE");
check("A7 no call carries a user id (always the signed-in account)", calls.every((c) => !/\/users\/\d+/.test(c.url) && !/user_id/.test(c.body || "")));
nextResponse = () => ({ status: 422, body: { detail: "Invalid or expired code" } });
let err = null;
try { await api.verifyEmailCode("000000"); } catch (e) { err = e; }
check("A8 a wrong code surfaces as ApiError 422 (validation)", err && err.status === 422 && err.kind === "validation");
nextResponse = () => ({ status: 429, body: { detail: "Too many requests" } });
err = null;
try { await api.resendEmailCode(); } catch (e) { err = e; }
check("A9 rate limit surfaces as status 429", err && err.status === 429);
nextResponse = () => ({
  status: 200,
  body: {
    message: "We've sent a verification code to your new email address.",
    new_email: "new.addr@example.com",
    expires_in_seconds: 600,
    resend_cooldown_seconds: 60,
  },
});
const chReq = await api.requestEmailChange("new.addr@example.com");
check(
  "A10 requestEmailChange -> POST /users/me/email/change/request {new_email} without debug_code",
  calls.at(-1).method === "POST" &&
    calls.at(-1).url === `${base}/users/me/email/change/request` &&
    JSON.parse(calls.at(-1).body).new_email === "new.addr@example.com" &&
    chReq.debug_code === undefined
);
nextResponse = () => ({
  status: 200,
  body: {
    message: "Your email address has been updated successfully.",
    email: "new.addr@example.com",
    verified: true,
    verified_at: "2026-12-04T10:30:00Z",
    delivery_available: true,
    preferences: { enquiries: true, visits: true, listings: true },
  },
});
const chVer = await api.verifyEmailChange("new.addr@example.com", "654321");
check(
  "A11 verifyEmailChange -> POST /users/me/email/change/verify {new_email, code}",
  calls.at(-1).method === "POST" &&
    calls.at(-1).url === `${base}/users/me/email/change/verify` &&
    calls.at(-1).body === JSON.stringify({ new_email: "new.addr@example.com", code: "654321" }) &&
    chVer.verified === true &&
    chVer.email === "new.addr@example.com"
);

// ---------------------------------------------------------------------------
// B. Validation mirrors the backend (server stays authoritative)
// ---------------------------------------------------------------------------
check("B1 normalisation = trim + lower-case", core.normalizeEmailInput("  User.Name+tag@Example.COM ") === "user.name+tag@example.com");
const good = ["a@b.co", "first_last@sub.domain.in", "user.name+tag@example.com"];
const bad = ["", "plain", "a@b", "a@@b.com", "@b.com", "a@.com", "a..b@c.com", ".a@c.com", "a b@c.com",
  "a@c.com\nBcc: x@y.com", "a@-c.com", "a@c.123", "ä@c.com", "a@exämple.com", "x".repeat(65) + "@c.com", "a@c.c", "<a@c.com>", "a@c.com,b@c.com"];
check("B2 plausible addresses accepted", good.every(core.isPlausibleEmail), good.filter((g) => !core.isPlausibleEmail(g)));
check("B3 malformed / injected / non-ASCII addresses rejected", bad.every((b) => !core.isPlausibleEmail(b)), bad.filter(core.isPlausibleEmail));
check("B4 code shape = exactly 6 digits", core.isCodeShape("012345") && !core.isCodeShape("12345") && !core.isCodeShape("1234567") && !core.isCodeShape("12a456"));

// ---------------------------------------------------------------------------
// C. Status mapping + honest messages
// ---------------------------------------------------------------------------
const s1 = core.toEmailStatus(STATUS);
check("C1 status mapping", s1.email === "me@example.com" && !s1.verified && s1.deliveryAvailable && s1.preferences.visits === false && s1.debugCode === null);
check("C2 a partial/empty response maps to a safe 'not added' state",
  JSON.stringify(core.toEmailStatus(null)) === JSON.stringify({ email: null, verified: false, verifiedAt: null, deliveryAvailable: false,
    preferences: { enquiries: true, visits: true, listings: true }, debugCode: null }));
check("C3 'verified' is never claimed without an address", core.toEmailStatus({ verified: true }).verified === false);
check("C4 a debug code is accepted only in the 6-digit shape", core.toEmailStatus({ email: "a@b.co", debug_code: "123456" }).debugCode === "123456" &&
  core.toEmailStatus({ email: "a@b.co", debug_code: "<script>" }).debugCode === null);
check("C5 status labels", core.emailStatusLabel(null) === "Not added" && core.emailStatusLabel(s1) === "Not verified" &&
  core.emailStatusLabel({ email: "a@b.co", verified: true }) === "Verified");
check("C6 header text marks an unverified address", core.emailHeaderText(s1, "x") === "me@example.com · Not verified" &&
  core.emailHeaderText({ email: "a@b.co", verified: true }) === "a@b.co" && core.emailHeaderText(null, "Email not provided") === "Email not provided");
check("C7 code-sent message is honest about delivery",
  core.codeSentMessage({ email: "a@b.co", verified: false, deliveryAvailable: true }) === "We've sent a 6-digit code to a@b.co." &&
  /isn't switched on yet/.test(core.codeSentMessage({ email: "a@b.co", verified: false, deliveryAvailable: false, debugCode: null })) &&
  /development code/.test(core.codeSentMessage({ email: "a@b.co", verified: false, deliveryAvailable: false, debugCode: "123456" })) &&
  core.codeSentMessage({ email: "a@b.co", verified: true }) === null);
const m = (status, kind, action) => core.emailErrorMessage({ status, kind }, action);
check("C8 error messages by meaning",
  m(0, "offline", "save").startsWith("Couldn't reach the server") && m(0, "timeout", "verify").startsWith("Couldn't reach the server") &&
  m(429, "retry", "resend").startsWith("Too many requests") && m(422, "validation", "verify").startsWith("That code is invalid") &&
  m(422, "validation", "save") === "Please enter a valid email address." && m(409, "retry", "resend") === "Add an email address first." &&
  m(409, "retry", "prefs") === "Add an email address first." && m(409, "retry", "save") === "Please try again." &&
  m(401, "login", "save").startsWith("Your session has expired") && m(403, "denied", "prefs").startsWith("Your account can't") &&
  m(500, "retry", "load") === "Couldn't load your email settings.");
check("C9 optional categories match the backend preferences; account email is mandatory",
  core.EMAIL_PREFERENCE_ITEMS.map((i) => i.key).join(",") === "enquiries,visits,listings" && /always sent/.test(core.MANDATORY_EMAIL_NOTE));

// ---------------------------------------------------------------------------
// D. Wiring (source assertions)
// ---------------------------------------------------------------------------
const nav = src("shared/navigation/AppNavigator.js");
check("D1 EmailSettings route registered behind the auth guard",
  nav.includes("const GuardedEmailSettings = guarded(EmailSettingsScreen);") && nav.includes('<Stack.Screen name="EmailSettings" component={GuardedEmailSettings} />'));
for (const [label, path] of [["buyer", "features/buyer/screens/ProfileScreen.js"], ["owner", "features/owner/screens/OwnerProfileScreen.js"],
  ["dealer", "features/dealerArea/screens/DealerAreaProfileScreen.js"]]) {
  const s = src(path);
  check(`D2 ${label} profile links to the ONE shared screen and shows the server email`,
    s.includes('navigation.navigate("EmailSettings")') && s.includes("useEmailStatus()") && s.includes("emailHeaderText(emailStatus"));
}
const profile = src("features/buyer/screens/ProfileScreen.js");
check("D3 buyer edit modal no longer fakes an email save", !/editEmail|setEditEmail/.test(profile) && !/email: updatedEmail/.test(profile));
check(
  // The HEADER shows the server email state; the name editor's real email field
  // (saveProfileEmail -> PATCH /users/me) may still pre-fill from the profile.
  "D4 owner header no longer shows a local placeholder email",
  (() => {
    const owner = src("features/owner/screens/OwnerProfileScreen.js");
    return owner.includes('<Text style={styles.emailText}>{emailHeaderText(emailStatus, "Email not provided")}</Text>') &&
      !/<Text style=\{styles\.emailText\}>\{ownerProfile\.email \|\|/.test(owner);
  })()
)
const screen = src("features/buyer/screens/EmailSettingsScreen.js");
check("D5 screen applies only server-confirmed state (switches follow status, not local toggles)",
  screen.includes("value={!!(status && status.preferences[item.key])}") && screen.includes("saveEmailPreferences(next)") && !/setPreferences\(/.test(screen));
check(
  "D6 email-change UI never displays development OTP codes and refreshes profile on verify",
  !screen.includes("debugCode") &&
    !screen.includes("Development code") &&
    !/349086/.test(screen) &&
    screen.includes("requestEmailChange(") &&
    screen.includes("verifyEmailChange(") &&
    screen.includes("refreshMe()") &&
    screen.includes("Your email address has been updated successfully.")
);
check("D7 account isolation: results from another account are dropped", screen.includes("accountEpoch.current !== epoch") && screen.includes("[userId]"));
check("D8 honest states: loading, load error with retry, delivery-off notice, mandatory note",
  screen.includes("Loading email settings") && screen.includes("Couldn't load email settings") && screen.includes("Try again") &&
  screen.includes("Email verification service is unavailable right now") && screen.includes("MANDATORY_EMAIL_NOTE"));
check(
  "C10 email-change error messages & same-email/valid validation",
  core.emailErrorMessage({ status: 409, data: { code: "EMAIL_ALREADY_REGISTERED" } }, "change_request").includes("already registered") &&
    core.emailErrorMessage({ status: 422, data: { code: "SAME_AS_CURRENT_EMAIL" } }, "change_request").includes("different") &&
    core.emailErrorMessage({ status: 422, data: { code: "INVALID_OR_EXPIRED_CODE" } }, "change_verify").includes("invalid or has expired") &&
    core.emailErrorMessage({ status: 503 }, "change_request").includes("unavailable") &&
    !core.validateNewEmailChange({ currentEmail: "a@b.co", newEmail: "A@B.CO", isCurrentVerified: true }).valid &&
    core.validateNewEmailChange({ currentEmail: "a@b.co", newEmail: "  New@B.CO ", isCurrentVerified: true }).normalizedEmail === "new@b.co"
);
const hook = src("shared/data/useEmailStatus.js");
check("D9 profile-header hook drops a previous account's status", hook.includes("setStatus(null);") && hook.includes("[userId]") && hook.includes("seq.current !== mine"));
function walk(dir) {
  return readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
}
const allSrc = walk(SRC).filter((p) => p.endsWith(".js")).map((p) => readFileSync(p, "utf8")).join("\n");
check("D10 no email provider setting or credential anywhere in the app", !/RESEND_API_KEY|SMTP_PASSWORD|SMTP_HOST|EMAIL_PROVIDER|api\.resend\.com/.test(allSrc));

console.log(failures === 0 ? "\nall email settings checks passed" : `\n${failures} email settings check(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
