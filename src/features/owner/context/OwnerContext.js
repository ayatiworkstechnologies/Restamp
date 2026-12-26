import React, { createContext, useCallback, useContext, useEffect, useState, useMemo, useRef } from "react";
import { DEALER_ENABLED } from "../../../shared/constants/features.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import { shouldResetAccountScope, selectOwnerScopedProperties } from "../../auth/session.js";
import {
  fetchOwnerPlanStrict,
  fetchBrokerPlanStrict,
  fetchDealerPurchasedLocations,
  fetchCapabilities,
  parseBuyerPlanFromSubscriptions,
  parseOwnerUsageFromSubscriptions,
} from "../../../shared/api/ownerPlans.js";
import {
  fetchContactCredits,
  subscribeContactCredits,
} from "../../../shared/api/contact.js";
import { isIsoExpired } from "../utils/profilePlans.js";

// Server owner plan -> the subscription shape the Owner screens use.
// Prices and limits come strictly from backend fields (never Dealer plan tables).
function subscriptionFromServer(server) {
  const serverPaise = server.total_price_paise ?? server.price_paise;
  const serverPrice =
    typeof serverPaise === "number" && serverPaise >= 0
      ? `₹${Math.round(serverPaise / 100).toLocaleString("en-IN")}`
      : null;
  const fmt = (iso) =>
    iso ? new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : null;
  const end = server.end_date ? new Date(server.end_date) : null;
  const daysRemaining = end ? Math.max(0, Math.ceil((end.getTime() - Date.now()) / 86400000)) : null;
  return {
    id: server.plan_id,
    code: server.plan_code || server.plan_id,
    name: server.name,
    planName: server.name,
    validity: server.duration_days ? `${server.duration_days} Days` : "No expiry",
    daysRemaining,
    listingLimit: server.listing_limit == null ? Infinity : server.listing_limit,
    // Dealer plans: the chosen Sales Hub areas; trial = Sales Hub only.
    pincodes: Array.isArray(server.pincodes) ? server.pincodes : [],
    groupIds: Array.isArray(server.group_ids) ? server.group_ids : [],
    pinCount: typeof server.pin_count === "number" ? server.pin_count : null,
    isTrial: !!server.is_trial,
    usedListings: typeof server.listings_used === "number" ? server.listings_used : 0,
    listingsRemaining: typeof server.listings_remaining === "number" ? server.listings_remaining : null,
    price: serverPrice,
    amountPaid: serverPrice,
    active: true,
    hasPurchased: true,
    simulated: !(server.transaction_id && !String(server.transaction_id).startsWith("SIM-")),
    status: "Active",
    startDate: fmt(server.start_date),
    expiryDate: fmt(server.end_date),
    startDateIso: server.start_date || null,
    endDateIso: server.end_date || null,
    txnId: server.transaction_id || null,
    serverSaved: true,
    category: "Residential",
  };
}

// Re-exported so screens can import the scoping helper from the context
// module (the implementation lives in the pure, unit-tested auth/session
// module).
export { selectOwnerScopedProperties };

const OwnerContext = createContext();

// P1 honesty: no fabricated listings, leads, or purchased plans. Collections
// start empty and fill only from genuine sources (GET /owner/listings,
// GET /owner/drafts, user-created pending properties, real lead records).
// The local listing quota in OwnerProvider below is a device-side guard
// only — it asserts no purchase, price, validity period, or usage history.
const INITIAL_PROPERTIES = [];

const INITIAL_LEADS = [];

// Honest empty/inactive owner subscription baseline. Never fakes an active
// plan or a hardcoded listing limit while loading, logged out, or unsubscribed.
const INITIAL_SUBSCRIPTION = {
  active: false,
  hasPurchased: false,
  status: "Inactive",
  listingLimit: null,
  usedListings: 0,
  listingsRemaining: null,
};

export function OwnerProvider({ children }) {
  // Local listing quota (device-side guard only). No purchased plan is
  // asserted here: no plan name, price, validity period, start/expiry dates,
  // or usage history. Quota mechanics (limit + locally published count) are
  // unchanged so the Add flow keeps working without a backend plans API.
  const [subscription, setSubscription] = useState(INITIAL_SUBSCRIPTION);

  // Owner Profile — derived from the authenticated user (same source of
  // truth as Buyer Profile). No request is made here: AuthContext already
  // holds the /auth/me user, so identity updates on login and role switch
  // with zero extra calls. Absent fields stay blank/generic — never another
  // mock person's identity. No KYC or membership claims: no backend source
  // exists for them. Listing/lead/plan state below is Owner business data
  // and is intentionally separate from user identity.
  const { user: authUser } = useAuth();
  const authUserId = authUser?.id ?? null;

  const ownerProfile = useMemo(
    () => ({
      name: authUser?.name || "Owner",
      firstName: authUser?.firstName || "",
      phone: authUser?.phone || "",
      email: authUser?.email || "",
      avatar: authUser?.avatar || null,
      verified: authUser?.verified || false,
    }),
    [authUser]
  );

  // Properties State
  const [properties, setProperties] = useState(INITIAL_PROPERTIES);

  // Leads State
  const [leads, setLeads] = useState(INITIAL_LEADS);

  // Pending selected plan during checkout
  const [selectedPlanForCheckout, setSelectedPlanForCheckout] = useState(null);

  // Plan payments made in this app session (owner + dealer), newest first.
  // Payments are simulated in-app; there is no server payments API yet.
  const [paymentHistory, setPaymentHistory] = useState([]);
  const recordPayment = (kind, plan, amount) => {
    const now = new Date();
    setPaymentHistory((prev) => [
      {
        id: plan?.txnId || `RST-${now.getTime()}`,
        kind,
        planName: plan?.name || (kind === "dealer" ? "Dealer Plan" : "Owner Plan"),
        amount,
        validity: plan?.validity || "",
        listingLimit: plan?.listingLimit,
        date: now.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }),
        status: "Success",
      },
      ...prev,
    ]);
  };

  // Account scope: every row cached in this context belongs to ONE account.
  // When the authenticated principal changes (logout, or signing in as a
  // different user) the cached rows are dropped, so the next account can
  // never see the previous owner's listings, leads or quota.
  const scopedOwnerIdRef = useRef(authUserId);
  useEffect(() => {
    if (!shouldResetAccountScope(scopedOwnerIdRef.current, authUserId)) return;
    scopedOwnerIdRef.current = authUserId;
    setProperties([]);
    setLeads([]);
    setSelectedPlanForCheckout(null);
    setPaymentHistory([]);
    setSubscription(INITIAL_SUBSCRIPTION);
    setBuyerSubscription(null);
    setBuyerCredits(null);
  }, [authUserId]);

  // Load the saved buyer, owner & dealer plans from the server whenever the account
  // changes or refreshPlans() runs, tracking explicit loading vs error states
  // so UI never flashes incorrect cross-sell suggestions or false empty claims.
  const [ownerPlanLoaded, setOwnerPlanLoaded] = useState(false);
  const [ownerPlanStatus, setOwnerPlanStatus] = useState("loading");
  const [buyerSubscription, setBuyerSubscription] = useState(null);
  const [buyerPlanStatus, setBuyerPlanStatus] = useState("loading");
  const [buyerCredits, setBuyerCredits] = useState(null);
  const [buyerCreditsStatus, setBuyerCreditsStatus] = useState("loading");
  const [creditsVersion, setCreditsVersion] = useState(0);
  const [dealerSubscription, setDealerSubscription] = useState(null);
  const [dealerPlanStatus, setDealerPlanStatus] = useState("loading");
  const [dealerPurchased, setDealerPurchased] = useState(null);
  const [dealerPurchasedStatus, setDealerPurchasedStatus] = useState("loading");
  const [capabilities, setCapabilities] = useState(null);
  const [plansVersion, setPlansVersion] = useState(0);
  const lastFetchedUserRef = useRef(null);
  const refreshPlans = useCallback(() => setPlansVersion((v) => v + 1), []);
  const refreshBuyerCredits = useCallback(() => setCreditsVersion((v) => v + 1), []);

  useEffect(() => {
    return subscribeContactCredits((patch) => {
      if (!patch) return;
      setCreditsVersion((v) => v + 1);
      setBuyerCredits((prev) => {
        if (!prev) return prev;
        const nextFree =
          typeof patch.free_unlocks_remaining === "number"
            ? patch.free_unlocks_remaining
            : prev.free_unlocks_remaining;
        const nextPaid =
          typeof patch.credit_balance === "number"
            ? patch.credit_balance
            : prev.credit_balance;
        return {
          ...prev,
          free_unlocks_remaining: nextFree,
          credit_balance: nextPaid,
          total_credits_remaining:
            typeof nextFree === "number" && typeof nextPaid === "number"
              ? nextFree + nextPaid
              : prev.total_credits_remaining,
        };
      });
    });
  }, []);

  useEffect(() => {
    let alive = true;
    if (authUserId == null) {
      setBuyerCredits(null);
      setBuyerCreditsStatus("ready");
      return undefined;
    }
    setBuyerCreditsStatus((s) => (s === "error" || !buyerCredits ? "loading" : s));
    fetchContactCredits()
      .then((data) => {
        if (!alive) return;
        setBuyerCredits(data || null);
        setBuyerCreditsStatus("ready");
      })
      .catch(() => {
        if (!alive) return;
        setBuyerCreditsStatus("error");
      });
    return () => {
      alive = false;
    };
  }, [authUserId, creditsVersion, plansVersion]);

  useEffect(() => {
    let alive = true;
    const accountChanged = lastFetchedUserRef.current !== authUserId;
    lastFetchedUserRef.current = authUserId;

    if (authUserId == null) {
      setOwnerPlanLoaded(false);
      setOwnerPlanStatus("ready");
      setBuyerSubscription(null);
      setBuyerPlanStatus("ready");
      setDealerSubscription(null);
      setDealerPlanStatus("ready");
      setDealerPurchased(null);
      setDealerPurchasedStatus("ready");
      setCapabilities(null);
      return undefined;
    }

    if (accountChanged) {
      setOwnerPlanLoaded(false);
      setOwnerPlanStatus("loading");
      setBuyerSubscription(null);
      setBuyerPlanStatus("loading");
      setDealerSubscription(null);
      setDealerPlanStatus("loading");
      setDealerPurchased(null);
      setDealerPurchasedStatus("loading");
      setCapabilities(null);
    } else {
      setOwnerPlanStatus((s) => (s === "error" ? "loading" : s));
      setBuyerPlanStatus((s) => (s === "error" ? "loading" : s));
      setDealerPlanStatus((s) => (s === "error" ? "loading" : s));
      setDealerPurchasedStatus((s) => (s === "error" ? "loading" : s));
    }

    fetchOwnerPlanStrict()
      .then(({ ownerPlan, subscriptionsResponse }) => {
        if (!alive) return;
        const buyerPlan = parseBuyerPlanFromSubscriptions(subscriptionsResponse);
        setBuyerSubscription(buyerPlan);
        setBuyerPlanStatus("ready");

        if (ownerPlan) {
          setSubscription(subscriptionFromServer(ownerPlan));
        } else {
          const usage = parseOwnerUsageFromSubscriptions(subscriptionsResponse);
          setSubscription({
            ...INITIAL_SUBSCRIPTION,
            usedListings: usage ? usage.listings_used : 0,
            listingLimit: usage ? usage.listing_limit : null,
            listingsRemaining: usage ? usage.listings_remaining : null,
          });
        }
        setOwnerPlanLoaded(true);
        setOwnerPlanStatus("ready");
      })
      .catch(() => {
        if (!alive) return;
        setOwnerPlanLoaded(true);
        setOwnerPlanStatus("error");
        setBuyerPlanStatus("error");
      });

    if (DEALER_ENABLED) {
      fetchBrokerPlanStrict()
        .then((server) => {
          if (!alive) return;
          setDealerSubscription(server ? subscriptionFromServer(server) : null);
          setDealerPlanStatus("ready");
        })
        .catch(() => {
          if (!alive) return;
          setDealerPlanStatus("error");
        });

      fetchDealerPurchasedLocations()
        .then((resp) => {
          if (!alive) return;
          setDealerPurchased(resp);
          setDealerPurchasedStatus("ready");
        })
        .catch(() => {
          if (!alive) return;
          setDealerPurchasedStatus("error");
        });
    } else {
      setDealerSubscription(null);
      setDealerPlanStatus("ready");
      setDealerPurchased(null);
      setDealerPurchasedStatus("ready");
    }

    fetchCapabilities().then((caps) => {
      if (alive) setCapabilities(caps);
    });

    return () => {
      alive = false;
    };
  }, [authUserId, plansVersion]);

  const activateDealerSubscription = (plan) => {
    const days = parseInt(String(plan?.validity || "30"), 10) || 30;
    const now = new Date();
    const expiryObj = new Date(now.getTime() + days * 86400000);
    const fmt = (d) => d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
    recordPayment("dealer", plan, plan?.amountPaid || plan?.price);
    setDealerSubscription({
      id: plan?.id,
      name: plan?.name,
      planName: plan?.name,
      validity: plan?.validity,
      daysRemaining: days,
      listingLimit: plan?.listingLimit ?? 0,
      pincodes: Array.isArray(plan?.pincodes) ? plan.pincodes : [],
      price: plan?.amountPaid || plan?.price,
      amountPaid: plan?.amountPaid || plan?.price,
      active: true,
      hasPurchased: true,
      simulated: true,
      status: "Active",
      startDate: fmt(now),
      expiryDate: fmt(expiryObj),
      endDateIso: expiryObj.toISOString(),
      txnId: plan?.txnId || null,
    });
    setDealerPlanStatus("ready");
  };

  // NOTE: drafts are server-backed (src/api/owner.js draft helpers +
  // listing_drafts table). The old in-memory rentDraft system was removed so
  // there is exactly ONE authoritative draft store. Callers use the draft
  // APIs directly (Add screen saves, My Properties lists/deletes).

  // Methods
  const activateSubscription = (plan) => {
    const validityStr = plan?.validity || "30 Days";
    let days = 30;
    if (validityStr.includes("30")) days = 30;
    else if (validityStr.includes("60")) days = 60;
    else if (validityStr.includes("90") || validityStr.includes("3 Month")) days = 90;
    else if (validityStr.includes("Until Deal Closed") || validityStr.includes("VIP")) days = 365;

    const now = new Date();
    const expiryObj = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    const formattedStart = now.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
    const formattedExpiry = expiryObj.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
    const formattedAmount = plan?.amountPaid || plan?.price || "₹499";

    const newSub = {
      id: plan?.id || "owner-startup",
      name: plan?.name || "Startup Plan",
      planName: plan?.name || "Startup Plan",
      validity: validityStr,
      daysRemaining: days,
      listingLimit: plan?.listingLimit ?? 1,
      usedListings: properties.filter((p) => p.status === "active").length,
      price: formattedAmount,
      amountPaid: formattedAmount,
      // Called after the in-app (simulated) payment completes: the plan is
      // active on this device. No gateway or backend plans API exists yet.
      active: true,
      hasPurchased: true,
      simulated: true,
      status: "Active",
      startDate: formattedStart,
      expiryDate: formattedExpiry,
      txnId: plan?.txnId || null,
      invoiceNumber: null,
      category: plan?.category || "Residential",
    };
    setSubscription(newSub);
    recordPayment("owner", plan, formattedAmount);
  };

  const addProperty = (newProp) => {
    const propertyWithId = {
      ...newProp,
      // Preserve a server-confirmed id when the caller provides one (e.g. the
      // real listing_id after POST /owner/listings succeeds) so dashboard
      // dedup against GET /owner/listings keeps working. Local-only drafts
      // still get a generated id. Status stays pending — never VERIFIED.
      id: newProp?.id || `own-prop-${Date.now()}`,
      // Stamp the owning account (the authenticated principal) so a cached
      // row can never be rendered for a different account.
      ownerUserId: newProp?.ownerUserId ?? authUserId,
      status: newProp?.status || "pending",
      views: 0,
      enquiries: 0,
      visits: 0,
      listedDate: "Today",
    };
    setProperties((prev) => [propertyWithId, ...prev]);
    // Local optimistic counter; callers refreshPlans() right after publish
    // so backend usage remains authoritative. Never clamps to a hardcoded 5.
    setSubscription((prev) => {
      const nextUsed = (typeof prev?.usedListings === "number" ? prev.usedListings : 0) + 1;
      const limit = prev?.listingLimit;
      const bounded =
        typeof limit === "number" && Number.isFinite(limit)
          ? Math.min(nextUsed, limit)
          : nextUsed;
      return {
        ...prev,
        usedListings: bounded,
        listingsRemaining:
          typeof limit === "number" && Number.isFinite(limit)
            ? Math.max(0, limit - bounded)
            : prev?.listingsRemaining ?? null,
      };
    });
    return propertyWithId;
  };

  const updatePropertyStatus = (id, newStatus, extra = {}) => {
    setProperties((prev) =>
      prev.map((prop) => (prop.id === id ? { ...prop, status: newStatus, ...extra } : prop))
    );
  };

  const deleteProperty = (id) => {
    setProperties((prev) => prev.filter((p) => p.id !== id));
  };

  const updateLeadStatus = (leadId, newStatus, outcome = null) => {
    setLeads((prev) =>
      prev.map((lead) => {
        if (lead.id === leadId) {
          return {
            ...lead,
            status: newStatus,
            closedOutcome: outcome || lead.closedOutcome,
          };
        }
        return lead;
      })
    );
  };

  // Lead states that used to live only on this device were removed with the
  // server-backed flows: internal notes exist only behind
  // GET/POST /owner/leads/{id}/notes (src/api/owner.js; contract §F), and
  // closing a lead is PATCH /owner/leads/{id} with a server-confirmed
  // closing_reason (contract §G) — never a local-only flip, and it never
  // touches any listing status.

  const hasOwnerPlan = !!(
    subscription &&
    subscription.hasPurchased &&
    subscription.active &&
    !isIsoExpired(subscription.endDateIso)
  );
  const hasBuyerPlan = !!(
    buyerSubscription &&
    buyerSubscription.active &&
    !isIsoExpired(buyerSubscription.end_date)
  );
  const hasDealerPinActive = Array.isArray(dealerPurchased?.active)
    ? dealerPurchased.active.some((item) => !isIsoExpired(item?.expires_at))
    : null;
  const hasDealerPlan =
    hasDealerPinActive !== null
      ? hasDealerPinActive || !!(dealerSubscription && dealerSubscription.isTrial && dealerSubscription.active && !isIsoExpired(dealerSubscription.endDateIso))
      : !!(dealerSubscription && dealerSubscription.active && !isIsoExpired(dealerSubscription.endDateIso));
  const remainingOwnerCredits =
    typeof subscription?.listingsRemaining === "number"
      ? Math.max(0, subscription.listingsRemaining)
      : !hasOwnerPlan
      ? 0
      : subscription.listingLimit === Infinity || subscription.listingLimit == null
      ? null
      : Math.max(0, Number(subscription.listingLimit) - Number(subscription.usedListings || 0));
  // Active Owner plans with remaining posting credits block buying another Owner plan.
  const canPurchaseOwnerPlan = !hasOwnerPlan || (remainingOwnerCredits !== null && remainingOwnerCredits <= 0);
  // Dealers post with a PAID dealer plan (the backend refuses a trial).
  const dealerCanPost = hasDealerPlan && !dealerSubscription?.isTrial;
  const posterType = capabilities?.poster_type ?? null; // "OWNER" | "BROKER" | null
  const canPost = typeof capabilities?.can_post === "boolean" ? capabilities.can_post : null;

  const contextValue = useMemo(() => ({
    subscription,
    hasOwnerPlan,
    canPurchaseOwnerPlan,
    remainingOwnerCredits,
    ownerPlanLoaded,
    ownerPlanStatus,
    buyerSubscription,
    buyerPlanStatus,
    hasBuyerPlan,
    buyerCredits,
    buyerCreditsStatus,
    refreshBuyerCredits,
    dealerSubscription,
    dealerPlanStatus,
    dealerPurchased,
    dealerPurchasedStatus,
    hasDealerPlan,
    dealerCanPost,
    posterType,
    canPost,
    refreshPlans,
    activateDealerSubscription,
    setSubscription,
    activateSubscription,
    ownerProfile,
    // The account this store's rows belong to (null when logged out).
    ownerUserId: authUserId,
    properties,
    setProperties,
    addProperty,
    updatePropertyStatus,
    deleteProperty,
    leads,
    setLeads,
    updateLeadStatus,
    selectedPlanForCheckout,
    setSelectedPlanForCheckout,
    paymentHistory,
  }), [
    subscription,
    buyerSubscription,
    buyerPlanStatus,
    hasBuyerPlan,
    buyerCredits,
    buyerCreditsStatus,
    refreshBuyerCredits,
    dealerSubscription,
    dealerPurchased,
    hasDealerPlan,
    dealerCanPost,
    posterType,
    canPost,
    hasOwnerPlan,
    ownerPlanLoaded,
    ownerPlanStatus,
    dealerPlanStatus,
    dealerPurchasedStatus,
    ownerProfile,
    authUserId,
    properties,
    leads,
    selectedPlanForCheckout,
    paymentHistory,
  ]);

  return (
    <OwnerContext.Provider value={contextValue}>
      {children}
    </OwnerContext.Provider>
  );
}

export function useOwner() {
  const context = useContext(OwnerContext);
  if (!context) {
    throw new Error("useOwner must be used within an OwnerProvider");
  }
  return context;
}
