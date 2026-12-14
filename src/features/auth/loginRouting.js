/**
 * Pure login routing and role-selection decision helpers (framework-free,
 * directly runnable under Node unit tests).
 *
 * Rules:
 * - First-time registration: requires name + single initial role (BUYER, OWNER, BROKER).
 * - Returning users (isProfileComplete === true):
 *   - 1 available role -> direct to that role's app without showing role selection.
 *   - 2+ available roles -> show role selection listing ONLY those available roles.
 *   - Role ordering in the backend array never affects behavior.
 */

export const CANONICAL_ROLE_ORDER = ["BUYER", "OWNER", "BROKER"];

export function normalizeRoleCode(role) {
  const upper = String(role || "").trim().toUpperCase();
  if (upper === "BUYER") return "BUYER";
  if (upper === "OWNER") return "OWNER";
  if (upper === "DEALER" || upper === "BROKER" || upper === "AGENT") return "BROKER";
  return null;
}

export function normalizeAvailableRoles(rawRoles, fallbackRole = null) {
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
  if (seen.size === 0) {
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

export function resolvePostLoginDecision({ isProfileComplete, availableRoles, currentRole }) {
  if (!isProfileComplete) {
    return { step: "complete_registration", roles: [] };
  }
  const roles = normalizeAvailableRoles(availableRoles, currentRole);
  if (roles.length > 1) {
    const curNorm = normalizeRoleCode(currentRole);
    const defaultRole = curNorm && roles.includes(curNorm) ? curNorm : roles[0];
    return { step: "select_role", roles, defaultRole };
  }
  const onlyRole = roles[0] || "BUYER";
  return {
    step: "enter_app",
    roles,
    role: onlyRole,
    target: routeTargetForRole(onlyRole),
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
  const rawAvail =
    Array.isArray(caps?.switchable_roles) && caps.switchable_roles.length > 0
      ? caps.switchable_roles
      : Array.isArray(user?.available_roles) && user.available_roles.length > 0
      ? user.available_roles
      : Array.isArray(caps?.available_roles) && caps.available_roles.length > 0
      ? caps.available_roles
      : null;
  const seeded = [
    ...(caps?.buyer === false ? [] : ["BUYER"]),
    ...(Array.isArray(rawAvail) ? rawAvail : []),
    ...(caps?.owner === true ? ["OWNER"] : []),
    ...(caps?.dealer === true ? ["BROKER"] : []),
  ];
  const availableRoles = normalizeAvailableRoles(seeded, currentRole);
  const defaultRole =
    currentRole && availableRoles.includes(currentRole) ? currentRole : availableRoles[0] || "BUYER";
  return {
    availableRoles,
    currentRole: currentRole || defaultRole,
    defaultRole,
    hasAlternatives: availableRoles.length > 1,
  };
}

/**
 * Determine the first-time vs returning destination for a role.
 * - BUYER: always Buyer Home ("MainTabs"), never Owner/Dealer plans.
 * - OWNER: first entry -> Owner Plans ("RolePlans" lockedTab:"owner"); returning -> Owner Dashboard.
 * - BROKER: first entry -> Dealer Plans ("RolePlans" lockedTab:"dealer"); returning -> Dealer Dashboard.
 */
export function resolveRoleEntryDestination(role, visitedRoles = null) {
  const norm = normalizeRoleCode(role) || "BUYER";
  const target = routeTargetForRole(norm);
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
  const hasVisitContext =
    options && (options.visitedRoles !== undefined || options.isFirstEntry !== undefined);
  if (hasVisitContext) {
    const effectiveVisits =
      options.isFirstEntry === true
        ? {}
        : options.isFirstEntry === false
        ? { BUYER: true, OWNER: true, BROKER: true }
        : options.visitedRoles || {};
    const dest = resolveRoleEntryDestination(role, effectiveVisits);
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
export function planRoleSwitchExecution({ selectedRole, currentRole, availableRoles, visitedRoles }) {
  const target = normalizeRoleCode(selectedRole);
  const current = normalizeRoleCode(currentRole);
  const allowed = normalizeAvailableRoles(availableRoles, current);
  if (!target || !allowed.includes(target)) {
    return { action: "blocked", reason: "unavailable_role" };
  }
  if (current && target === current) {
    return { action: "noop_same_role", role: target };
  }
  const hasVisitedCtx = visitedRoles !== undefined;
  return {
    action: "switch",
    role: target,
    target: routeTargetForRole(target),
    navigator: navigatorForRole(target),
    resetState: buildRoleResetState(target, hasVisitedCtx ? { visitedRoles } : undefined),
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
