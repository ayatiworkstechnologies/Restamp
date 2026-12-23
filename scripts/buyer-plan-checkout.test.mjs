import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// 1. Buyer plans screen uses Owner confirmation screen (NO Razorpay/payment gateway) and shows upgrade prompt
const buyerPlansScreenSrc = fs.readFileSync(
  path.join(root, "src/features/buyer/screens/BuyerPlansScreen.js"),
  "utf8"
);
assert.ok(
  buyerPlansScreenSrc.includes('rootNav.navigate("OwnerPlanConfirm"') ||
    buyerPlansScreenSrc.includes('navigation.navigate("OwnerPlanConfirm"'),
  "BuyerPlansScreen must navigate to OwnerPlanConfirm"
);
assert.ok(!buyerPlansScreenSrc.includes("openRazorpayCheckout"), "BuyerPlansScreen must not call Razorpay");
assert.ok(!buyerPlansScreenSrc.includes("createBuyerPlanCheckout"), "BuyerPlansScreen must not create Razorpay orders");
assert.ok(
  buyerPlansScreenSrc.includes("You have used all your contact credits. Upgrade your Buyer plan to unlock more property owner contact numbers.")
);

// 2. buyerPlans.js refreshes contact credits; activatePlan is permanently disabled (CCAvenue-only)
const buyerPlansApiSrc = fs.readFileSync(path.join(root, "src/shared/api/buyerPlans.js"), "utf8");
assert.ok(buyerPlansApiSrc.includes("fetchContactCredits"));
const subscriptionsApiSrc = fs.readFileSync(path.join(root, "src/shared/api/subscriptions.js"), "utf8");
assert.ok(
  subscriptionsApiSrc.includes("Payment bypass has been permanently removed. Pay via CCAvenue checkout."),
  "activatePlan must reject bypass/simulated activation"
);

// 3. Confirm Plan launches CCAvenue Checkout directly (no intermediate Payment Method screen)
const confirmSrc = fs.readFileSync(
  path.join(root, "src/features/owner/screens/OwnerPlanConfirmScreen.js"),
  "utf8"
);
assert.ok(confirmSrc.includes('plan?.kind === "buyer"') || confirmSrc.includes('plan.kind === "buyer"'));
assert.ok(confirmSrc.includes("Credits Received"));
assert.ok(confirmSrc.includes("ownerPurchaseBlocked"));
assert.ok(confirmSrc.includes("canPurchaseOwnerPlan"));
assert.ok(confirmSrc.includes("ownerPurchaseBlocked"));
assert.ok(confirmSrc.includes('"Posting Credits Remaining"'));
assert.ok(confirmSrc.includes('"Activate Free Plan"'));
assert.ok(confirmSrc.includes('"Proceed to Payment"'));
assert.ok(confirmSrc.includes('"Skip for Now"'));
assert.ok(confirmSrc.includes("onPrimary={handleProceedToPayment}"));
assert.ok(confirmSrc.includes("createCCAvenueCheckout("));
assert.ok(confirmSrc.includes('navigation.navigate("CCAvenueCheckout"'));
assert.ok(!confirmSrc.includes('navigation.navigate("OwnerPayment"'));
assert.ok(confirmSrc.includes("idempotencyKeyRef"));
assert.ok(!fs.existsSync(path.join(root, "src/features/owner/screens/OwnerPaymentScreen.js")));

const resultSrc = fs.readFileSync(
  path.join(root, "src/features/owner/screens/CCAvenueResultScreen.js"),
  "utf8"
);
assert.ok(resultSrc.includes("fetchCCAvenuePaymentStatus"));
assert.ok(resultSrc.includes("classifyCCAvenueStatus"));
assert.ok(resultSrc.includes('statusInfo.phase === "success"'));
assert.ok(resultSrc.includes('statusInfo.phase === "failed"'));
assert.ok(resultSrc.includes("refreshBuyerPurchaseState"));

const successSrc = fs.readFileSync(
  path.join(root, "src/features/owner/screens/OwnerPaymentSuccessScreen.js"),
  "utf8"
);
assert.ok(successSrc.includes('kind === "buyer"'));
assert.ok(successSrc.includes("Credits Granted"));
assert.ok(successSrc.includes("Total Available"));
assert.ok(!successSrc.includes("Razorpay payment confirmed for Buyer"));

// 4. Owner plan cards preserve normal Choose Plan button and show Active Plan popup when blocked
const menuSrc = fs.readFileSync(
  path.join(root, "src/features/buyer/screens/MenuScreen.js"),
  "utf8"
);
assert.ok(menuSrc.includes("canPurchaseOwnerPlan"));
assert.ok(menuSrc.includes("remainingOwnerCredits"));
assert.ok(!menuSrc.includes("Credits Remaining"), "MenuScreen must not replace Choose Plan with Credits Remaining");
assert.ok(!menuSrc.includes("disabled={ownerBlocked}"), "MenuScreen must keep Choose Plan buttons enabled");
assert.ok(menuSrc.includes('title="Active Plan"'));
assert.ok(menuSrc.includes('confirmText="Got it"'));
assert.ok(menuSrc.includes("formatActiveOwnerPlanMessage"));

const confirmModalSrc = fs.readFileSync(
  path.join(root, "src/features/owner/components/ConfirmationModal.js"),
  "utf8"
);
assert.ok(confirmModalSrc.includes("Boolean(cancelText)"), "ConfirmationModal must support single-button mode");

const ownerPlansApiSrc = fs.readFileSync(path.join(root, "src/shared/api/ownerPlans.js"), "utf8");
assert.ok(ownerPlansApiSrc.includes("You already have an active Owner plan with"));
assert.ok(ownerPlansApiSrc.includes("You can choose another plan once your current posting allowance is exhausted."));

const ownerProfileSrc = fs.readFileSync(
  path.join(root, "src/features/owner/screens/OwnerProfileScreen.js"),
  "utf8"
);
assert.ok(ownerProfileSrc.includes("canPurchaseOwnerPlan"));
assert.ok(ownerProfileSrc.includes('title="Active Plan"'));

assert.ok(confirmSrc.includes('title="Active Plan"'));
assert.ok(confirmSrc.includes('confirmText="Got it"'));
assert.ok(confirmSrc.includes("formatActiveOwnerPlanMessage"));

const ownerCtxSrc = fs.readFileSync(
  path.join(root, "src/features/owner/context/OwnerContext.js"),
  "utf8"
);
assert.ok(ownerCtxSrc.includes("canPurchaseOwnerPlan"));
assert.ok(ownerCtxSrc.includes("remainingOwnerCredits"));

// 5. Buyer Profile & ViewNumberButton show live credits and exhausted upgrade prompt
const profileSrc = fs.readFileSync(
  path.join(root, "src/features/buyer/screens/ProfileScreen.js"),
  "utf8"
);
assert.ok(profileSrc.includes("fetchContactCredits()"));
assert.ok(profileSrc.includes("free_unlocks_remaining"));
assert.ok(profileSrc.includes("credit_balance"));
assert.ok(profileSrc.includes("purchased_credits_total"));

const viewBtnSrc = fs.readFileSync(
  path.join(root, "src/features/buyer/components/ViewNumberButton.js"),
  "utf8"
);
assert.ok(viewBtnSrc.includes("You have used all your contact credits"));
assert.ok(viewBtnSrc.includes("Upgrade Buyer Plan"));

console.log("buyer-plan-checkout.test.mjs: all assertions passed");
