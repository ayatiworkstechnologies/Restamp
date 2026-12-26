/**
 * Contact reveal (Phase 6). POST /buyer/listings/{id}/contact returns the owner
 * phone ONLY on success — callers must never display a number they did not get
 * from this call. Requires an authenticated buyer (401 otherwise).
 *
 * The endpoint is gated on the BUYER role, so the request runs through
 * `withBuyerMode` (server-confirmed role switch) — same as the enquiry and
 * site-visit calls.
 *
 * The response also names the owner (owner_name: public-safe, never a phone
 * number) and says whether the listing is the caller's own (own_listing).
 * Each successful reveal is remembered in memory for the current session
 * (keyed by the auth token + listing), so Call / WhatsApp on a card reuse the
 * number already revealed instead of asking the server again. Nothing is
 * persisted; a new login (new token) starts empty.
 */
import { apiGetAuth, apiPost, getAuthTokenSync } from "./client.js";
import { withBuyerMode } from "../../features/buyer/api/buyerMode.js";

const revealed = new Map();
const creditListeners = new Set();

/**
 * Subscribe to credit balance updates emitted immediately when contact reveal
 * returns updated free_unlocks_remaining / credit_balance from the backend.
 */
export function subscribeContactCredits(listener) {
  if (typeof listener !== "function") return () => {};
  creditListeners.add(listener);
  return () => {
    creditListeners.delete(listener);
  };
}

function notifyContactCredits(payload) {
  for (const listener of creditListeners) {
    try {
      listener(payload);
    } catch {
      // Listener errors must never interrupt contact reveal.
    }
  }
}

function cacheKey(listingId) {
  const token = getAuthTokenSync();
  return token ? `${token}|${Number(listingId)}` : null;
}

/**
 * The contact already revealed for this listing in this session, or null.
 * @returns {{phone: string, ownerName: string|null, ownListing: boolean}|null}
 */
export function getRevealedContact(listingId) {
  const key = cacheKey(listingId);
  return key ? revealed.get(key) || null : null;
}

/**
 * Reveal the owner's contact (authorized, audited server call).
 * @returns {Promise<{phone: string, ownerName: string|null, ownListing: boolean, postedAs: string, freeUnlocksRemaining?: number, creditBalance?: number}|null>}
 */
export async function revealContact(listingId) {
  const data = await withBuyerMode(() =>
    apiPost(`/buyer/listings/${listingId}/contact`)
  );
  if (!data || !data.phone) return null;
  const freeUnlocksRemaining =
    typeof data.free_unlocks_remaining === "number" ? data.free_unlocks_remaining : undefined;
  const creditBalance =
    typeof data.credit_balance === "number" ? data.credit_balance : undefined;
  const contact = {
    phone: String(data.phone),
    ownerName: typeof data.owner_name === "string" && data.owner_name.trim() ? data.owner_name.trim() : null,
    ownListing: data.own_listing === true,
    postedAs:
      String(data.posted_as || "").trim().toUpperCase() === "MEDIATOR"
        ? "MEDIATOR"
        : "OWNER",
    ...(freeUnlocksRemaining !== undefined ? { freeUnlocksRemaining } : {}),
    ...(creditBalance !== undefined ? { creditBalance } : {}),
  };
  const key = cacheKey(listingId);
  if (key) revealed.set(key, contact);
  if (freeUnlocksRemaining !== undefined || creditBalance !== undefined) {
    notifyContactCredits({
      free_unlocks_remaining: freeUnlocksRemaining,
      credit_balance: creditBalance,
      unlock_status: data.unlock_status ?? null,
    });
  }
  return contact;
}

export async function revealContactPhone(listingId) {
  const contact = await revealContact(listingId);
  return contact ? contact.phone : null;
}

/**
 * Fetch the authenticated user's contact credit entitlement (free lifetime +
 * purchased balance, never time-expiring).
 */
export async function fetchContactCredits() {
  return apiGetAuth("/buyer/contact-credits");
}
