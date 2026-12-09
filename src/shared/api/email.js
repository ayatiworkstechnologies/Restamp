/**
 * RESTAMP contact email API (notification system Phase 3, mobile).
 *
 * Backend contract (read-only, see backend app/routers/email.py and
 * app/schemas.py EmailStatusOut):
 *
 * - GET    /users/me/email                -> EmailStatus
 * - PUT    /users/me/email {email}        -> EmailStatus   set/change; starts verification
 *                                           422 "Invalid email address", 429 rate-limited
 * - POST   /users/me/email/verification   -> EmailStatus   new code; 409 no address, 429
 * - POST   /users/me/email/verify {code}  -> EmailStatus   422 "Invalid or expired code"
 * - PUT    /users/me/email/preferences {enquiries, visits, listings} -> EmailStatus; 409 no address
 * - DELETE /users/me/email                -> 204
 *
 * EmailStatus: { email, verified, verified_at, delivery_available,
 *   preferences: { enquiries, visits, listings }, debug_code }
 * `debug_code` is returned ONLY by a backend running in an explicit
 * development environment (same convention as the login code); production
 * never returns it.
 *
 * Every call is for the signed-in user only (the backend takes no user id)
 * and goes through the shared authenticated client (client.js). No email
 * provider setting or credential exists anywhere in the app.
 */
import { apiDelete, apiGetAuth, apiPost, apiPutAuth } from "./client.js";

export async function fetchEmailStatus() {
  return apiGetAuth("/users/me/email");
}

export async function saveEmailAddress(email) {
  return apiPutAuth("/users/me/email", { email: String(email || "") });
}

export async function resendEmailCode() {
  return apiPost("/users/me/email/verification");
}

export async function verifyEmailCode(code) {
  return apiPost("/users/me/email/verify", { code: String(code || "") });
}

export async function requestEmailChange(newEmail) {
  return apiPost("/users/me/email/change/request", {
    new_email: String(newEmail || ""),
  });
}

export async function verifyEmailChange(newEmail, code) {
  return apiPost("/users/me/email/change/verify", {
    new_email: String(newEmail || ""),
    code: String(code || ""),
  });
}

export async function saveEmailPreferences({ enquiries, visits, listings }) {
  return apiPutAuth("/users/me/email/preferences", {
    enquiries: !!enquiries,
    visits: !!visits,
    listings: !!listings,
  });
}

export async function removeEmailAddress() {
  return apiDelete("/users/me/email");
}
