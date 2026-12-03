/**
 * The signed-in user's contact-email status for profile headers
 * (GET /users/me/email), re-read whenever the screen gains focus.
 *
 * Account-safe: the value is dropped as soon as the signed-in account changes,
 * and a response that started under a previous account (or an older request)
 * is ignored. A failed read leaves `status` null — headers then show their
 * neutral "not added" text, never another account's address.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { useAuth } from "../../features/auth/context/AuthContext.js";
import { fetchEmailStatus } from "../api/email.js";
import { toEmailStatus } from "./emailCore.js";

export function useEmailStatus() {
  const { user, isAuthenticated } = useAuth();
  const userId = isAuthenticated && user ? user.id : null;
  const [status, setStatus] = useState(null);
  const seq = useRef(0);

  useEffect(() => {
    seq.current += 1;
    setStatus(null);
  }, [userId]);

  const reload = useCallback(() => {
    if (userId == null) return Promise.resolve(null);
    const mine = ++seq.current;
    return fetchEmailStatus().then(
      (raw) => {
        if (seq.current !== mine) return null;
        const next = toEmailStatus(raw);
        setStatus(next);
        return next;
      },
      () => null
    );
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload])
  );

  return { status, reload };
}
