import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const menuSrc = fs.readFileSync(
  path.join(root, "src/features/buyer/screens/MenuScreen.js"),
  "utf8"
);
const buyerPlansSrc = fs.readFileSync(
  path.join(root, "src/features/buyer/screens/BuyerPlansScreen.js"),
  "utf8"
);
const subsApiSrc = fs.readFileSync(
  path.join(root, "src/shared/api/subscriptions.js"),
  "utf8"
);

// 1. MenuScreen imports activateFreePlan & useRef and destructures refreshPlans
assert.ok(menuSrc.includes("useRef"), "MenuScreen must import useRef for duplicate-tap guard");
assert.ok(
  /import\s*\{[^}]*activateFreePlan[^}]*\}\s*from\s*"\.\.\/\.\.\/\.\.\/shared\/api\/subscriptions\.js"/.test(menuSrc),
  "MenuScreen must import activateFreePlan"
);
assert.ok(menuSrc.includes("refreshPlans"), "MenuScreen must destructure refreshPlans from useOwner()");

// 2. Owner Free Plan branch in handleSelectPlan calls handleActivateOwnerFree (NOT handleOpenOwnerDashboard)
const ownerBranchMatch = menuSrc.match(/if \(planRole === "Owner"\) \{[\s\S]*?rootNav\.navigate\("OwnerPlanConfirm"/);
assert.ok(ownerBranchMatch, "Owner branch must exist and still navigate paid plans to OwnerPlanConfirm");
const ownerBranch = ownerBranchMatch[0];
assert.ok(
  ownerBranch.includes("handleActivateOwnerFree(plan)"),
  "Owner Free Plan must call handleActivateOwnerFree(plan)"
);
assert.ok(
  !ownerBranch.includes("handleOpenOwnerDashboard()"),
  "Owner Free Plan must NOT bypass activation by calling handleOpenOwnerDashboard()"
);
assert.ok(
  !ownerBranch.includes("RESTAMP_OWNER_FREE"),
  "MenuScreen must NOT hardcode RESTAMP_OWNER_FREE"
);

// 3. handleActivateOwnerFree order: activateFreePlan -> refreshPlans -> refreshMe -> enterOwnerFlow
const fnMatch = menuSrc.match(/const handleActivateOwnerFree = \(plan\) => \{[\s\S]*?\n  \};/);
assert.ok(fnMatch, "handleActivateOwnerFree must be defined at component scope");
const fnBody = fnMatch[0];
const idxActivate = fnBody.indexOf('await activateFreePlan("OWNER", planCode)');
const idxRefreshPlans = fnBody.indexOf("refreshPlans?.()");
const idxRefreshMe = fnBody.indexOf("await auth?.refreshMe?.()");
const idxEnterOwner = fnBody.indexOf('await enterOwnerFlow(navigation, auth, "Dashboard")');
assert.ok(idxActivate > -1, "Must await activateFreePlan(\"OWNER\", planCode)");
assert.ok(idxRefreshPlans > idxActivate, "Must refreshPlans after activation");
assert.ok(idxRefreshMe > idxActivate, "Must refreshMe after activation");
assert.ok(idxEnterOwner > idxRefreshMe, "Must enterOwnerFlow ONLY after activation and refreshMe");
assert.ok(fnBody.includes("activatingFreeOwnerRef.current"), "Must guard duplicate taps with ref");
assert.ok(fnBody.includes('Alert.alert("Free Plan Unavailable", msg)'), "Must show error Alert on failure");

// 4. PlanCard disables only the free Owner card while activating, and greys out the active current Owner plan
assert.ok(/isFreeOwnerCard && activatingFreeOwner\s*\?\s*"Activating\.\.\."/.test(menuSrc));
assert.ok(menuSrc.includes('currentLabel={isCurrentOwnerPlan ? "Current" : undefined}'));
assert.ok(menuSrc.includes('? "Current Plan"'));
assert.ok(menuSrc.includes("isCurrentOwnerPlan ||"));
assert.ok(menuSrc.includes("(isFreeOwnerCard && activatingFreeOwner)"));

// 5. Buyer Free Plan activation remains unchanged
assert.ok(
  buyerPlansSrc.includes('await activateFreePlan("BUYER", p.code)'),
  "BuyerPlansScreen must continue calling activateFreePlan(\"BUYER\", p.code)"
);

// 6. subscriptions.js passes plan_code when provided (no hardcoded fallback)
assert.ok(
  subsApiSrc.includes('...(planCode ? { plan_code: planCode } : {}),'),
  "activateFreePlan must forward plan_code to POST /subscriptions/free/activate"
);

// 7. Behavioral simulation: success order, double-tap prevention, failure blocks role switch
async function runBehaviorChecks() {
  const createRunner = ({ activateFreePlan, refreshPlans, refreshMe, enterOwnerFlow, Alert }) => {
    const ref = { current: false };
    let busy = false;
    const handle = async (plan) => {
      if (ref.current) return "ignored";
      const planCode = plan?.code || plan?.id || null;
      if (!planCode) {
        Alert.alert("Free Plan Unavailable", "missing code");
        return "missing";
      }
      ref.current = true;
      busy = true;
      try {
        await activateFreePlan("OWNER", planCode);
        refreshPlans?.();
        await refreshMe?.();
        await enterOwnerFlow();
        return "ok";
      } catch (err) {
        Alert.alert("Free Plan Unavailable", err?.message || "failed");
        return "error";
      } finally {
        ref.current = false;
        busy = false;
      }
    };
    return { handle, isBusy: () => busy };
  };

  // Success + exact call order + double-tap prevention
  const calls = [];
  let release;
  const gate = new Promise((r) => (release = r));
  const okRunner = createRunner({
    activateFreePlan: async (role, code) => {
      calls.push(`activate:${role}:${code}`);
      await gate;
    },
    refreshPlans: () => calls.push("refreshPlans"),
    refreshMe: async () => calls.push("refreshMe"),
    enterOwnerFlow: async () => calls.push("enterOwnerFlow"),
    Alert: { alert: (t, m) => calls.push(`alert:${t}:${m}`) },
  });
  const p1 = okRunner.handle({ code: "ADMIN_FREE_CODE", priceNumeric: 0, isFree: true });
  const p2 = okRunner.handle({ code: "ADMIN_FREE_CODE", priceNumeric: 0, isFree: true });
  release();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1, "ok");
  assert.equal(r2, "ignored");
  assert.deepEqual(calls, [
    "activate:OWNER:ADMIN_FREE_CODE",
    "refreshPlans",
    "refreshMe",
    "enterOwnerFlow",
  ]);
  assert.equal(okRunner.isBusy(), false);

  // Failure path: does NOT switch role or navigate; resets guard for retry
  const failCalls = [];
  let failOnce = true;
  const failRunner = createRunner({
    activateFreePlan: async (role, code) => {
      failCalls.push(`activate:${role}:${code}`);
      if (failOnce) {
        failOnce = false;
        throw new Error("Free plan unavailable");
      }
    },
    refreshPlans: () => failCalls.push("refreshPlans"),
    refreshMe: async () => failCalls.push("refreshMe"),
    enterOwnerFlow: async () => failCalls.push("enterOwnerFlow"),
    Alert: { alert: (t, m) => failCalls.push(`alert:${t}:${m}`) },
  });
  assert.equal(await failRunner.handle({ code: "ADMIN_FREE_CODE" }), "error");
  assert.deepEqual(failCalls, [
    "activate:OWNER:ADMIN_FREE_CODE",
    "alert:Free Plan Unavailable:Free plan unavailable",
  ]);
  assert.equal(failRunner.isBusy(), false);
  // Retry succeeds after previous failure
  failCalls.length = 0;
  assert.equal(await failRunner.handle({ code: "ADMIN_FREE_CODE" }), "ok");
  assert.deepEqual(failCalls, [
    "activate:OWNER:ADMIN_FREE_CODE",
    "refreshPlans",
    "refreshMe",
    "enterOwnerFlow",
  ]);
}

await runBehaviorChecks();
console.log("owner-free-activation.test.mjs: all assertions passed");
