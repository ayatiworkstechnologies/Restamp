/**
 * Pure adaptive login-identifier & conditional onboarding helpers.
 *
 * Automatically distinguishes:
 * - "email" (input contains `@` or ASCII letters)
 * - "phone" (digits / `+` formatting)
 * - "neutral" (empty)
 *
 * Also validates Scenario A (phone login -> optional email) and
 * Scenario B (email login -> mandatory valid phone) on "What's your Details".
 */
import {
  phoneDigits,
  sanitizePhoneInput,
  isPhoneValidForCountry,
  phoneValidationMessage,
} from "./phone.js";

const EMAIL_LOCAL_RE = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const EMAIL_LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export function detectLoginInputMode(rawValue) {
  const value = String(rawValue || "").trim();
  if (!value) return "neutral";
  if (value.includes("@") || /[a-zA-Z]/.test(value)) {
    return "email";
  }
  return "phone";
}

export function normalizeLoginEmail(rawValue) {
  return String(rawValue || "").trim().toLowerCase();
}

export function isValidEmailAddress(rawValue) {
  const value = normalizeLoginEmail(rawValue);
  if (!value || value.length > 254) return false;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 32 || code >= 127) return false;
  }
  const atIdx = value.indexOf("@");
  if (atIdx <= 0 || atIdx !== value.lastIndexOf("@")) return false;
  const local = value.slice(0, atIdx);
  const domain = value.slice(atIdx + 1);
  if (local.length > 64 || !EMAIL_LOCAL_RE.test(local)) return false;
  if (domain.length > 253) return false;
  const labels = domain.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!EMAIL_LABEL_RE.test(label)) return false;
  }
  const tld = labels[labels.length - 1];
  if (tld.length < 2 || /^\d+$/.test(tld)) return false;
  return true;
}

export function evaluateLoginIdentifier(rawValue, countryCode = "+91") {
  const mode = detectLoginInputMode(rawValue);
  if (mode === "email") {
    const email = normalizeLoginEmail(rawValue);
    const valid = isValidEmailAddress(email);
    return {
      mode: "email",
      email,
      digits: "",
      valid,
      errorMessage: valid ? "" : "Enter a valid email address.",
    };
  }
  if (mode === "phone") {
    const digits = sanitizePhoneInput(rawValue, countryCode);
    const valid = isPhoneValidForCountry(digits, countryCode);
    return {
      mode: "phone",
      email: "",
      digits,
      formattedPhone: `${countryCode}${digits}`,
      valid,
      errorMessage: valid ? "" : phoneValidationMessage(digits, countryCode),
    };
  }
  return {
    mode: "neutral",
    email: "",
    digits: "",
    valid: false,
    errorMessage: "Enter your 10-digit mobile number or email address.",
  };
}

export const EMAIL_ONLY_LOGIN_MODE = true;

export const DUPLICATE_PHONE_ALERT = Object.freeze({
  title: "Phone number already registered",
  message:
    "This phone number is already associated with an account. Please log in using your existing account.",
  buttonText: "OK",
});

export function evaluateEmailLogin(rawValue) {
  const email = normalizeLoginEmail(rawValue);
  const empty = !email;
  const valid = !empty && isValidEmailAddress(email);
  return {
    email,
    empty,
    valid,
    errorMessage: empty
      ? "Enter your email address."
      : valid
      ? ""
      : "Enter a valid email address.",
  };
}

export function isDuplicatePhoneRegistrationError(error) {
  if (!error || error.status !== 409) return false;
  const code = error?.data?.code || error?.code;
  if (code) {
    return code === "PHONE_ALREADY_REGISTERED";
  }
  const detail =
    typeof error?.detail === "string"
      ? error.detail
      : typeof error?.data?.detail === "string"
      ? error.data.detail
      : typeof error?.data?.message === "string"
      ? error.data.message
      : "";
  const lower = detail.toLowerCase();
  return (
    lower.includes("phone number is already registered") ||
    lower.includes("phone number is already associated")
  );
}

export function classifyCompleteRegistrationError(error) {
  if (isDuplicatePhoneRegistrationError(error)) {
    return { kind: "duplicate_phone", ...DUPLICATE_PHONE_ALERT };
  }
  const detailText =
    (typeof error?.data?.message === "string" && error.data.message) ||
    (typeof error?.data?.detail === "string" && error.data.detail) ||
    (typeof error?.detail === "string" && error.detail) ||
    "";
  const lower = detailText.toLowerCase();
  if (error?.status === 409) {
    if (lower.includes("email")) {
      return {
        kind: "duplicate_email",
        title: "Email Already Used",
        message:
          "That email is already used by another account. Please enter another email or leave it blank.",
        buttonText: "OK",
      };
    }
    return {
      kind: "conflict",
      title: "Could Not Complete Registration",
      message: detailText || "Failed to save your details. Please try again.",
      buttonText: "OK",
    };
  }
  if (error?.status === 422 && detailText) {
    return {
      kind: "validation",
      title: "Invalid Details",
      message: detailText,
      buttonText: "OK",
    };
  }
  return {
    kind: "generic",
    title: "Could Not Complete Registration",
    message: "Failed to save your details. Please try again.",
    buttonText: "OK",
  };
}

export function validateOnboardingDetails({
  loginMethod,
  fullName,
  email,
  phoneDigitsValue,
  countryCode = "+91",
}) {
  const cleanedName = String(fullName || "").trim();
  if (!cleanedName) {
    return { valid: false, field: "fullName", message: "Please enter your full name." };
  }

  const trimmedEmail = normalizeLoginEmail(email);
  if (loginMethod === "email") {
    if (!isValidEmailAddress(trimmedEmail)) {
      return { valid: false, field: "email", message: "A valid email address is required." };
    }
    const digits = phoneDigits(phoneDigitsValue);
    if (!isPhoneValidForCountry(digits, countryCode)) {
      return {
        valid: false,
        field: "phone",
        message: phoneValidationMessage(digits, countryCode) || "Enter a valid 10-digit mobile number.",
      };
    }
    return {
      valid: true,
      field: null,
      message: "",
      normalizedEmail: trimmedEmail,
      formattedPhone: `${countryCode}${digits}`,
    };
  }

  if (trimmedEmail && !isValidEmailAddress(trimmedEmail)) {
    return { valid: false, field: "email", message: "Enter a valid email address." };
  }

  return {
    valid: true,
    field: null,
    message: "",
    normalizedEmail: trimmedEmail || null,
    formattedPhone: null,
  };
}
