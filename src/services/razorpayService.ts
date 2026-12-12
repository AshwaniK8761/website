/**
 * Razorpay Checkout in the browser (Part C).
 *
 * The browser never decides that money arrived. Flow:
 *   1. POST /api/payment/create-order  → the server creates the order, bound to this account and a purpose
 *   2. Razorpay Checkout (UPI / card / net banking) in Razorpay's own window
 *   3. POST /api/payment/verify (wallet) or /api/project-reviews/:id/pay (review) → the server checks the
 *      signature, that Razorpay captured the money, the amount, the account and the purpose, then credits.
 *
 * When the server has no Razorpay keys, step 1 answers 503 `not_configured` and nothing is charged.
 */

declare global {
  interface Window {
    Razorpay: any;
  }
}

export const loadRazorpaySDK = (): Promise<boolean> => {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
};

export interface PaymentPayload {
  amountInRupees: number;
  userEmail: string;
  userName?: string;
  /** The user's real phone number, if known. Never a placeholder (Part C-4). */
  userPhone?: string;
  /** 'wallet' (default) or 'project_review:<id>'. */
  purpose?: string;
  description?: string;
}

export interface RazorpayResult {
  success: boolean;
  /** 'not_configured' when the server has no Razorpay keys; 'cancelled' when the user closed the window. */
  code?: string;
  message: string;
  paymentId?: string;
  orderId?: string;
  signature?: string;
}

/** Steps 1–2: create the order on our server and open Razorpay Checkout. Does NOT credit anything. */
export const openRazorpayCheckout = async ({
  amountInRupees,
  userEmail,
  userName,
  userPhone,
  purpose = "wallet",
  description
}: PaymentPayload): Promise<RazorpayResult> => {
  try {
    const orderRes = await fetch("/api/payment/create-order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: amountInRupees, purpose })
    });
    const orderJson = await orderRes.json().catch(() => ({}));
    if (!orderRes.ok || !orderJson?.success || !orderJson?.order?.id) {
      return { success: false, code: orderJson?.code, message: orderJson?.error || `Could not start the payment (HTTP ${orderRes.status}). Nothing was charged.` };
    }

    const loaded = await loadRazorpaySDK();
    if (!loaded) return { success: false, code: "sdk_failed", message: "The payment window could not be loaded. Check your connection. Nothing was charged." };

    return await new Promise<RazorpayResult>((resolve) => {
      const prefill: Record<string, string> = { email: userEmail };
      if (userName) prefill.name = userName;
      const digits = String(userPhone || "").replace(/\D/g, "");
      if (/^(?:91)?[6-9]\d{9}$/.test(digits)) prefill.contact = digits.slice(-10);

      const rzp = new window.Razorpay({
        key: orderJson.key,
        amount: orderJson.order.amount,
        currency: orderJson.order.currency || "INR",
        name: "Mentaura",
        description: description || "Payment",
        order_id: orderJson.order.id,
        prefill,
        theme: { color: "#A6743A" },
        handler: (response: any) =>
          resolve({
            success: true,
            message: "Payment completed; waiting for the server to confirm it.",
            paymentId: response.razorpay_payment_id,
            orderId: response.razorpay_order_id,
            signature: response.razorpay_signature
          }),
        modal: { ondismiss: () => resolve({ success: false, code: "cancelled", message: "Payment cancelled. Nothing was charged." }) }
      });
      rzp.on("payment.failed", (response: any) =>
        resolve({ success: false, code: "failed", message: response?.error?.description || "The payment failed. Nothing was charged." })
      );
      rzp.open();
    });
  } catch (error: any) {
    return { success: false, message: error?.message || "Unexpected payment error. Nothing was charged." };
  }
};

/** Wallet top-up: checkout, then the server verifies and credits. Returns the server's new balance. */
export const topUpWalletOnline = async (
  payload: Omit<PaymentPayload, "purpose">
): Promise<RazorpayResult & { balance?: number }> => {
  const paid = await openRazorpayCheckout({ ...payload, purpose: "wallet", description: payload.description || "Wallet top-up" });
  if (!paid.success) return paid;
  try {
    const res = await fetch("/api/payment/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paymentId: paid.paymentId, orderId: paid.orderId, signature: paid.signature })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) {
      return { success: false, code: json?.code, message: json?.error || "The payment could not be confirmed yet. If money was taken, it will be credited after a retry." };
    }
    return { success: true, message: "Payment confirmed.", paymentId: paid.paymentId, balance: Number(json.balance) || 0 };
  } catch {
    return { success: false, message: "Could not reach the server to confirm the payment. If money was taken, it will be credited after a retry." };
  }
};

/** @deprecated kept for old imports; use topUpWalletOnline. */
export const processRazorpayPayment = topUpWalletOnline;
