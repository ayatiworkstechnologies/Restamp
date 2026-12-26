/**
 * Authentication API against the real backend contract:
 * - POST /auth/otp/request {phone} -> {message, debug_code}. The backend has
 *   ONE fixed testing OTP ("349086", app/services/otp.py) and returns it as
 *   `debug_code` in local/staging so the login screen can show it. Production
 *   responses never contain a code and this module adds none of its own.
 * - POST /auth/otp/verify {phone, code} -> TokenOut {access_token, ...}
 * - POST /auth/google {id_token} -> TokenOut {access_token, ...}
 *   (404 GOOGLE_UNKNOWN when the Google identity is not linked; no auto-creation)
 * - GET  /auth/me -> MeOut {id, display_name, role, providers, is_admin}
 * No mock tokens. No native Google flow (web-only GIS button; see
 * components/GoogleSignInButton.web.js).
 */
import { apiGetAuth, apiPatchAuth, apiPost } from "../../../shared/api/client.js";

export async function requestOtp(phone) {
  return apiPost("/auth/otp/request", { phone });
}

export async function verifyOtp(phone, code) {
  return apiPost("/auth/otp/verify", { phone, code });
}

export async function requestEmailOtp(email) {
  return apiPost("/auth/email/otp/request", { email });
}

export async function verifyEmailOtp(email, code) {
  return apiPost("/auth/email/otp/verify", { email, code });
}

export async function googleSignIn(idToken) {
  return apiPost("/auth/google", { id_token: idToken });
}

export async function linkGoogleAccount(idToken) {
  return apiPost("/auth/google/link", { id_token: idToken });
}

export async function fetchMe() {
  return apiGetAuth("/auth/me");
}

export async function refreshAuthToken(refreshToken) {
  return apiPost("/auth/refresh", { refresh_token: refreshToken });
}

export async function logoutServerSession(accessToken) {
  return apiPost(
    "/auth/logout",
    undefined,
    accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined
  );
}

export async function updateProfileEmail(email) {
  return apiPatchAuth("/users/me", { email: email || "" });
}

export async function updateProfileName(displayName) {
  return apiPatchAuth("/users/me", { display_name: displayName });
}

export async function completeRegistration({ displayName, email, phone, role }) {
  const payload = { display_name: displayName };
  if (role) {
    payload.role = role;
  }
  if (email && String(email).trim()) {
    payload.email = String(email).trim();
  }
  if (phone && String(phone).trim()) {
    payload.phone = String(phone).trim();
  }
  return apiPost("/auth/complete-registration", payload);
}

export async function completeEmailRegistration({
  registrationToken,
  displayName,
  phone,
  role,
}) {
  const payload = {
    registration_token: registrationToken,
    display_name: displayName,
    phone,
  };
  if (role) {
    payload.role = role;
  }
  return apiPost("/auth/email/complete-registration", payload);
}

export async function requestAuthenticatedAccountDeletion({ channel = "EMAIL" } = {}) {
  return apiPost("/auth/delete-account/request", { channel });
}

export async function confirmAuthenticatedAccountDeletion({
  code,
  confirmationText,
  requestRef,
}) {
  const payload = {
    code: String(code || "").trim(),
    confirmation_text: String(confirmationText || "").trim(),
  };
  if (requestRef) {
    payload.request_ref = String(requestRef).trim();
  }
  return apiPost("/auth/delete-account/confirm", payload);
}
