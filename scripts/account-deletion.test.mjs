// Regression tests for the mobile Delete Account flow across all role profiles.
// Run with: node scripts/account-deletion.test.mjs
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const readSrc = (rel) => readFileSync(join(ROOT, rel), "utf8");

async function loadTestModules() {
  const tmp = mkdtempSync(join(tmpdir(), "acct-del-test-"));
  cpSync(join(ROOT, "src"), join(tmp, "src"), { recursive: true });
  writeFileSync(join(tmp, "package.json"), '{"type":"module"}');
  process.env.EXPO_PUBLIC_API_BASE_URL = "https://api.restamp.in";
  process.env.EXPO_PUBLIC_APP_ENV = "production";
  const client = await import(pathToFileURL(join(tmp, "src/shared/api/client.js")).href);
  const authApi = await import(pathToFileURL(join(tmp, "src/features/auth/api/auth.js")).href);
  const helpers = await import(pathToFileURL(join(tmp, "src/shared/utils/accountDeletion.js")).href);
  return { tmp, client, authApi, helpers };
}

let tmpDir;
try {
  const { tmp, client, authApi, helpers } = await loadTestModules();
  tmpDir = tmp;

  // 1. Validation & status helpers
  assert.equal(helpers.sanitizeOtpCode("12ab34cd5678"), "123456");
  assert.equal(helpers.isValidDeletionOtp("654321"), true);
  assert.equal(helpers.isValidDeletionOtp("12345"), false);
  assert.equal(helpers.isValidDeletionConfirmWord("delete"), true);
  assert.equal(helpers.isValidDeletionConfirmWord(" DELETE "), true);
  assert.equal(helpers.isValidDeletionConfirmWord("REMOVE"), false);
  assert.equal(
    helpers.isPermanentDeletionResult({ status: "COMPLETED", request_ref: "DEL-20261214-ABCD1234" }),
    true
  );
  assert.equal(helpers.isPermanentDeletionResult({ status: "PENDING_VERIFICATION" }), false);
  assert.equal(helpers.isPermanentDeletionResult(null), false);

  // 2. API client behavior: wrong OTP 401 on /auth/delete-account/confirm must NOT
  //    trigger token refresh or forced logout (_onUnauthorized)
  const calls = [];
  let unauthorizedCount = 0;
  let refreshCount = 0;
  client.setAuthToken("jwt-active-token");
  client.setUnauthorizedHandler(() => {
    unauthorizedCount += 1;
  });
  client.setRefreshSessionHandler(async () => {
    refreshCount += 1;
    return { ok: true, accessToken: "new-token" };
  });

  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), method: init?.method, headers: init?.headers, body: init?.body });
      if (String(url).endsWith("/auth/delete-account/request")) {
        return new Response(
          JSON.stringify({
            request_ref: "DEL-20261214-AAAA1111",
            status: "PENDING_VERIFICATION",
            channel: "EMAIL_OTP",
            masked_destination: "us**@example.com",
            expires_in_seconds: 600,
            message: "Sent",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (String(url).endsWith("/auth/delete-account/confirm")) {
        const parsed = JSON.parse(String(init?.body || "{}"));
        if (parsed.code !== "654321") {
          return new Response(
            JSON.stringify({ detail: "Invalid or expired verification code." }),
            { status: 401, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify({
            request_ref: parsed.request_ref,
            status: "COMPLETED",
            completed_at: "2026-12-14T13:00:00Z",
            message: "Deleted",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("{}", { status: 404 });
    };

    const reqOut = await authApi.requestAuthenticatedAccountDeletion({ channel: "EMAIL" });
    assert.equal(reqOut.request_ref, "DEL-20261214-AAAA1111");
    assert.equal(calls[0].headers.Authorization, "Bearer jwt-active-token");

    // Wrong OTP -> throws 401, does NOT trigger refresh or logout!
    await assert.rejects(
      () =>
        authApi.confirmAuthenticatedAccountDeletion({
          code: "000000",
          confirmationText: "DELETE",
          requestRef: reqOut.request_ref,
        }),
      (err) => {
        assert.equal(err.status, 401);
        assert.match(helpers.formatAccountDeletionError(err, "confirm"), /Invalid or expired/);
        return true;
      }
    );
    assert.equal(refreshCount, 0);
    assert.equal(unauthorizedCount, 0);

    // Valid OTP -> returns COMPLETED
    const confOut = await authApi.confirmAuthenticatedAccountDeletion({
      code: "654321",
      confirmationText: "DELETE",
      requestRef: reqOut.request_ref,
    });
    assert.equal(helpers.isPermanentDeletionResult(confOut), true);
    assert.equal(confOut.request_ref, "DEL-20261214-AAAA1111");

    // Network failure formatting keeps safe message
    globalThis.fetch = async () => {
      throw new TypeError("Network request failed");
    };
    await assert.rejects(
      () => authApi.requestAuthenticatedAccountDeletion({ channel: "EMAIL" }),
      (err) => {
        assert.match(helpers.formatAccountDeletionError(err, "request"), /No internet connection/);
        return true;
      }
    );
  } finally {
    globalThis.fetch = origFetch;
  }

  // 3. Profile screens & DeleteAccountModal integration invariants
  const profileScreens = [
    "src/features/buyer/screens/ProfileScreen.js",
    "src/features/owner/screens/OwnerProfileScreen.js",
    "src/features/dealerArea/screens/DealerAreaProfileScreen.js",
  ];
  for (const rel of profileScreens) {
    const src = readSrc(rel);
    assert.match(src, /DeleteAccountModal/, `${rel} must render DeleteAccountModal`);
    assert.match(src, /Delete Account/, `${rel} must display Delete Account option`);
    assert.doesNotMatch(src, /\/auth\/close-account/, `${rel} must not use close-account`);
  }
  // DealerProfileScreen delegates directly to OwnerProfileScreen
  assert.match(readSrc("src/features/dealer/screens/DealerProfileScreen.js"), /OwnerProfileScreen/);

  const modalSrc = readSrc("src/shared/components/DeleteAccountModal.js");
  assert.match(modalSrc, /inFlightRef/, "Modal must prevent duplicate submissions with ref guard");
  assert.match(modalSrc, /hasVerifiedEmail/, "Modal must gate deletion OTP strictly on verified email status");
  assert.match(modalSrc, /email_verified === true/, "Modal must verify authUser.email_verified explicitly");
  assert.match(modalSrc, /emailStatus\.verified === true/, "Modal must verify emailStatus.verified explicitly");
  assert.match(modalSrc, /completeDeletedAccountSession/, "Modal must clear local credentials via AuthContext");
  assert.match(modalSrc, /isPermanentDeletionResult/, "Modal must confirm server completion before cleanup");
  assert.match(modalSrc, /ACCOUNT_DELETION_RETAINED_ITEMS/, "Modal must render financial retention disclosure");
  assert.match(
    helpers.ACCOUNT_DELETION_RETAINED_ITEMS.join(" "),
    /Indian tax, GST, and accounting laws/,
    "Retention disclosure must state accurate statutory tax requirement without unverified fixed claims"
  );
  assert.doesNotMatch(modalSrc, /close-account/, "Modal must never use soft close-account endpoint");

  // 4. Play Store Android release configuration checks (versionCode 3 + com.restamp.app)
  const appJson = JSON.parse(readSrc("app.json"));
  assert.equal(appJson.expo.android.package, "com.restamp.app");
  assert.equal(appJson.expo.android.versionCode, 3);

  const authCtxSrc = readSrc("src/features/auth/context/AuthContext.js");
  assert.match(authCtxSrc, /completeDeletedAccountSession/);
  assert.match(authCtxSrc, /clearAuthSession/);
  assert.match(authCtxSrc, /resetToLogin/);

  console.log("PASS: mobile account deletion checks passed");
} finally {
  if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
}
