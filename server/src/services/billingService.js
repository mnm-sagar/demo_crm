/**
 * Owned by billing-razorpay (not implemented yet). auth-rbac's
 * register-company controller calls `createOrderForPlan` immediately after
 * its registration transaction commits, so billing-razorpay can slot in
 * real Razorpay order creation with a one-function change here — no change
 * to the auth controller required (docs/ARCHITECTURE.md §3, §4, §8
 * Ambiguities Resolved #2).
 *
 * Contract:
 *   createOrderForPlan({ tenantId, planId }) -> Promise<{
 *     orderId: string,
 *     amount: number,    // smallest currency unit (paise), derived from
 *                         // Plan.price server-side — never from client input
 *     currency: string,
 *     keyId: string,      // RAZORPAY_KEY_ID only — never the secret
 *   } | null>
 *
 * Current stub behavior: always resolves `null` ("billing not wired yet").
 * Callers (register-company, and eventually POST /api/billing/create-order)
 * must treat a null order as expected/normal until billing-razorpay lands,
 * not as an error — see server/src/controllers/auth.controller.js.
 */
async function createOrderForPlan(/* { tenantId, planId } */) {
  // TODO(billing-razorpay): create the Razorpay order for `plan.price`,
  // persist Payment{status: CREATED, razorpayOrderId, amount} and set
  // Subscription.razorpayOrderId, then return
  // { orderId, amount, currency, keyId } per the contract above.
  return null;
}

module.exports = { createOrderForPlan };
