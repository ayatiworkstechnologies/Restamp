// Regression tests for unified Edit Profile behavior across Buyer, Owner, and Dealer.
// Run with: node scripts/edit-profile-roles.test.mjs  (plain Node, no deps)
import { stageApiClient } from "./lib/stageRoleDeps.mjs";
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const src = (rel) => readFileSync(join(SRC, rel), "utf8");

const tmp = mkdtempSync(join(tmpdir(), "edit-profile-roles-test-"));
const put = (name, text) => writeFileSync(join(tmp, name), text);

stageApiClient(tmp);
copyFileSync(join(SRC, "features/owner/utils/ownerProfile.js"), join(tmp, "ownerProfile.js"));
copyFileSync(join(SRC, "features/auth/authPersistenceCore.js"), join(tmp, "authPersistenceCore.js"));
put(
  "profileEdit.js",
  src("shared/utils/profileEdit.js").replace(
    /from "\.\.\/\.\.\/features\/owner\/utils\/ownerProfile\.js"/g,
    'from "./ownerProfile.js"'
  )
);
put(
  "authApi.js",
  src("features/auth/api/auth.js").replace(/from "\.\.\/\.\.\/\.\.\/shared\/api\/client\.js"/g, 'from "./client.js"')
);

const imp = (f) => import(pathToFileURL(join(tmp, f)).href);
const client = await imp("client.js");
const authApi = await imp("authApi.js");
const profileEdit = await imp("profileEdit.js");
const persistCore = await imp("authPersistenceCore.js");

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
// 1. Validation, placeholders & honest error formatting
// ---------------------------------------------------------------------------
check(
  "V1 empty / whitespace / over-long drafts are rejected without saving",
  !(await profileEdit.submitProfileNameEdit({ draft: "", saveProfileName: async () => {} })).ok &&
    !(await profileEdit.submitProfileNameEdit({ draft: "   \t  ", saveProfileName: async () => {} })).ok &&
    !(
      await profileEdit.submitProfileNameEdit({
        draft: "a".repeat(profileEdit.PROFILE_NAME_MAX_LENGTH + 1),
        saveProfileName: async () => {},
      })
    ).ok
);

check(
  "V2 placeholders across all roles and phone defaults start blank",
  profileEdit.initialProfileNameDraft("User", "+919876543210") === "" &&
    profileEdit.initialProfileNameDraft("Buyer", "") === "" &&
    profileEdit.initialProfileNameDraft("Owner", "") === "" &&
    profileEdit.initialProfileNameDraft("Dealer", "") === "" &&
    profileEdit.initialProfileNameDraft("+919876543210", "+919876543210") === "" &&
    profileEdit.initialProfileNameDraft("  Ananya Rao ", "+919876543210") === "Ananya Rao"
);

check(
  "V3 error formatting reports session expiry, connectivity, and server validation honestly",
  /expired/i.test(profileEdit.formatProfileSaveError({ status: 401, kind: "login" })) &&
    /connection/i.test(profileEdit.formatProfileSaveError({ status: 0, kind: "offline" })) &&
    /connection/i.test(profileEdit.formatProfileSaveError({ status: 0, kind: "timeout" })) &&
    profileEdit.formatProfileSaveError({ status: 422, kind: "validation", detail: "Name is invalid" }) ===
      "Name is invalid"
);

// ---------------------------------------------------------------------------
// 2. Email verification status preservation (never falsely verified)
// ---------------------------------------------------------------------------
{
  const emptySummary = profileEdit.formatProfileEmailSummary(null, { email: null, email_verified: false });
  const unverifiedServer = profileEdit.formatProfileEmailSummary(
    { email: "buyer@restamp.in", verified: false },
    { email: "buyer@restamp.in", email_verified: false }
  );
  const verifiedServer = profileEdit.formatProfileEmailSummary(
    { email: "dealer@restamp.in", verified: true },
    { email: "dealer@restamp.in", email_verified: false }
  );
  const fallbackUnverified = profileEdit.formatProfileEmailSummary(null, {
    email: "owner@restamp.in",
    email_verified: false,
  });

  check(
    "E1 email summary preserves real verification status across unverified, verified, and fallback states",
    emptySummary.statusLabel === "Not added" &&
      !emptySummary.verified &&
      unverifiedServer.statusLabel === "Not verified" &&
      !unverifiedServer.verified &&
      verifiedServer.statusLabel === "Verified" &&
      verifiedServer.verified &&
      fallbackUnverified.statusLabel === "Not verified" &&
      !fallbackUnverified.verified
  );
}

// ---------------------------------------------------------------------------
// 3. Network failure honesty + real PATCH /users/me + persisted session survival
// ---------------------------------------------------------------------------
{
  const realFetch = globalThis.fetch;
  const requests = [];
  client.setAuthToken("jwt-profile-test");

  // Network failure must reject cleanly (never swallow or resolve success).
  globalThis.fetch = async () => {
    throw new TypeError("Network down");
  };
  let rejectedErr = null;
  try {
    await profileEdit.submitProfileNameEdit({
      draft: "Karthik Menon",
      saveProfileName: async (first, last) =>
        authApi.updateProfileName(`${first} ${last}`.trim()),
    });
  } catch (e) {
    rejectedErr = e;
  }
  check(
    "N1 network failure rejects back to the modal instead of closing/corrupting state",
    Boolean(rejectedErr && rejectedErr.kind === "offline")
  );

  // Successful save hits PATCH /users/me with { display_name } and persists into session meta.
  globalThis.fetch = async (url, opts = {}) => {
    requests.push({ url: String(url), method: opts.method, body: opts.body });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        id: 501,
        display_name: JSON.parse(opts.body).display_name,
        phone: "+919800001234",
        email: "karthik@restamp.in",
        email_verified: true,
        role: "BROKER",
        providers: ["phone"],
        is_admin: false,
        profile_completed: true,
        available_roles: ["BUYER", "OWNER", "BROKER"],
      }),
    };
  };

  const store = new Map();
  const persistence = persistCore.createAuthPersistence(async () => ({
    async getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    async setItem(k, v) {
      store.set(k, String(v));
    },
    async removeItem(k) {
      store.delete(k);
    },
  }));

  await persistence.saveSession({
    accessToken: "jwt-profile-test",
    refreshToken: "rt-profile-test",
    expiresIn: 1800,
    user: {
      id: 501,
      display_name: "+919800001234",
      phone: "+919800001234",
      name: "+919800001234",
      role: "BUYER",
      email_verified: false,
    },
  });

  const saveOutcome = await profileEdit.submitProfileNameEdit({
    draft: "  Karthik   Menon ",
    saveProfileName: async (first, last) => {
      const me = await authApi.updateProfileName(`${first} ${last}`.trim());
      await persistence.updateSessionMeta({
        user: {
          ...me,
          firstName: first,
          lastName: last,
          name: me.display_name,
          isProfileComplete: me.profile_completed,
        },
        role: me.role,
      });
      return me;
    },
  });

  await persistence.updateSessionMeta({ role: "OWNER" });
  const reloadedSession = await persistence.loadSession();

  globalThis.fetch = realFetch;
  client.setAuthToken(null);

  check(
    "N2 PATCH /users/me persists cleaned display_name across session save and role switches",
    saveOutcome.ok === true &&
      requests.length === 1 &&
      requests[0].method === "PATCH" &&
      requests[0].url.endsWith("/users/me") &&
      JSON.parse(requests[0].body).display_name === "Karthik Menon" &&
      !("phone" in JSON.parse(requests[0].body)) &&
      reloadedSession.meta.user.display_name === "Karthik Menon" &&
      reloadedSession.meta.user.phone === "+919800001234" &&
      reloadedSession.meta.user.email_verified === true &&
      reloadedSession.meta.role === "OWNER"
  );
}

// ---------------------------------------------------------------------------
// 4. Wiring checks across Buyer, Owner, Dealer, Shared Modal, and AuthContext
// ---------------------------------------------------------------------------
{
  const buyerProfile = src("features/buyer/screens/ProfileScreen.js");
  const ownerProfile = src("features/owner/screens/OwnerProfileScreen.js");
  const dealerProfile = src("features/dealer/screens/DealerProfileScreen.js");
  const modalSrc = src("shared/components/EditProfileModal.js");
  const authCtx = src("features/auth/context/AuthContext.js");

  check(
    "W1 Buyer Profile uses shared EditProfileModal, removes fake phone edits, and never swallows errors",
    buyerProfile.includes("<EditProfileModal") &&
      !/setEditPhone|editPhone/.test(buyerProfile) &&
      !/\.catch\(\(\)\s*=>\s*\{\}\);\s*\n\s*setIsEditing\(false\)/.test(buyerProfile) &&
      buyerProfile.includes('navigation.navigate("EmailSettings")')
  );

  check(
    "W2 Owner and Dealer Profiles share EditProfileModal and link email edits to verified EmailSettings",
    ownerProfile.includes("<EditProfileModal") &&
      !/saveProfileEmail|setEmailDraft|emailDraft/.test(ownerProfile) &&
      ownerProfile.includes('navigation.navigate("EmailSettings")') &&
      dealerProfile.includes("OwnerProfileScreen") &&
      dealerProfile.includes('mode: "dealer"')
  );

  check(
    "W3 Shared EditProfileModal enforces read-only OTP-locked phone and awaits server save before closing",
    modalSrc.includes("Lock") &&
      modalSrc.includes("OTP verification") &&
      modalSrc.includes("submitProfileNameEdit") &&
      modalSrc.includes("formatProfileSaveError") &&
      modalSrc.indexOf("submitProfileNameEdit") < modalSrc.indexOf("onClose?.();")
  );

  check(
    "W4 AuthContext hydrates phone and email_verified from /auth/me and refreshes updated display_name cleanly",
    authCtx.includes("me && me.phone") &&
      authCtx.includes("email_verified: Boolean(me.email_verified)") &&
      authCtx.includes("keepSplitParts")
  );
}

if (failures > 0) {
  console.log(`\n${failures} edit-profile-roles check(s) FAILED`);
  process.exit(1);
}
console.log("\nall edit-profile-roles checks passed");
