/**
 * Validated navigation runner for tapped push notifications (Phase 4, mobile).
 *
 * Reuses the same `extractPushNavPlan` -> `resolveNotificationTarget` plan and
 * backend ownership fetches (`fetchOwnerLead`, `fetchOwnerVisit`, `fetchOwnerListing`)
 * used by NotificationScreen, so push taps never invent routes or bypass
 * Buyer/Owner/Dealer mode isolation or ownership validation.
 */
import { extractPushNavPlan } from "./pushCore.js";

export async function navigateFromPushData(
  data,
  currentAudience,
  {
    navigate,
    alert,
    fetchOwnerLead,
    fetchOwnerVisit,
    fetchOwnerListing,
    focusAt = Date.now(),
  } = {}
) {
  if (typeof navigate !== "function") return { action: "none" };
  const plan = extractPushNavPlan(data, currentAudience, focusAt);

  if (plan.action === "wrongMode") {
    if (typeof alert === "function") {
      alert("Open in " + plan.mode + " mode", `Switch to ${plan.mode} mode to open this notification.`);
    }
    navigate("Notifications");
    return plan;
  }

  if (plan.action === "navigate") {
    navigate(plan.route, plan.params);
    return plan;
  }

  if (plan.action === "ownerLead") {
    try {
      const lead = await fetchOwnerLead(plan.id);
      if (!lead || Number(lead.id) !== plan.id) {
        throw Object.assign(new Error("missing"), { kind: "missing" });
      }
      navigate("OwnerLeadDetail", { lead });
      return plan;
    } catch (e) {
      if (typeof alert === "function") {
        if (e && (e.kind === "missing" || e.kind === "denied")) {
          alert("Enquiry unavailable", "This enquiry is no longer available.");
        } else {
          alert("Couldn't open enquiry", "Please check your connection and try again.");
        }
      }
      return { action: "error", kind: (e && e.kind) || "error" };
    }
  }

  if (plan.action === "ownerVisit") {
    try {
      const visit = await fetchOwnerVisit(plan.id);
      if (!visit || Number(visit.id) !== plan.id) {
        throw Object.assign(new Error("missing"), { kind: "missing" });
      }
      navigate("OwnerVisits", { visitId: plan.id });
      return plan;
    } catch (e) {
      if (typeof alert === "function") {
        if (e && (e.kind === "missing" || e.kind === "denied")) {
          alert("Visit unavailable", "This visit is no longer available.");
        } else {
          alert("Couldn't open visit", "Please check your connection and try again.");
        }
      }
      return { action: "error", kind: (e && e.kind) || "error" };
    }
  }

  if (plan.action === "ownerListing") {
    try {
      await fetchOwnerListing(plan.id);
      navigate(plan.navigator, { screen: "Properties", params: { initialTab: plan.initialTab } });
      return plan;
    } catch (e) {
      if (typeof alert === "function") {
        if (e && (e.kind === "missing" || e.kind === "denied")) {
          alert("Listing unavailable", "This listing is no longer available.");
        } else {
          alert("Couldn't open listing", "Please check your connection and try again.");
        }
      }
      return { action: "error", kind: (e && e.kind) || "error" };
    }
  }

  if (plan.action === "inbox") {
    navigate("Notifications");
    return plan;
  }

  return { action: "none" };
}
