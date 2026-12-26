/**
 * Pure login routing and role-selection decision helpers (framework-free,
 * directly runnable under Node unit tests).
 *
 * Rules:
 * - First-time registration: requires full name + mandatory phone (email OTP flow).
 *   Backend automatically grants both BUYER and OWNER roles and activates both
 *   independent Free Plans with BUYER as the default active role.
 * - Returning users (isProfileComplete === true):
 *   - 0 available roles (unpaid legacy pending onboarding) -> direct to pending role's plan/payment screen.
 *   - 1+ available roles -> direct to active (or first entitled) role's dashboard without role selection.
 *   - Role ordering in the backend array never affects behavior.
 */

import { DEALER_ENABLED } from "../../shared/constants/features.js";

export const CANONICAL_ROLE_ORDER = ["BUYER", "OWNER", "BROKER"];

export function normalizeRoleCode(role) {
  const upper = String(role || "").trim().toUpperCase();
  if (upper === "BUYER") return "BUYER";
  if (upper === "OWNER") return "OWNER";
  if (upper === "DEALER" || upper === "BROKER" || upper === "AGENT") return "BROKER";
  return null;
}

export function normalizeAvailableRoles(rawRoles, fallbackRole = null, options = {}) {
  const { allowEmpty = false } = options || {};
  const seen = new Set();
  if (Array.isArray(rawRoles)) {
    for (const r of rawRoles) {
      const norm = normalizeRoleCode(r);
      if (norm) seen.add(norm);
    }
  }
  if (seen.size === 0) {
    const fb = normalizeRoleCode(fallbackRole);
    if (fb) seen.add(fb);
  }
  if (seen.size === 0 && !allowEmpty) {
    seen.add("BUYER");
  }
  return CANONICAL_ROLE_ORDER.filter((r) => seen.has(r));
}

export function routeTargetForRole(role) {
  const norm = normalizeRoleCode(role);
  if (norm === "OWNER") return "owner";
  if (norm === "BROKER") return "dealer";
  return "buyer";
}

export const DEALER_CANONICAL_NAVIGATOR = "DealerNavigator";

export function navigatorForRole(role) {
  const target = routeTargetForRole(role);
  if (target === "owner") return "OwnerNavigator";
  if (target === "dealer") return DEALER_CANONICAL_NAVIGATOR;
  return "MainTabs";
}

export function resolvePostLoginDecision({
  isProfileComplete,
  availableRoles,
  currentRole,
  pendingRole = null,
}) {
  if (!isProfileComplete) {
    return { step: "complete_registration", roles: [] };
  }
  const hasExplicitRoles = Array.isArray(availableRoles);
  const roles = normalizeAvailableRoles(availableRoles, hasExplicitRoles ? null : currentRole, {
    allowEmpty: hasExplicitRoles,
  });
  if (roles.length === 0) {
    const pending = normalizeRoleCode(pendingRole) || normalizeRoleCode(currentRole) || "BUYER";
    return {
      step: "purchase_pending_role",
      roles: [],
      role: pending,
      target: routeTargetForRole(pending),
    };
  }
  const curNorm = normalizeRoleCode(currentRole);
  const targetRole = curNorm && roles.includes(curNorm) ? curNorm : roles[0];
  return {
    step: "enter_app",
    roles,
    role: targetRole,
    target: routeTargetForRole(targetRole),
  };
}

export const ROLE_OPTION_META = {
  BUYER: {
    role: "BUYER",
    title: "Buyer",
    sub: "Browse listings, reveal contacts & manage favourites.",
  },
  OWNER: {
    role: "OWNER",
    title: "Owner",
    sub: "Post and manage your properties & enquiries.",
  },
  BROKER: {
    role: "BROKER",
    title: "Dealer",
    sub: "Dealer dashboard, leads & location management.",
  },
};

/**
 * Resolve available switchable roles and the currently active role from the
 * authenticated user record without ever granting unavailable roles.
 */
export function resolveSwitchAccountState(user) {
  const currentRole = normalizeRoleCode(user?.role);
  const caps = user?.capabilities && typeof user.capabilities === "object" ? user.capabilities : null;
  const hasCapsSwitchable = Array.isArray(caps?.switchable_roles);
  const rawAvail = hasCapsSwitchable
    ? caps.switchable_roles
    : Array.isArray(user?.available_roles)
    ? user.available_roles
    : Array.isArray(caps?.available_roles)
    ? caps.available_roles
    : null;
  const seeded = hasCapsSwitchable
    ? rawAvail
    : [
        ...(caps?.buyer === true ? ["BUYER"] : []),
        ...(Array.isArray(rawAvail) ? rawAvail : []),
        ...(caps?.owner === true ? ["OWNER"] : []),
        ...(caps?.dealer === true ? ["BROKER"] : []),
      ];
  const hasExplicitSource = hasCapsSwitchable || Array.isArray(user?.available_roles) || Boolean(caps);
  const rawAvailableRoles = normalizeAvailableRoles(seeded, hasExplicitSource ? null : currentRole, {
    allowEmpty: hasExplicitSource,
  });
  const availableRoles = DEALER_ENABLED
    ? rawAvailableRoles
    : rawAvailableRoles.filter((r) => r !== "BROKER");
  const defaultRole =
    currentRole && availableRoles.includes(currentRole) ? currentRole : availableRoles[0] || null;
  return {
    availableRoles,
    currentRole: currentRole || defaultRole,
    defaultRole,
    hasAlternatives: availableRoles.length > 1,
  };
}

/**
 * Determine the first-time vs returning destination for a role.
 * When `entitledRoles` is supplied, entitlement decides:
 * - Entitled -> dashboard directly (MainTabs / OwnerNavigator / DealerNavigator).
 * - Unentitled -> RolePlans on that role's tab (never bypasses payment).
 */
export function resolveRoleEntryDestination(role, visitedRoles = null, entitledRoles = null) {
  const norm = normalizeRoleCode(role) || "BUYER";
  const target = routeTargetForRole(norm);
  const tab = target === "owner" ? "owner" : target === "dealer" ? "dealer" : "buyer";
  if (Array.isArray(entitledRoles)) {
    const normalizedEntitled = normalizeAvailableRoles(entitledRoles, null, { allowEmpty: true });
    if (!normalizedEntitled.includes(norm)) {
      return {
        role: norm,
        target,
        destination: `${tab}_plans`,
        routeName: "RolePlans",
        params: { lockedTab: tab, firstTimeRoleEntry: norm },
        isFirstEntry: true,
      };
    }
    const navRoute = navigatorForRole(norm);
    return {
      role: norm,
      target,
      destination: `${tab}_home`,
      routeName: navRoute,
      params: target === "buyer" ? undefined : { screen: "Dashboard" },
      isFirstEntry: false,
    };
  }
  if (target === "buyer") {
    return {
      role: "BUYER",
      target: "buyer",
      destination: "buyer_home",
      routeName: "MainTabs",
      params: undefined,
      isFirstEntry: false,
    };
  }
  const hasVisited = Boolean(visitedRoles && visitedRoles[norm] === true);
  if (target === "owner") {
    if (!hasVisited) {
      return {
        role: "OWNER",
        target: "owner",
        destination: "owner_plans",
        routeName: "RolePlans",
        params: { lockedTab: "owner", firstTimeRoleEntry: "OWNER" },
        isFirstEntry: true,
      };
    }
    return {
      role: "OWNER",
      target: "owner",
      destination: "owner_dashboard",
      routeName: "OwnerNavigator",
      params: { screen: "Dashboard" },
      isFirstEntry: false,
    };
  }
  if (!DEALER_ENABLED) {
    return {
      role: "BROKER",
      target: "dealer",
      destination: "dealer_unavailable",
      routeName: DEALER_CANONICAL_NAVIGATOR,
      params: undefined,
      isFirstEntry: false,
    };
  }
  if (!hasVisited) {
    return {
      role: "BROKER",
      target: "dealer",
      destination: "dealer_plans",
      routeName: "RolePlans",
      params: { lockedTab: "dealer", firstTimeRoleEntry: "BROKER" },
      isFirstEntry: true,
    };
  }
  return {
    role: "BROKER",
    target: "dealer",
    destination: "dealer_dashboard",
    routeName: DEALER_CANONICAL_NAVIGATOR,
    params: { screen: "Dashboard" },
    isFirstEntry: false,
  };
}

/** Root navigation reset payload for each target role's initial screen. */
export function buildRoleResetState(role, options = {}) {
  const hasEntitledCtx = options && Array.isArray(options.entitledRoles);
  const hasVisitContext =
    options && (hasEntitledCtx || options.visitedRoles !== undefined || options.isFirstEntry !== undefined);
  if (hasVisitContext) {
    const effectiveVisits =
      options.isFirstEntry === true
        ? {}
        : options.isFirstEntry === false
        ? { BUYER: true, OWNER: true, BROKER: true }
        : options.visitedRoles || {};
    const dest = resolveRoleEntryDestination(
      role,
      effectiveVisits,
      hasEntitledCtx ? options.entitledRoles : null
    );
    return {
      index: 0,
      routes: [
        dest.params
          ? { name: dest.routeName, params: dest.params }
          : { name: dest.routeName },
      ],
    };
  }
  const target = routeTargetForRole(role);
  const navRoute = navigatorForRole(role);
  if (target === "owner") {
    return {
      index: 0,
      routes: [{ name: navRoute, params: { screen: "Dashboard" } }],
    };
  }
  if (target === "dealer") {
    return {
      index: 0,
      routes: [{ name: navRoute, params: { screen: "Dashboard" } }],
    };
  }
  return {
    index: 0,
    routes: [{ name: navRoute }],
  };
}

/**
 * Pure decision for Switch Account Continue button:
 * - Unavailable role -> blocked (never grants or switches)
 * - Same active role -> noop_same_role (no unnecessary POST or stack reset)
 * - Different eligible role -> switch with target navigator reset state
 */
export function planRoleSwitchExecution({
  selectedRole,
  currentRole,
  availableRoles,
  visitedRoles,
  entitledRoles,
}) {
  const target = normalizeRoleCode(selectedRole);
  const current = normalizeRoleCode(currentRole);
  const allowed = normalizeAvailableRoles(availableRoles, current);
  if (!target || !allowed.includes(target)) {
    return { action: "blocked", reason: "unavailable_role" };
  }
  if (current && target === current) {
    return { action: "noop_same_role", role: target };
  }
  const hasEntitledCtx = Array.isArray(entitledRoles);
  const hasVisitedCtx = visitedRoles !== undefined;
  const resetOpts = hasEntitledCtx
    ? { entitledRoles, ...(hasVisitedCtx ? { visitedRoles } : {}) }
    : hasVisitedCtx
    ? { visitedRoles }
    : undefined;
  return {
    action: "switch",
    role: target,
    target: routeTargetForRole(target),
    navigator: navigatorForRole(target),
    resetState: buildRoleResetState(target, resetOpts),
  };
}

/**
 * Reconciles Switch Account's highlighted selection with the authoritative
 * active role (`defaultRole` derived from `user.role`).
 *
 * Never keeps a stale sticky/default role when the authoritative active role
 * updates (for instance after `refreshMe()` resolves or screen re-focuses),
 * while respecting an explicit tap made during the current visit as long as it
 * remains eligible.
 */
export function reconcileSwitchAccountSelection({
  prevSelected,
  defaultRole,
  availableRoles,
  prevSyncedRole,
  userTouched = false,
} = {}) {
  const roles = normalizeAvailableRoles(availableRoles, defaultRole);
  const normDefault = normalizeRoleCode(defaultRole);
  const fallback = normDefault && roles.includes(normDefault) ? normDefault : roles[0] || "BUYER";

  if (!userTouched) {
    return fallback;
  }

  const selected = normalizeRoleCode(prevSelected);
  const prevSynced = normalizeRoleCode(prevSyncedRole);
  if (prevSynced && prevSynced !== fallback) {
    return fallback;
  }
  if (selected && roles.includes(selected)) {
    return selected;
  }
  return fallback;
}

/**
 * Normalizes any frontend or backend role code into the header RoleBadge key.
 */
export function resolveRoleBadgeKey(role) {
  const raw = typeof role === "string" ? role.trim().toLowerCase() : "";
  if (!raw) return null;
  if (raw === "buyer") return "buyer";
  if (raw === "owner") return "owner";
  if (raw === "dealer" || raw === "broker") return "dealer";
  if (raw === "agent") return "agent";
  return null;
}
