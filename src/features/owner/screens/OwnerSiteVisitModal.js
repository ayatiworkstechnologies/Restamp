import React, { useRef } from "react";
import ScheduleVisitModal from "../../buyer/components/ScheduleVisitModal.js";
import { KEEP_SHEET_OPEN } from "../utils/contactPrivacy.js";

/**
 * ScheduleVisitModal bound to one owner lead.
 *
 * Always a NEW proposal (default date/time, empty note): rescheduling no
 * longer exists, and a lead with an open visit cannot get a second one, so
 * screens only open this sheet when there is no open visit. The note is
 * "Notes for Visit" — visible to both the buyer and the owner.
 *
 * M9: the shared sheet calls onClose() right after onConfirm(); here the close
 * is held while the proposal request is in flight, then done exactly as before
 * UNLESS the screen's handler resolves to KEEP_SHEET_OPEN (the backend's
 * contact-privacy refusal) — the sheet then stays open with the note intact
 * so the owner can edit it. A second confirm while a request is pending is
 * ignored (double-submit protection).
 */
export default function OwnerSiteVisitModal({
  visible,
  lead,
  onClose,
  onVisitScheduled,
}) {
  const pending = useRef(false);
  if (!lead) return null;

  // Only genuine lead fields feed the modal; a missing locality is left
  // empty rather than replaced with a sample.
  return (
    <ScheduleVisitModal
      visible={visible}
      onClose={() => {
        if (!pending.current) onClose();
      }}
      lead={lead}
      property={{
        title: lead.propertyTitle || "Property Site Visit",
        location: lead.propertyLocality || "",
      }}
      title="Schedule Visit"
      onConfirm={async ({ date, fullDate, time, notes }) => {
        if (pending.current || !onVisitScheduled) return;
        pending.current = true;
        let outcome;
        try {
          outcome = await onVisitScheduled(lead.id, {
            date,
            fullDate,
            time,
            note: notes,
          });
        } finally {
          pending.current = false;
        }
        if (outcome !== KEEP_SHEET_OPEN) onClose();
      }}
    />
  );
}
