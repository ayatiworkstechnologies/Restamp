import React, { createContext, useContext, useState, useMemo, useEffect, useCallback, useRef } from "react";
import { AGENT_MODULE_ENABLED } from "../../../shared/constants/features.js";
import { apiGetAuth } from "../../../shared/api/client.js";
import { toUiProperty } from "../../../shared/api/mappers.js";
import { fetchAgentPlan, toUiAgentPlan } from "../../../shared/api/dealerAreaPlans.js";
import {
  fetchDealerDashboard,
  fetchDealerPurchasedLocations,
} from "../../../shared/api/ownerPlans.js";
import { filterActivePurchasedLocations } from "../../owner/utils/profilePlans.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import {
  extractOptionPincode,
  filterPropertiesByActivePincodes,
  formatPurchasedPinOptionLabel,
  normalizePincode,
  toAgentProfile,
} from "../utils/dealerAreaCore.js";

// Backend transaction type -> the deal key the agent screens filter on.
const BADGE_BY_TRANSACTION = { BUY: "sale", RESALE: "resale", RENT: "rent", LEASE: "lease" };

const AgentContext = createContext();

const INITIAL_AGENT_LEADS = [];

const INITIAL_VISITS = [];

const INITIAL_EARNINGS_TRANSACTIONS = [];

export function AgentProvider({ children }) {
  // Agent plans/leads are not backed by a production API yet. Keep the
  // context empty and inactive rather than seeding a demo identity or plan.
  const [hasActivePlan, setHasActivePlan] = useState(false);
  const [agentPlan, setAgentPlan] = useState(null);

  // Localities / PINs covered by the Agent / Dealer
  const [selectedLocalities, setSelectedLocalities] = useState([]);
  const [purchasedLocations, setPurchasedLocations] = useState([]);
  const [activePurchasedPincodes, setActivePurchasedPincodes] = useState([]);

  // Agent Profile details: identity comes from the logged-in account; only
  // locally tracked extras (e.g. dealsClosedCount) are kept in state.
  const [profileExtras, setAgentProfile] = useState({});

  // Leads and Visits
  const [leads, setLeads] = useState(INITIAL_AGENT_LEADS);
  const [visits, setVisits] = useState(INITIAL_VISITS);

  // Earnings and Commission Transactions
  const [earningsTransactions, setEarningsTransactions] = useState(INITIAL_EARNINGS_TRANSACTIONS);

  // Plan Expiry status simulation
  const [isPlanExpired, setIsPlanExpired] = useState(false);

  // Activate Plan handler
  const activatePlan = (plan, localities) => {
    if (!AGENT_MODULE_ENABLED) return null;
    const now = new Date();
    const expiryObj = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const formattedPrice =
      plan?.amountPaid ||
      plan?.price ||
      (plan?.priceNumeric ? `₹${plan.priceNumeric.toLocaleString("en-IN")}` : "₹6,999");
    const locLimit =
      plan?.locationLimit ||
      (localities && localities.length > 0 ? localities.length : 10);

    setHasActivePlan(true);
    setIsPlanExpired(false);
    setAgentPlan({
      id: plan?.id || "agent-pro",
      name: plan?.name || "Dealer Pro Plan",
      locationLimit: locLimit,
      price: formattedPrice,
      amountPaid: formattedPrice,
      priceNumeric:
        plan?.priceNumeric ||
        parseInt(String(formattedPrice).replace(/[^0-9]/g, ""), 10) ||
        6999,
      validity: plan?.validity || "30 Days",
      activatedAt: now.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }),
      expiryDate: expiryObj.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }),
      daysRemaining: 30,
      status: "active",
      hasPurchased: true,
      invoiceNumber: `INV-2026-AGT-${Math.floor(1000 + Math.random() * 9000)}`,
    });
    if (localities && localities.length > 0) {
      setSelectedLocalities(localities);
    }
  };

  const clearPlanState = useCallback(({ expired = false } = {}) => {
    setHasActivePlan(false);
    setIsPlanExpired(Boolean(expired));
    setAgentPlan(null);
    setPurchasedLocations([]);
    setActivePurchasedPincodes([]);
    setSelectedLocalities([]);
    setLocalityProperties([]);
    setInventoryStatus("ready");
  }, []);

  // Apply a server-saved agent plan (GET /broker/plan or a purchase result).
  const applyServerPlan = useCallback((server) => {
    if (!AGENT_MODULE_ENABLED || !server || !server.has_plan) return;
    const ui = toUiAgentPlan(server);
    const end = server.valid_until ? new Date(server.valid_until) : null;
    // The free trial has no end date: no day count is invented for it.
    const daysRemaining = end
      ? Math.max(0, Math.ceil((end.getTime() - Date.now()) / (24 * 60 * 60 * 1000)))
      : null;
    setHasActivePlan(true);
    setIsPlanExpired(false);
    setAgentPlan({ ...ui, status: "active", daysRemaining });
    setSelectedLocalities(Array.isArray(server.localities) ? server.localities : []);
  }, []);

  const applyPurchasedCoverage = useCallback((purchasedData, server = null) => {
    if (!AGENT_MODULE_ENABLED || !purchasedData) return false;
    const filtered = filterActivePurchasedLocations(purchasedData);
    if (!filtered.active.length) return false;

    const dedupedByPin = [];
    const seenPins = new Set();
    for (const item of filtered.active) {
      const pin = normalizePincode(item?.pincode) || extractOptionPincode(item);
      if (!pin || seenPins.has(pin)) continue;
      seenPins.add(pin);
      dedupedByPin.push({ ...item, pincode: pin });
    }
    if (!dedupedByPin.length) return false;

    const activePins = Array.from(seenPins).sort();
    const labels = dedupedByPin.map(formatPurchasedPinOptionLabel).filter(Boolean);

    setPurchasedLocations(dedupedByPin);
    setActivePurchasedPincodes(activePins);
    setSelectedLocalities(labels);
    setHasActivePlan(true);
    setIsPlanExpired(false);

    if (server && server.has_plan) {
      const ui = toUiAgentPlan(server);
      const end = server.valid_until ? new Date(server.valid_until) : null;
      const daysRemaining = end
        ? Math.max(0, Math.ceil((end.getTime() - Date.now()) / (24 * 60 * 60 * 1000)))
        : null;
      setAgentPlan({ ...ui, status: "active", daysRemaining, localities: labels });
    } else {
      const nearestExp = dedupedByPin.reduce((min, loc) => {
        const ts = loc?.expires_at ? Date.parse(String(loc.expires_at)) : NaN;
        if (!Number.isFinite(ts)) return min;
        return min == null || ts < min ? ts : min;
      }, null);
      const daysRemaining = nearestExp
        ? Math.max(0, Math.ceil((nearestExp - Date.now()) / (24 * 60 * 60 * 1000)))
        : null;
      setAgentPlan({
        id: "agent-pin",
        name: "Dealer PIN Plan",
        locationLimit: activePins.length,
        hasPurchased: true,
        status: "active",
        daysRemaining,
        isDealer: true,
        localities: labels,
      });
    }
    return true;
  }, []);

  // The plan lives on the server: load it whenever a user logs in, and clear
  // it on logout, so a purchased plan survives reloads and new logins.
  const { user: authUser } = useAuth();
  const authUserId = authUser?.id ?? null;
  const authRole = String(authUser?.role || authUser?.current_role || "").toUpperCase();
  const [brokerSessionConfirmed, setBrokerSessionConfirmed] = useState(authRole === "BROKER");
  const brokerSessionConfirmedRef = useRef(authRole === "BROKER");
  const [dashboardAvailableCount, setDashboardAvailableCount] = useState(null);
  const [dashboardStatus, setDashboardStatus] = useState("idle");
  const agentProfile = useMemo(() => {
    const base = toAgentProfile(authUser);
    return base ? { ...profileExtras, ...base } : null;
  }, [authUser, profileExtras]);
  // planLoaded: the server's answer for this account has arrived, so "no
  // plan" is a fact (AgentNavigator then asks for the free-trial area).
  const [planLoaded, setPlanLoaded] = useState(false);
  const coverageSyncSeq = useRef(0);

  useEffect(() => {
    if (authUserId == null) {
      brokerSessionConfirmedRef.current = false;
      setBrokerSessionConfirmed(false);
      setDashboardAvailableCount(null);
      setDashboardStatus("idle");
      return;
    }
    if (authRole === "BROKER") {
      brokerSessionConfirmedRef.current = true;
      setBrokerSessionConfirmed(true);
    } else if (authRole) {
      brokerSessionConfirmedRef.current = false;
      setBrokerSessionConfirmed(false);
    }
  }, [authUserId, authRole]);

  const confirmBrokerRole = useCallback(() => {
    brokerSessionConfirmedRef.current = true;
    setBrokerSessionConfirmed(true);
  }, []);

  const syncPlanAndCoverage = useCallback(
    async ({ bumpInventory = false, forDealer = false } = {}) => {
      if (!AGENT_MODULE_ENABLED) return;
      const mySeq = ++coverageSyncSeq.current;
      if (authUserId == null) {
        clearPlanState({ expired: false });
        setAgentProfile({});
        brokerSessionConfirmedRef.current = false;
        setBrokerSessionConfirmed(false);
        setDashboardAvailableCount(null);
        setDashboardStatus("idle");
        setPlanLoaded(true);
        return;
      }
      if (forDealer) {
        brokerSessionConfirmedRef.current = true;
        setBrokerSessionConfirmed(true);
      }
      const canFetchBrokerEndpoints =
        forDealer || authRole === "BROKER" || brokerSessionConfirmedRef.current;
      if (canFetchBrokerEndpoints) {
        setDashboardStatus("loading");
      }
      const [purchasedRes, serverRes, dashRes] = await Promise.allSettled([
        fetchDealerPurchasedLocations(),
        fetchAgentPlan(),
        canFetchBrokerEndpoints ? fetchDealerDashboard() : Promise.resolve(null),
      ]);
      if (coverageSyncSeq.current !== mySeq) return;

      const purchasedData = purchasedRes.status === "fulfilled" ? purchasedRes.value : null;
      const server = serverRes.status === "fulfilled" ? serverRes.value : null;

      if (canFetchBrokerEndpoints) {
        if (dashRes.status === "fulfilled" && dashRes.value) {
          setDashboardAvailableCount(dashRes.value.available_property_count);
          setDashboardStatus("ready");
        } else if (dashRes.status === "rejected") {
          setDashboardAvailableCount(null);
          setDashboardStatus("error");
        }
      }

      if (purchasedData) {
        const applied = applyPurchasedCoverage(purchasedData, server);
        if (applied) {
          if (bumpInventory) setInventoryVersion((v) => v + 1);
        } else {
          const filtered = filterActivePurchasedLocations(purchasedData);
          if (filtered.expired.length > 0 && (!server || !server.has_plan)) {
            clearPlanState({ expired: true });
          } else if (server && server.has_plan) {
            setPurchasedLocations([]);
            setActivePurchasedPincodes([]);
            applyServerPlan(server);
            if (bumpInventory) setInventoryVersion((v) => v + 1);
          } else {
            clearPlanState({ expired: false });
          }
        }
      } else if (server && server.has_plan) {
        applyServerPlan(server);
        if (bumpInventory) setInventoryVersion((v) => v + 1);
      } else {
        clearPlanState({ expired: false });
      }
      setPlanLoaded(true);
    },
    [authUserId, authRole, brokerSessionConfirmed, applyPurchasedCoverage, applyServerPlan, clearPlanState]
  );

  useEffect(() => {
    if (!AGENT_MODULE_ENABLED) return undefined;
    setPlanLoaded(false);
    syncPlanAndCoverage({ bumpInventory: false });
    return () => {
      coverageSyncSeq.current += 1;
    };
  }, [authUserId, syncPlanAndCoverage]);

  // Renew Plan handler
  const renewPlan = () => {
    if (!AGENT_MODULE_ENABLED) return null;
    setIsPlanExpired(false);
    setHasActivePlan(true);
    setAgentPlan((prev) => ({
      ...prev,
      daysRemaining: 30,
      status: "active",
      activatedAt: new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }),
    }));
  };

  // Update selected localities
  const updateLocalities = (newLocalities) => {
    setSelectedLocalities(newLocalities);
  };

  // Update lead status
  const updateLeadStatus = (leadId, newStatus, additionalData = {}) => {
    setLeads((prev) =>
      prev.map((lead) => {
        if (lead.id === leadId) {
          const updatedHistory = [
            ...(lead.history || []),
            {
              date: new Date().toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" }),
              action: `Status changed to ${newStatus.replace("_", " ").toUpperCase()}`,
            },
          ];
          return {
            ...lead,
            status: newStatus,
            ...additionalData,
            history: updatedHistory,
          };
        }
        return lead;
      })
    );
  };

  // Match property to lead
  const matchPropertyToLead = (leadId, property) => {
    updateLeadStatus(leadId, "qualified", {
      matchedPropertyId: property.id,
      matchedPropertyTitle: property.title,
    });
  };

  // Schedule a visit
  const scheduleVisit = (visitPayload) => {
    if (!AGENT_MODULE_ENABLED) return null;
    const newVisit = {
      id: `vis-${Date.now()}`,
      status: "upcoming",
      ...visitPayload,
    };
    setVisits((prev) => [newVisit, ...prev]);

    if (visitPayload.leadId) {
      updateLeadStatus(visitPayload.leadId, "visit_scheduled", {
        scheduledVisitDate: visitPayload.fullDate || visitPayload.date,
        scheduledVisitTime: visitPayload.time,
        matchedPropertyId: visitPayload.propertyId,
        matchedPropertyTitle: visitPayload.propertyTitle,
      });
    }
    return newVisit;
  };

  // Update visit status
  const updateVisitStatus = (visitId, status) => {
    setVisits((prev) =>
      prev.map((v) => (v.id === visitId ? { ...v, status } : v))
    );
  };

  // Close or lose deal
  const closeDeal = (leadId, outcome, terms = "") => {
    if (!AGENT_MODULE_ENABLED) return null;
    // outcome: 'converted' | 'lost'
    updateLeadStatus(leadId, outcome, {
      notes: terms ? `Outcome: ${outcome.toUpperCase()} - ${terms}` : `Deal marked as ${outcome}`,
    });
    if (outcome === "converted") {
      setAgentProfile((prev) => ({
        ...prev,
        dealsClosedCount: (prev.dealsClosedCount || 0) + 1,
      }));
      // Record commission transaction
      const targetLead = leads.find((l) => l.id === leadId);
      if (targetLead) {
        const commAmt =
          targetLead.dealType === "Rent"
            ? targetLead.budgetNumeric || 25000
            : Math.round((targetLead.budgetNumeric || 20000000) * 0.01);
        const newTx = {
          id: `tx-${Date.now()}`,
          clientName: targetLead.customerName,
          dealType: `${targetLead.dealType === "Rent" ? "Rental" : "Sale"} (${targetLead.bhk || "Property"})`,
          propertyTitle: targetLead.matchedPropertyTitle || "Matched Property",
          locality: targetLead.preferredLocality || "Chennai",
          dealValue: targetLead.budget || "₹25,000",
          commissionRate: targetLead.dealType === "Rent" ? "1 Month Rent" : "1.0%",
          commissionAmount: commAmt,
          commissionFormatted: `₹${commAmt.toLocaleString("en-IN")}`,
          payoutStatus: "processing",
          date: "Today",
          payoutDate: "15 Oct 2026 (Scheduled)",
          invoiceId: `INV-2026-COMM-${Math.floor(1000 + Math.random() * 9000)}`,
          utrNumber: "Pending Bank Clearance",
          bankAccount: "HDFC Bank •••• 4892",
          tdsDeducted: Math.round(commAmt * 0.05),
          netDisbursed: Math.round(commAmt * 0.95),
        };
        setEarningsTransactions((prev) => [newTx, ...prev]);
      }
    }
  };

  // Agent inventory = live owner listings inside the agent's plan areas, from
  // GET /broker/listings: the SERVER restricts it to the agent's covered
  // areas (free trial: one area), whatever filters are sent. Agents never
  // add listings. inventoryStatus ("loading" | "ready" | "error") lets the
  // Properties tab tell a failed load (e.g. the account is not in agent mode
  // on the server yet) from a real "no properties"; reloadInventory retries
  // (AgentNavigator calls it once the server role is BROKER).
  const [localityProperties, setLocalityProperties] = useState([]);
  const [inventoryStatus, setInventoryStatus] = useState("loading");
  const [inventoryVersion, setInventoryVersion] = useState(0);
  const [activePinFilter, setActivePinFilter] = useState([]);
  const reloadInventory = useCallback(() => setInventoryVersion((v) => v + 1), []);
  const reloadPlanAndCoverage = useCallback(() => {
    if (!AGENT_MODULE_ENABLED || authUserId == null) return;
    syncPlanAndCoverage({ bumpInventory: true });
  }, [authUserId, syncPlanAndCoverage]);
  const reloadDealerDashboard = useCallback(() => {
    if (!AGENT_MODULE_ENABLED || authUserId == null) return Promise.resolve();
    return syncPlanAndCoverage({ bumpInventory: true, forDealer: true });
  }, [authUserId, syncPlanAndCoverage]);
  const markDashboardError = useCallback(() => {
    setDashboardAvailableCount(null);
    setDashboardStatus("error");
  }, []);

  const setLocationPinFilter = useCallback((pins) => {
    const clean = Array.from(
      new Set((Array.isArray(pins) ? pins : []).map((p) => normalizePincode(p)).filter(Boolean))
    ).sort();
    setActivePinFilter((prev) => {
      if (prev.length === clean.length && prev.every((v, i) => v === clean[i])) return prev;
      return clean;
    });
  }, []);

  const localitiesKey = selectedLocalities.join("|");
  const activePinsKey = activePurchasedPincodes.join(",");
  const pinFilterKey = activePinFilter.join(",");
  const isBrokerActive = authRole === "BROKER" || brokerSessionConfirmed;
  useEffect(() => {
    if (!AGENT_MODULE_ENABLED || !isBrokerActive || (selectedLocalities.length === 0 && activePurchasedPincodes.length === 0 && !hasActivePlan)) {
      setLocalityProperties([]);
      setInventoryStatus("ready");
      return undefined;
    }
    let cancelled = false;
    setInventoryStatus("loading");
    (async () => {
      const cards = [];
      let failed = false;
      try {
        for (let page = 1; page <= 5; page++) {
          const data =
            activePinFilter.length > 0
              ? await apiGetAuth("/broker/listings", { page, page_size: 100, pincodes: pinFilterKey })
              : await apiGetAuth("/broker/listings", { page, page_size: 100 });
          const items = (data && data.items) || [];
          cards.push(...items);
          if (items.length < 100 || cards.length >= ((data && data.total) || 0)) break;
        }
      } catch {
        // Honest error state on failure; never a substitute list.
        failed = true;
      }
      if (cancelled) return;
      const mapped = failed
        ? []
        : cards.map((card) => {
            const ui = toUiProperty(card);
            const normPin = normalizePincode(card.pincode);
            if (normPin) ui.pincode = normPin;
            ui.badgeType = BADGE_BY_TRANSACTION[ui.transactionType] || "sale";
            return ui;
          });
      const scoped =
        !failed && activePurchasedPincodes.length > 0
          ? filterPropertiesByActivePincodes(mapped, activePurchasedPincodes)
          : mapped;
      setLocalityProperties(scoped);
      setInventoryStatus(failed ? "error" : "ready");
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localitiesKey, activePinsKey, inventoryVersion, pinFilterKey, hasActivePlan, isBrokerActive]);

  const contextValue = useMemo(() => ({
    planLoaded,
    hasActivePlan,
    agentPlan,
    selectedLocalities,
    purchasedLocations,
    activePurchasedPincodes,
    agentProfile,
    leads,
    visits,
    earningsTransactions,
    setEarningsTransactions,
    isPlanExpired,
    localityProperties,
    inventoryStatus,
    dashboardAvailableCount,
    dashboardStatus,
    reloadInventory,
    reloadPlanAndCoverage,
    reloadDealerDashboard,
    confirmBrokerRole,
    markDashboardError,
    setLocationPinFilter,
    activatePlan,
    applyServerPlan,
    renewPlan,
    updateLocalities,
    updateLeadStatus,
    matchPropertyToLead,
    scheduleVisit,
    updateVisitStatus,
    closeDeal,
    setIsPlanExpired,
    setAgentProfile,
  }), [
    planLoaded,
    hasActivePlan,
    agentPlan,
    selectedLocalities,
    purchasedLocations,
    activePurchasedPincodes,
    agentProfile,
    leads,
    visits,
    earningsTransactions,
    isPlanExpired,
    localityProperties,
    inventoryStatus,
    dashboardAvailableCount,
    dashboardStatus,
    reloadInventory,
    reloadPlanAndCoverage,
    reloadDealerDashboard,
    confirmBrokerRole,
    markDashboardError,
    setLocationPinFilter,
    applyServerPlan,
  ]);

  return (
    <AgentContext.Provider value={contextValue}>
      {children}
    </AgentContext.Provider>
  );
}

export function useAgent() {
  const context = useContext(AgentContext);
  if (!context) {
    throw new Error("useAgent must be used within an AgentProvider");
  }
  return context;
}
