// Tests for adaptive phone/email login identifier detection, email OTP APIs,
// conditional details validation (Scenario A vs B), and post-OTP back-navigation locks.
// Run with: node scripts/adaptive-email-login.test.mjs
import { stageApiClient } from "./lib/stageRoleDeps.mjs";
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const readSrc = (rel) => readFileSync(join(SRC, rel), "utf8");

const tmp = mkdtempSync(join(tmpdir(), "adaptive-login-test-"));
stageApiClient(tmp);
copyFileSync(join(SRC, "features/auth/phone.js"), join(tmp, "phone.js"));
copyFileSync(join(SRC, "features/auth/loginIdentifier.js"), join(tmp, "loginIdentifier.js"));
const put = (name, text) => writeFileSync(join(tmp, name), text);
put("features.js", readSrc("shared/constants/features.js"));
put(
  "session.js",
  readSrc("features/auth/session.js").replace(/from "[^"]*constants\/features(\.js)?"/g, 'from "./features.js"')
);
writeFileSync(
  join(tmp, "auth.js"),
  readSrc("features/auth/api/auth.js").replace(/from "[^"]*client\.js"/g, 'from "./client.js"')
);

const imp = (f) => import(pathToFileURL(join(tmp, f)).href);
const clientMod = await imp("client.js");
const idMod = await imp("loginIdentifier.js");
const authMod = await imp("auth.js");
const sessionMod = await imp("session.js");

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

// 1. Temporary email-only login validation + preserved adaptive identifier helpers
check(
  "E1 empty email is invalid with expected prompt",
  idMod.EMAIL_ONLY_LOGIN_MODE === true &&
    idMod.evaluateEmailLogin("   ").empty === true &&
    idMod.evaluateEmailLogin("   ").valid === false
);
check(
  "E2 valid email trims whitespace and normalizes lowercase",
  idMod.evaluateEmailLogin("  Alice.Test@Restamp.IN ").valid === true &&
    idMod.evaluateEmailLogin("  Alice.Test@Restamp.IN ").email === "alice.test@restamp.in"
);
check(
  "E3 invalid emails rejected",
  !idMod.evaluateEmailLogin("notanemail").valid &&
    !idMod.evaluateEmailLogin("alice@invalid").valid &&
    !idMod.evaluateEmailLogin("9876543210").valid &&
    !idMod.evaluateEmailLogin("tést@example.com").valid
);
// Future adaptive phone/email helper remains intact for later restoration
check("I1 empty input is neutral/invalid", idMod.evaluateLoginIdentifier("", "+91").mode === "neutral" && !idMod.evaluateLoginIdentifier("", "+91").valid);
check("I2 valid 10-digit Indian mobile detected as phone", idMod.evaluateLoginIdentifier("9876543210", "+91").mode === "phone" && idMod.evaluateLoginIdentifier("9876543210", "+91").valid);
check("I3 incomplete phone rejected", idMod.evaluateLoginIdentifier("98765", "+91").mode === "phone" && !idMod.evaluateLoginIdentifier("98765", "+91").valid);
check("I4 valid email detected & normalized", idMod.evaluateLoginIdentifier("  Alice.Test@Restamp.IN ", "+91").mode === "email" && idMod.evaluateLoginIdentifier("  Alice.Test@Restamp.IN ", "+91").valid && idMod.evaluateLoginIdentifier("  Alice.Test@Restamp.IN ", "+91").email === "alice.test@restamp.in");
check("I5 invalid email detected as email & rejected", idMod.evaluateLoginIdentifier("alice@invalid", "+91").mode === "email" && !idMod.evaluateLoginIdentifier("alice@invalid", "+91").valid);
check("I6 non-ASCII email rejected", !idMod.isValidEmailAddress("tést@example.com"));

// 2. Conditional Details validation (Scenario A vs B)
check(
  "D1 Scenario A (phone login) allows blank optional email",
  idMod.validateOnboardingDetails({
    loginMethod: "phone",
    fullName: "Priya Sharma",
    email: "",
    phoneDigitsValue: "9876543210",
    countryCode: "+91",
  }).valid === true
);
check(
  "D2 Scenario A rejects empty full name",
  idMod.validateOnboardingDetails({
    loginMethod: "phone",
    fullName: "   ",
    email: "",
    phoneDigitsValue: "9876543210",
    countryCode: "+91",
  }).field === "fullName"
);
check(
  "D3 Scenario B (email login) rejects missing phone",
  idMod.validateOnboardingDetails({
    loginMethod: "email",
    fullName: "Priya Sharma",
    email: "priya@example.com",
    phoneDigitsValue: "",
    countryCode: "+91",
  }).field === "phone"
);
check(
  "D4 Scenario B rejects short invalid phone",
  idMod.validateOnboardingDetails({
    loginMethod: "email",
    fullName: "Priya Sharma",
    email: "priya@example.com",
    phoneDigitsValue: "98765",
    countryCode: "+91",
  }).field === "phone"
);
check(
  "D5 Scenario B accepts valid full name + verified email + 10-digit phone",
  idMod.validateOnboardingDetails({
    loginMethod: "email",
    fullName: "Priya Sharma",
    email: "priya@example.com",
    phoneDigitsValue: "9876543210",
    countryCode: "+91",
  }).formattedPhone === "+919876543210"
);

// 3. Email OTP API & completeRegistration payload contracts
const apiCalls = [];
globalThis.fetch = async (url, opts = {}) => {
  apiCalls.push({ url: String(url), method: opts.method, body: opts.body });
  return { ok: true, status: 200, json: async () => ({ message: "ok", access_token: "tok" }) };
};
await authMod.requestEmailOtp("buyer@example.com");
await authMod.verifyEmailOtp("buyer@example.com", "123456");
await authMod.completeRegistration({
  displayName: "Buyer User",
  email: "buyer@example.com",
  phone: "+919876543210",
  role: "BUYER",
});
check(
  "A1 email OTP endpoints & complete-registration phone field",
  apiCalls[0].url.endsWith("/auth/email/otp/request") &&
    apiCalls[1].url.endsWith("/auth/email/otp/verify") &&
    apiCalls[2].body === JSON.stringify({
      display_name: "Buyer User",
      role: "BUYER",
      email: "buyer@example.com",
      phone: "+919876543210",
    })
);

// 4. Duplicate phone registration 409 handling vs other 409/422 errors
globalThis.fetch = async () => ({
  ok: false,
  status: 409,
  json: async () => ({
    detail: {
      code: "PHONE_ALREADY_REGISTERED",
      message:
        "This phone number is already associated with an account. Please log in using your existing account.",
    },
  }),
});
let dupPhoneErr = null;
try {
  await authMod.completeRegistration({
    displayName: "Buyer User",
    email: "buyer@example.com",
    phone: "+919876543210",
    role: "BUYER",
  });
} catch (e) {
  dupPhoneErr = e;
}
const dupAlert = idMod.classifyCompleteRegistrationError(dupPhoneErr);
check(
  "C1 HTTP 409 PHONE_ALREADY_REGISTERED shows exact duplicate phone popup",
  clientMod.isApiError(dupPhoneErr) &&
    dupAlert.kind === "duplicate_phone" &&
    dupAlert.title === "Phone number already registered" &&
    dupAlert.message ===
      "This phone number is already associated with an account. Please log in using your existing account." &&
    dupAlert.buttonText === "OK"
);

globalThis.fetch = async () => ({
  ok: false,
  status: 409,
  json: async () => ({ detail: "Registration is already completed" }),
});
let completedErr = null;
try {
  await authMod.completeRegistration({
    displayName: "Buyer User",
    email: "buyer@example.com",
    phone: "+919876543210",
    role: "BUYER",
  });
} catch (e) {
  completedErr = e;
}
const otherConflict = idMod.classifyCompleteRegistrationError(completedErr);
check(
  "C2 other HTTP 409 conflicts never trigger duplicate phone popup",
  otherConflict.kind === "conflict" &&
    otherConflict.title === "Could Not Complete Registration" &&
    otherConflict.message === "Registration is already completed"
);

const otherCodeErr = new clientMod.ApiError("retry", 409, undefined, "Request failed (409).");
otherCodeErr.data = { code: "SOME_OTHER_CONFLICT", message: "Different conflict reason" };
check(
  "C3 structured non-phone 409 preserves other handling",
  !idMod.isDuplicatePhoneRegistrationError(otherCodeErr) &&
    idMod.classifyCompleteRegistrationError(otherCodeErr).kind === "conflict" &&
    idMod.classifyCompleteRegistrationError(otherCodeErr).message === "Different conflict reason"
);

// 5. Back navigation prevention helpers
check("B1 blocks Android Back in post-OTP steps (>=3)", sessionMod.shouldBlockPostOtpBack({ isAuthenticated: true, isProfileComplete: false, step: 3 }) === true);
check("B2 does NOT block Back on Login step 0/2 before verification", sessionMod.shouldBlockPostOtpBack({ isAuthenticated: false, isProfileComplete: false, step: 2 }) === false);
let replacedUrl = null;
sessionMod.clearAuthEntryFromBrowserHistory({
  location: { pathname: "/", search: "" },
  history: { replaceState: (_s, _t, u) => { replacedUrl = u; } },
});
check("B3 clears browser history state cleanly on web", replacedUrl === "/");

// 6. Wiring assertions in UI + Navigator
const loginSrc = readSrc("features/auth/screens/LoginScreen.js");
const navSrc = readSrc("shared/navigation/AppNavigator.js");
const roleViewSrc = readSrc("features/auth/components/RoleSelectionView.js");
const authCtxSrc = readSrc("features/auth/context/AuthContext.js");

check(
  "W1 LoginScreen uses email-only login & disables phone login calls",
  loginSrc.includes("evaluateEmailLogin") &&
    loginSrc.includes("requestEmailOtp") &&
    loginSrc.includes("verifyEmailOtp") &&
    !loginSrc.includes("requestOtp(") &&
    !loginSrc.includes("verifyOtp(")
);
check(
  "W1b LoginScreen renders exact temporary email-only presentation",
  loginSrc.includes("Welcome to Restamp") &&
    loginSrc.includes("Enter your email address to continue.") &&
    loginSrc.includes("Continue with email") &&
    loginSrc.includes("disabled={!isEmailLoginValid || busy}") &&
    !loginSrc.includes("Mobile number or email")
);
check("W2 LoginScreen blocks post-OTP Android back & guards completed session", loginSrc.includes("BackHandler.addEventListener") && loginSrc.includes("shouldBlockPostOtpBack") && loginSrc.includes("isAuthenticated && user?.isProfileComplete"));
check("W3 Step 3 Details has verified email, mandatory phone, and duplicate-phone popup guard", loginSrc.includes("Verified") && loginSrc.includes("Required so buyers and owners can contact you.") && loginSrc.includes("classifyCompleteRegistrationError") && loginSrc.includes("duplicatePhonePopupOpenRef"));
check("W4 AppNavigator prevents returning to Login after auth", navSrc.includes("handleNavStateChange") && navSrc.includes("gestureEnabled: !isAuthenticated"));
check("W5 RoleSelectionView hides back button when onBack is null", roleViewSrc.includes('typeof onBack === "function"'));
check("W6 AuthContext forwards phone in completeOnboarding", authCtxSrc.includes("phone: (updatedMe && updatedMe.phone) || phone || prev?.phone"));

console.log(failures === 0 ? "\nall adaptive-email-login tests passed" : `\n${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
