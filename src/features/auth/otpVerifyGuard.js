// Pure OTP verification single-flight & auto-verify timer guard (no React Native
// imports) so both LoginScreen.js and plain Node regression tests execute the
// exact same concurrency logic.

/**
 * Coordinates manual and delayed automatic OTP verification so:
 * - Only one verification request can be in flight at a time.
 * - Any pending auto-verification timer is cancelled before executing or when
 *   the user edits the code / presses Verify / navigates back / unmounts.
 * - Once a verification succeeds, late errors from stale calls never trigger
 *   a delayed "Invalid OTP" alert until reset() is called for a new code.
 * - A failed verification unlocks so the user can retry.
 */
export function createOtpVerificationGuard({
  schedule = (fn, ms) => setTimeout(fn, ms),
  cancel = (id) => clearTimeout(id),
} = {}) {
  let verifying = false;
  let verified = false;
  let timerId = null;

  function clearTimer(onPendingChange) {
    if (timerId !== null) {
      cancel(timerId);
      timerId = null;
      onPendingChange?.(false);
    }
  }

  function isLocked() {
    return verifying || verified;
  }

  function isTimerPending() {
    return timerId !== null;
  }

  function scheduleAutoVerify(fn, delayMs = 150, onPendingChange) {
    clearTimer(onPendingChange);
    if (verifying || verified) return false;
    onPendingChange?.(true);
    timerId = schedule(() => {
      timerId = null;
      onPendingChange?.(false);
      fn();
    }, delayMs);
    return true;
  }

  async function runVerify(task, { onPendingChange, onBusyChange, onSuccess, onError } = {}) {
    clearTimer(onPendingChange);
    if (verifying || verified) {
      return { executed: false, ok: verified };
    }
    verifying = true;
    onBusyChange?.(true);
    try {
      const ok = await task();
      if (ok) {
        verified = true;
        onSuccess?.();
        return { executed: true, ok: true };
      }
      return { executed: true, ok: false };
    } catch (err) {
      if (verified) {
        return { executed: true, ok: false, suppressed: true };
      }
      onError?.(err);
      return { executed: true, ok: false, error: err };
    } finally {
      verifying = false;
      onBusyChange?.(false);
    }
  }

  function reset(onPendingChange) {
    clearTimer(onPendingChange);
    verifying = false;
    verified = false;
  }

  return {
    clearTimer,
    isLocked,
    isTimerPending,
    scheduleAutoVerify,
    runVerify,
    reset,
  };
}
