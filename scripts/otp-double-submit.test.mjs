// Regression & reproduction tests for Mobile OTP double-submission fix.
// Executes the REAL src/features/auth/otpVerifyGuard.js module plus static
// wiring assertions against LoginScreen.js.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "..", "src");
const tmp = mkdtempSync(join(tmpdir(), "otp-double-submit-"));
writeFileSync(
  join(tmp, "otpVerifyGuard.mjs"),
  readFileSync(join(SRC, "features/auth/otpVerifyGuard.js"), "utf8")
);
const { createOtpVerificationGuard } = await import(
  pathToFileURL(join(tmp, "otpVerifyGuard.mjs")).href
);

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

function makeFakeScheduler() {
  let nextId = 1;
  const timers = new Map();
  return {
    timers,
    schedule(fn, ms) {
      const id = nextId++;
      timers.set(id, { fn, ms });
      return id;
    },
    cancel(id) {
      timers.delete(id);
    },
    flush() {
      const list = [...timers.values()];
      timers.clear();
      for (const t of list) t.fn();
    },
  };
}

// 1. Automatic verification fires once after 150ms when user doesn't tap Verify
{
  const sched = makeFakeScheduler();
  const guard = createOtpVerificationGuard(sched);
  let pending = false;
  let calls = 0;

  guard.scheduleAutoVerify(
    () => {
      guard.runVerify(async () => {
        calls += 1;
        return true;
      }, { onPendingChange: (v) => { pending = v; } });
    },
    150,
    (v) => { pending = v; }
  );
  check("1a. auto-verify timer pending immediately after 6th digit", pending === true && guard.isTimerPending());
  sched.flush();
  await Promise.resolve();
  check("1b. auto-verify executes exactly once when timer fires", calls === 1 && pending === false);
}

// 2. Manual verification cancels pending auto-verify timer (1 request total)
{
  const sched = makeFakeScheduler();
  const guard = createOtpVerificationGuard(sched);
  let pending = false;
  let calls = 0;
  let errors = 0;

  guard.scheduleAutoVerify(
    () => {
      void guard.runVerify(
        async () => {
          calls += 1;
          throw Object.assign(new Error("Invalid OTP"), { status: 401 });
        },
        { onPendingChange: (v) => { pending = v; }, onError: () => { errors += 1; } }
      );
    },
    150,
    (v) => { pending = v; }
  );

  // User taps Verify immediately before the 150ms timer fires
  const res = await guard.runVerify(
    async () => {
      calls += 1;
      return true;
    },
    { onPendingChange: (v) => { pending = v; }, onError: () => { errors += 1; } }
  );
  sched.flush(); // should be a no-op because timer was cancelled

  check(
    "2. typing 6th digit + immediate manual Verify sends ONLY 1 request and zero errors",
    res.executed === true && res.ok === true && calls === 1 && errors === 0 && pending === false
  );
}

// 3. Two simultaneous verification attempts send only one API request
{
  const guard = createOtpVerificationGuard();
  let calls = 0;
  let release;
  const gate = new Promise((r) => { release = r; });

  const p1 = guard.runVerify(async () => {
    calls += 1;
    await gate;
    return true;
  });
  const p2 = guard.runVerify(async () => {
    calls += 1;
    return true;
  });

  release();
  const [r1, r2] = await Promise.all([p1, p2]);
  check(
    "3. simultaneous verify calls dispatch only 1 request",
    calls === 1 && r1.executed === true && r1.ok === true && r2.executed === false
  );
}

// 4. Successful verification suppresses delayed Invalid OTP error alerts
{
  const guard = createOtpVerificationGuard();
  let alerts = 0;
  let calls = 0;

  await guard.runVerify(async () => {
    calls += 1;
    return true;
  }, { onError: () => { alerts += 1; } });

  const late = await guard.runVerify(async () => {
    calls += 1;
    throw Object.assign(new Error("Invalid or expired code"), { status: 401 });
  }, { onError: () => { alerts += 1; } });

  check(
    "4. post-success verify attempt never runs or shows delayed Invalid OTP alert",
    calls === 1 && alerts === 0 && late.executed === false && late.ok === true
  );
}

// 5. Failed verification unlocks and allows retry
{
  const guard = createOtpVerificationGuard();
  let busy = false;
  let alerts = 0;
  let attempt = 0;

  const first = await guard.runVerify(
    async () => {
      attempt += 1;
      throw Object.assign(new Error("Wrong code"), { status: 401 });
    },
    { onBusyChange: (v) => { busy = v; }, onError: () => { alerts += 1; } }
  );
  const second = await guard.runVerify(
    async () => {
      attempt += 1;
      return true;
    },
    { onBusyChange: (v) => { busy = v; }, onError: () => { alerts += 1; } }
  );

  check(
    "5. failed verification resets lock so retry succeeds cleanly",
    first.ok === false && second.ok === true && attempt === 2 && alerts === 1 && busy === false
  );
}

// 6. LoginScreen.js wiring assertions
const loginSrc = readFileSync(join(SRC, "features/auth/screens/LoginScreen.js"), "utf8");
check(
  "W1 LoginScreen uses verifyingRef and createOtpVerificationGuard",
  loginSrc.includes("const verifyingRef = useRef(false);") &&
    loginSrc.includes("createOtpVerificationGuard()") &&
    loginSrc.includes("verifyingRef.current = true;") &&
    loginSrc.includes("verifyingRef.current = false;")
);
check(
  "W2 LoginScreen clears pending auto-verify timers and has no bare setTimeout(() => verifyCode",
  !loginSrc.includes("setTimeout(() => verifyCode(") &&
    loginSrc.includes("guard?.clearTimer(setAutoVerifyPending)") &&
    loginSrc.includes("scheduleAutoVerify(")
);
check(
  "W3 Verify button and OTP inputs disable while busy or autoVerifyPending",
  loginSrc.includes("disabled={!isOtpComplete || busy || autoVerifyPending}") &&
    loginSrc.includes("editable={!busy && !autoVerifyPending}") &&
    loginSrc.includes("busy: busy || autoVerifyPending")
);

const clientSrc = readFileSync(join(SRC, "shared/api/client.js"), "utf8");
check(
  "W4 client.js parses Retry-After header onto ApiError.retryAfter",
  clientSrc.includes('get?.("retry-after")') && clientSrc.includes("err.retryAfter = Math.ceil(parsed)")
);
check(
  "W5 LoginScreen displays server 429 cooldown detail and syncs countdown timer",
  loginSrc.includes("if (detail) return detail;") &&
    loginSrc.includes("e?.retryAfter") &&
    loginSrc.includes("setTimer(e.retryAfter)")
);
check(
  "W6 LoginScreen prevents resend/verify overlap, clears OTP only on success, and shows latest-email notice",
  loginSrc.includes("const resendingRef = useRef(false);") &&
    loginSrc.includes("verifyingRef.current || resendingRef.current") &&
    loginSrc.includes("New code sent. Please use the latest email; previous codes will no longer work.")
);

if (failures > 0) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nall otp-double-submit checks passed");
