import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { loadPublishedOwnerPlans } from "../data/ownerPlans.js";

/**
 * Loads live published Owner plans from `GET /subscriptions/plans?role=OWNER`
 * on mount and whenever the screen regains focus. Never substitutes stale
 * hardcoded prices on API error.
 */
export function usePublishedOwnerPlans() {
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const hasLoadedRef = useRef(false);

  const reload = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const next = await loadPublishedOwnerPlans();
      if (!mountedRef.current) return;
      hasLoadedRef.current = true;
      setPlans(next);
    } catch (e) {
      if (!mountedRef.current) return;
      setPlans([]);
      setError(e?.message || "Couldn't load published owner plans. Please try again.");
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      reload({ silent: hasLoadedRef.current });
    }, [reload])
  );

  return { plans, loading, error, reload };
}
