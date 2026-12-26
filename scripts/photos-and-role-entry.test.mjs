// Regression tests for:
// 1. Property photo counts (Buyer & Dealer, no hardcoded 10 fallback)
// 2. Add Property photo review & upload normalization
// 3. All 6 role-switching transitions
// 4. All 13 first-time vs returning role-entry routing scenarios
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { toUiProperty } from "../src/shared/api/mappers.js";
import {
  buildRoleResetState,
  planRoleSwitchExecution,
  resolveRoleEntryDestination,
} from "../src/features/auth/loginRouting.js";
import {
  createAuthPersistence,
} from "../src/features/auth/authPersistenceCore.js";
import { resolveRestoredHomePlan } from "../src/features/auth/session.js";

const ROOT = dirname(fileURLToPath(import.meta.url));
const src = (rel) => readFileSync(join(ROOT, "..", "src", rel), "utf8");

import { DEALER_ENABLED } from "../src/shared/constants/features.js";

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
// 1. Photo count mapping & PropertySearchCard badge (no hardcoded "10 photos")
// ---------------------------------------------------------------------------
{
  const cardSrc = src("features/buyer/components/PropertySearchCard.js");
  check("1a. PropertySearchCard has no hardcoded '10 photos' fallback", !cardSrc.includes('"10 photos"'));
  check("1b. PropertySearchCard uses formatPhotoCountLabel", cardSrc.includes("formatPhotoCountLabel(property)"));

  const baseCard = {
    listing_id: 101,
    title: "Test Flat",
    price_paise: 2500000,
    price_period: "MONTHLY",
    price_display: "₹25,000",
    transaction_type: "RENT",
    property_type: "APARTMENT",
    locality: "Adyar",
    city: "Chennai",
    pincode: "600020",
    location_label: "Adyar, Chennai 600020",
    cover_image_url: "https://example.invalid/1.jpg",
  };
  for (const [cnt, label] of [
    [2, "2 photos"],
    [5, "5 photos"],
    [0, "No photos"],
    [10, "10 photos"],
    [1, "1 photo"],
  ]) {
    const ui = toUiProperty({ ...baseCard, photo_count: cnt });
    const formatted = ui.photoCount === 0 ? "No photos" : ui.photoCount === 1 ? "1 photo" : `${ui.photoCount} photos`;
    check(`1c. toUiProperty maps photo_count=${cnt} -> "${label}"`, ui.photoCount === cnt && formatted === label);
  }
}

// ---------------------------------------------------------------------------
// 2. Add Property Review clamping, empty state & upload URL sync
// ---------------------------------------------------------------------------
{
  const addSrc = src("features/owner/screens/OwnerAddPropertyScreen.js");
  const ownerApiSrc = src("features/owner/api/owner.js");
  check(
    "2a. Review clamps activePreviewIndex and handles 0 photos without '1 of 0'",
    addSrc.includes("Math.min(activePreviewIndex, photosList.length - 1)") &&
      addSrc.includes("No photos added yet")
  );
  check(
    "2b. uploadPickedPhotos updates local URIs with server URLs",
    addSrc.includes("uploadedById[photo.id] = saved") &&
      addSrc.includes("url: uploadedById[p.id].url")
  );
  check(
    "2c. normalizeUploadFile supports null fileName with file:// URI extension",
    ownerApiSrc.includes("inferExtFromUri(uri)")
  );
}

// ---------------------------------------------------------------------------
// 3. All 6 directed role-switching transitions (clean root stack reset)
// ---------------------------------------------------------------------------
{
  const allRoles = ["BUYER", "OWNER", "BROKER"];
  const visitedAll = { BUYER: true, OWNER: true, BROKER: true };
  const transitions = [
    ["BUYER", "OWNER", "OwnerNavigator"],
    ["BUYER", "BROKER", "DealerNavigator"],
    ["OWNER", "BUYER", "MainTabs"],
    ["OWNER", "BROKER", "DealerNavigator"],
    ["BROKER", "BUYER", "MainTabs"],
    ["BROKER", "OWNER", "OwnerNavigator"],
  ];
  for (const [from, to, expectedRoute] of transitions) {
    const plan = planRoleSwitchExecution({
      selectedRole: to,
      currentRole: from,
      availableRoles: allRoles,
      visitedRoles: visitedAll,
    });
    check(
      `3. Switch ${from} -> ${to} resets cleanly to [${expectedRoute}] (no previous stack)`,
      plan.action === "switch" &&
        plan.resetState.index === 0 &&
        plan.resetState.routes.length === 1 &&
        plan.resetState.routes[0].name === expectedRoute,
      plan
    );
  }
}

// ---------------------------------------------------------------------------
// 4. First-time vs returning role-entry routing (all 13 scenarios)
// ---------------------------------------------------------------------------
{
  // Scenarios 1-6
  const s1 = resolveRoleEntryDestination("BUYER", {});
  check("4.1 First-time Buyer -> Buyer Home", s1.routeName === "MainTabs" && !s1.isFirstEntry);

  const s2 = resolveRoleEntryDestination("BUYER", { BUYER: true });
  check("4.2 Returning Buyer -> Buyer Home", s2.routeName === "MainTabs" && !s2.isFirstEntry);

  const s3 = resolveRoleEntryDestination("OWNER", {});
  check(
    "4.3 First-time Owner -> Owner Plans",
    s3.routeName === "RolePlans" && s3.params?.lockedTab === "owner" && s3.isFirstEntry
  );

  const s4 = resolveRoleEntryDestination("OWNER", { OWNER: true });
  check(
    "4.4 Returning Owner -> Owner Dashboard",
    s4.routeName === "OwnerNavigator" && s4.params?.screen === "Dashboard" && !s4.isFirstEntry
  );

  const s5 = resolveRoleEntryDestination("BROKER", {});
  check(
    "4.5 First-time Dealer -> Dealer Plans (or DealerUnavailable when DEALER_ENABLED=false)",
    DEALER_ENABLED
      ? s5.routeName === "RolePlans" && s5.params?.lockedTab === "dealer" && s5.isFirstEntry
      : s5.routeName === "DealerNavigator" && s5.destination === "dealer_unavailable" && !s5.isFirstEntry
  );

  const s6 = resolveRoleEntryDestination("BROKER", { BROKER: true });
  check(
    "4.6 Returning Dealer -> Dealer Dashboard (or DealerUnavailable when DEALER_ENABLED=false)",
    DEALER_ENABLED
      ? s6.routeName === "DealerNavigator" && s6.params?.screen === "Dashboard" && !s6.isFirstEntry
      : s6.routeName === "DealerNavigator" && s6.destination === "dealer_unavailable" && !s6.isFirstEntry
  );

  // Scenarios 7-10: switching into a role for the first time
  const s7 = planRoleSwitchExecution({
    selectedRole: "OWNER",
    currentRole: "BUYER",
    availableRoles: ["BUYER", "OWNER", "BROKER"],
    visitedRoles: { BUYER: true },
  });
  check(
    "4.7 Buyer -> first-time Owner -> Owner Plans",
    s7.resetState.routes[0].name === "RolePlans" && s7.resetState.routes[0].params.lockedTab === "owner"
  );

  const s8 = planRoleSwitchExecution({
    selectedRole: "BROKER",
    currentRole: "BUYER",
    availableRoles: ["BUYER", "OWNER", "BROKER"],
    visitedRoles: { BUYER: true },
  });
  const d8 = resolveRoleEntryDestination("BROKER", { BUYER: true });
  check(
    "4.8 Buyer -> first-time Dealer -> Dealer Plans (or DealerUnavailable when DEALER_ENABLED=false)",
    DEALER_ENABLED
      ? s8.resetState.routes[0].name === "RolePlans" && s8.resetState.routes[0].params.lockedTab === "dealer"
      : s8.action === "switch" &&
          s8.resetState.routes[0].name === "DealerNavigator" &&
          s8.resetState.routes[0].params === undefined &&
          d8.destination === "dealer_unavailable"
  );

  const s9 = planRoleSwitchExecution({
    selectedRole: "BROKER",
    currentRole: "OWNER",
    availableRoles: ["BUYER", "OWNER", "BROKER"],
    visitedRoles: { OWNER: true },
  });
  const d9 = resolveRoleEntryDestination("BROKER", { OWNER: true });
  check(
    "4.9 Owner -> first-time Dealer -> Dealer Plans (or DealerUnavailable when DEALER_ENABLED=false)",
    DEALER_ENABLED
      ? s9.resetState.routes[0].name === "RolePlans" && s9.resetState.routes[0].params.lockedTab === "dealer"
      : s9.action === "switch" &&
          s9.resetState.routes[0].name === "DealerNavigator" &&
          s9.resetState.routes[0].params === undefined &&
          d9.destination === "dealer_unavailable"
  );

  const s10 = planRoleSwitchExecution({
    selectedRole: "OWNER",
    currentRole: "BROKER",
    availableRoles: ["BUYER", "OWNER", "BROKER"],
    visitedRoles: { BROKER: true },
  });
  check(
    "4.10 Dealer -> first-time Owner -> Owner Plans",
    s10.resetState.routes[0].name === "RolePlans" && s10.resetState.routes[0].params.lockedTab === "owner"
  );

  // Scenarios 11-13: persistent per-user, per-role tracking across restart & logout/login
  const store = new Map();
  const adapter = {
    async getItem(k) { return store.has(k) ? store.get(k) : null; },
    async setItem(k, v) { store.set(k, String(v)); },
    async removeItem(k) { store.delete(k); },
  };
  const persistence = createAuthPersistence(async () => adapter);
  await persistence.saveSession({
    accessToken: "tok-1",
    refreshToken: "ref-1",
    user: { id: 42, role: "OWNER" },
  });
  await persistence.markRoleVisited(42, "OWNER");
  // Logout clears session tokens, MUST preserve per-user role visits
  await persistence.clearSession();
  const visitsAfterLogout = await persistence.loadRoleVisits(42);
  const user2Visits = await persistence.loadRoleVisits(99);
  const restoredOwner = resolveRestoredHomePlan({ role: "OWNER" }, visitsAfterLogout);
  const restoredUser2Owner = resolveRestoredHomePlan({ role: "OWNER" }, user2Visits);

  check(
    "4.11-4.13 Persistent per-user per-role tracking survives logout/restart and isolates users",
    visitsAfterLogout.OWNER === true &&
      visitsAfterLogout.BROKER !== true &&
      user2Visits.OWNER !== true &&
      restoredOwner.route === "OwnerNavigator" &&
      restoredUser2Owner.route === "RolePlans"
  );

  // Also verify buildRoleResetState respects visitedRoles
  const resetFirstOwner = buildRoleResetState("OWNER", { visitedRoles: {} });
  const resetReturnOwner = buildRoleResetState("OWNER", { visitedRoles: { OWNER: true } });
  check(
    "4.13b buildRoleResetState routes first vs returning Owner accurately",
    resetFirstOwner.routes[0].name === "RolePlans" &&
      resetReturnOwner.routes[0].name === "OwnerNavigator"
  );
}

console.log(failures ? `\n${failures} failure(s)` : "\nall photos-and-role-entry checks passed");
process.exit(failures ? 1 : 0);
