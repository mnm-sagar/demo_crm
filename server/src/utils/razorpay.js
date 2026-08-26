/**
 * Razorpay integration helpers (CLAUDE.md §8, docs/ARCHITECTURE.md §4).
 *
 * `getRazorpayClient()` lazily builds a Razorpay SDK client from
 * RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET. It throws loudly (console.error plus
 * a clear ApiError) instead of ever handing back a client built from empty
 * credentials — a missing/invalid config must never be mistaken for
 * "billing not wired yet" (that's register-company's deliberate null-order
 * fallback in services/billingService.js, not this module's job — see that
 * file for how the two are kept distinct).
 *
 * `computeOrderSignature`/`verifyOrderSignature` implement Razorpay's
 * documented payment-signature scheme:
 *   HMAC-SHA256(order_id + "|" + payment_id, RAZORPAY_KEY_SECRET)
 * compared to the client-supplied signature in constant time
 * (crypto.timingSafeEqual) so response timing can't leak how many
 * characters matched. Both are pure functions — no DB, no network, no
 * config lookups — which is what makes payment-integrity provable with
 * fixture HMAC math even without live Razorpay credentials reachable (see
 * tests/billing.signature.test.js). The caller (billingService) is
 * responsible for supplying the real secret from config.
 */
const crypto = require('crypto');
const ApiError = require('./ApiError');
const config = require('../config/env');

let cachedClient = null;

/** @returns {import('razorpay')} */
function getRazorpayClient() {
  if (!config.RAZORPAY_KEY_ID || !config.RAZORPAY_KEY_SECRET) {
    // Loud in logs even though a caller (register-company) may choose to
    // swallow the resulting error into a null order for onboarding UX — the
    // underlying cause must never be silent.
    // eslint-disable-next-line no-console
    console.error(
      '[razorpay] RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET are not configured — cannot create a real Razorpay order.'
    );
    throw new ApiError(500, 'Payment gateway is not configured', 'RAZORPAY_NOT_CONFIGURED');
  }
  if (!cachedClient) {
    // Required lazily so importing this module never touches the Razorpay
    // SDK before config is known to be present.
    // eslint-disable-next-line global-require
    const Razorpay = require('razorpay');
    cachedClient = new Razorpay({ key_id: config.RAZORPAY_KEY_ID, key_secret: config.RAZORPAY_KEY_SECRET });
  }
  return cachedClient;
}

/** Test-only: forces the next getRazorpayClient() call to rebuild, since
 * config env vars can change between test files. */
function _resetClientForTests() {
  cachedClient = null;
}

/**
 * @param {string} orderId
 * @param {string} paymentId
 * @param {string} secret RAZORPAY_KEY_SECRET — never hardcoded, always
 *   passed in by the caller from config/env.js.
 * @returns {string} hex-encoded HMAC-SHA256 digest
 */
function computeOrderSignature(orderId, paymentId, secret) {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

/**
 * Constant-time signature check. Returns `false` (never throws) for any
 * malformed input — missing fields, non-hex signature, mismatched length —
 * so every caller can treat "not true" as "reject", fail closed.
 * @param {{ orderId: string, paymentId: string, signature: string, secret: string }} params
 * @returns {boolean}
 */
function verifyOrderSignature({ orderId, paymentId, signature, secret }) {
  if (!orderId || !paymentId || !signature || !secret) return false;

  const expectedHex = computeOrderSignature(orderId, paymentId, secret);

  let expectedBuf;
  let providedBuf;
  try {
    expectedBuf = Buffer.from(expectedHex, 'hex');
    providedBuf = Buffer.from(String(signature), 'hex');
  } catch {
    return false;
  }

  // Different lengths would throw inside timingSafeEqual — treat as a hard
  // mismatch instead. This length comparison does leak length, but hex
  // HMAC-SHA256 digests are always 64 chars, so a mismatched length already
  // means "not even close to a valid signature" and reveals nothing useful.
  if (expectedBuf.length === 0 || expectedBuf.length !== providedBuf.length) return false;

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

module.exports = {
  getRazorpayClient,
  computeOrderSignature,
  verifyOrderSignature,
  _resetClientForTests,
};
