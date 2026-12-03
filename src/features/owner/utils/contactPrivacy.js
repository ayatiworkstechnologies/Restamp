/**
 * M9 contact privacy: the backend refuses a poster's reply or visit-proposal
 * note that contains contact details (phone, e-mail, WhatsApp link) before
 * the buyer has unlocked this property's contact:
 *   422 {"detail": {"code": "CONTACT_DETAILS_NOT_ALLOWED", "message": "..."}}
 * The shared client puts that structured detail on `error.data` (and leaves
 * `error.detail` undefined), so it must be recognised there. Pure module.
 */
export const CONTACT_DETAILS_CODE = "CONTACT_DETAILS_NOT_ALLOWED";
export const CONTACT_DETAILS_MESSAGE = "Phone numbers can be shared after the buyer unlocks your contact.";

/** True for the M9 privacy refusal (by code, never by message text). */
export function isContactDetailsRefusal(error) {
  return !!error && error.status === 422 && !!error.data && error.data.code === CONTACT_DETAILS_CODE;
}

/** Returned by an owner proposal handler to keep the proposal sheet open (draft intact). */
export const KEEP_SHEET_OPEN = "keep-sheet-open";
