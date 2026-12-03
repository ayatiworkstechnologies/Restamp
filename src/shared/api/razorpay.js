/**
 * Razorpay Checkout adapter for RESTAMP mobile / web app.
 *
 * - On Expo Web (`Platform.OS === "web"`): dynamically loads Razorpay Standard
 *   Checkout (`https://checkout.razorpay.com/v1/checkout.js`) and opens the
 *   modal with server-issued order details (`key`, `amount`, `currency`, `order_id`).
 * - On React Native native (iOS / Android): checks at runtime for an installed
 *   native `react-native-razorpay` module (`NativeModules.RNRazorpayCheckout`).
 *   If not linked into the native binary, rejects cleanly with
 *   `code: "UNSUPPORTED_NATIVE_RAZORPAY"` so checkout fails honestly without
 *   any payment bypass or fake activation.
 */
import { NativeModules, Platform } from "react-native";

const RAZORPAY_WEB_SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";

function paymentError(code, message, meta = {}) {
  const err = new Error(message);
  err.code = code;
  Object.assign(err, meta);
  return err;
}

let webScriptPromise = null;
function loadRazorpayWebScript() {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(paymentError("RAZORPAY_INIT_FAILED", "Browser environment is required for web checkout."));
  }
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (webScriptPromise) return webScriptPromise;

  webScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${RAZORPAY_WEB_SCRIPT}"]`);
    if (existing) {
      existing.addEventListener("load", () => {
        if (window.Razorpay) resolve(window.Razorpay);
        else reject(paymentError("RAZORPAY_INIT_FAILED", "Razorpay checkout could not be initialized."));
      });
      existing.addEventListener("error", () => {
        webScriptPromise = null;
        reject(paymentError("RAZORPAY_INIT_FAILED", "Could not load Razorpay checkout. Check your connection."));
      });
      return;
    }

    const script = document.createElement("script");
    script.src = RAZORPAY_WEB_SCRIPT;
    script.async = true;
    script.onload = () => {
      if (window.Razorpay) resolve(window.Razorpay);
      else {
        webScriptPromise = null;
        reject(paymentError("RAZORPAY_INIT_FAILED", "Razorpay checkout could not be initialized."));
      }
    };
    script.onerror = () => {
      webScriptPromise = null;
      reject(paymentError("RAZORPAY_INIT_FAILED", "Could not load Razorpay checkout. Check your connection."));
    };
    document.body.appendChild(script);
  });

  return webScriptPromise;
}

async function openWebRazorpayCheckout(order, options = {}) {
  const RazorpayCtor = await loadRazorpayWebScript();
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      fn(val);
    };

    try {
      const rzp = new RazorpayCtor({
        key: order.razorpay_key_id,
        amount: order.amount_paise,
        currency: order.currency || "INR",
        order_id: order.razorpay_order_id,
        name: options.name || "Restamp",
        description: options.description || order?.plan?.name || "Restamp Dealer Plan",
        prefill: options.prefill || {},
        theme: { color: "#2563EB" },
        handler: (response) => {
          finish(resolve, {
            razorpay_order_id: response?.razorpay_order_id || order.razorpay_order_id,
            razorpay_payment_id: response?.razorpay_payment_id,
            razorpay_signature: response?.razorpay_signature,
          });
        },
        modal: {
          ondismiss: () => {
            finish(reject, paymentError("PAYMENT_CANCELLED", "Payment was cancelled."));
          },
        },
      });
      if (typeof rzp.on === "function") {
        rzp.on("payment.failed", (resp) => {
          const reason =
            resp?.error?.description || resp?.error?.reason || "Payment could not be completed.";
          finish(reject, paymentError("PAYMENT_FAILED", reason, { gatewayError: resp?.error }));
        });
      }
      rzp.open();
    } catch (err) {
      finish(
        reject,
        paymentError("RAZORPAY_INIT_FAILED", err?.message || "Could not open Razorpay checkout.")
      );
    }
  });
}

async function openNativeRazorpayCheckout(order, options = {}) {
  const nativeModule = NativeModules?.RNRazorpayCheckout;
  if (!nativeModule || typeof nativeModule.open !== "function") {
    throw paymentError(
      "UNSUPPORTED_NATIVE_RAZORPAY",
      "Online Razorpay checkout requires a native build with react-native-razorpay linked or the Restamp Web app."
    );
  }
  try {
    const response = await nativeModule.open({
      key: order.razorpay_key_id,
      amount: String(order.amount_paise),
      currency: order.currency || "INR",
      order_id: order.razorpay_order_id,
      name: options.name || "Restamp",
      description: options.description || order?.plan?.name || "Restamp Dealer Plan",
      prefill: options.prefill || {},
      theme: { color: "#2563EB" },
    });
    return {
      razorpay_order_id: response?.razorpay_order_id || order.razorpay_order_id,
      razorpay_payment_id: response?.razorpay_payment_id,
      razorpay_signature: response?.razorpay_signature,
    };
  } catch (err) {
    const codeNum = Number(err?.code);
    const desc = String(err?.description || err?.message || "");
    if (codeNum === 0 || codeNum === 2 || /cancel/i.test(desc)) {
      throw paymentError("PAYMENT_CANCELLED", "Payment was cancelled.");
    }
    throw paymentError("PAYMENT_FAILED", desc || "Payment could not be completed.");
  }
}

/**
 * Open Razorpay Checkout for a server-issued order.
 * Resolves to `{ razorpay_order_id, razorpay_payment_id, razorpay_signature }`.
 */
export async function openRazorpayCheckout(order, options = {}) {
  if (!order?.razorpay_key_id || !order?.razorpay_order_id || !order?.amount_paise) {
    throw paymentError("RAZORPAY_INIT_FAILED", "Invalid Razorpay checkout order received from server.");
  }
  if (Platform.OS === "web") {
    return openWebRazorpayCheckout(order, options);
  }
  return openNativeRazorpayCheckout(order, options);
}
