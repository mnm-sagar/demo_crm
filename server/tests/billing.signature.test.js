/**
 * Pure unit tests for the Razorpay HMAC signature helpers
 * (src/utils/razorpay.js): computeOrderSignature/verifyOrderSignature.
 *
 * No DB, no HTTP app, no network, no env vars — these functions take the
 * secret as an explicit parameter rather than reading config, so
 * payment-integrity logic is provable with fixture HMAC math alone
 * (docs/ARCHITECTURE.md §10 risk #2's documented mitigation), independent
 * of whether real RAZORPAY_KEY_ID/SECRET are configured anywhere.
 */
const crypto = require('crypto');
const { computeOrderSignature, verifyOrderSignature } = require('../src/utils/razorpay');

const SECRET = 'fixture_test_secret_do_not_use_in_prod';
const ORDER_ID = 'order_FixtureAbc123';
const PAYMENT_ID = 'pay_FixtureXyz789';

describe('computeOrderSignature', () => {
  it('matches Razorpay\'s documented scheme: HMAC-SHA256(order_id + "|" + payment_id, secret)', () => {
    const expected = crypto
      .createHmac('sha256', SECRET)
      .update(`${ORDER_ID}|${PAYMENT_ID}`)
      .digest('hex');

    expect(computeOrderSignature(ORDER_ID, PAYMENT_ID, SECRET)).toBe(expected);
  });

  it('is deterministic (same inputs -> same signature every time)', () => {
    const a = computeOrderSignature(ORDER_ID, PAYMENT_ID, SECRET);
    const b = computeOrderSignature(ORDER_ID, PAYMENT_ID, SECRET);
    expect(a).toBe(b);
  });

  it('produces a different signature for a different secret', () => {
    const a = computeOrderSignature(ORDER_ID, PAYMENT_ID, SECRET);
    const b = computeOrderSignature(ORDER_ID, PAYMENT_ID, 'a-different-secret');
    expect(a).not.toBe(b);
  });
});

describe('verifyOrderSignature', () => {
  it('accepts a genuinely valid signature computed with the same secret', () => {
    const validSignature = computeOrderSignature(ORDER_ID, PAYMENT_ID, SECRET);
    const result = verifyOrderSignature({
      orderId: ORDER_ID,
      paymentId: PAYMENT_ID,
      signature: validSignature,
      secret: SECRET,
    });
    expect(result).toBe(true);
  });

  it('rejects a tampered signature (single character flipped)', () => {
    const validSignature = computeOrderSignature(ORDER_ID, PAYMENT_ID, SECRET);
    const tampered = (validSignature[0] === 'a' ? 'b' : 'a') + validSignature.slice(1);

    const result = verifyOrderSignature({
      orderId: ORDER_ID,
      paymentId: PAYMENT_ID,
      signature: tampered,
      secret: SECRET,
    });
    expect(result).toBe(false);
  });

  it('rejects a signature computed with the wrong secret (forged/guessed key)', () => {
    const forgedSignature = computeOrderSignature(ORDER_ID, PAYMENT_ID, 'attacker-guessed-secret');
    const result = verifyOrderSignature({
      orderId: ORDER_ID,
      paymentId: PAYMENT_ID,
      signature: forgedSignature,
      secret: SECRET,
    });
    expect(result).toBe(false);
  });

  it('rejects a signature computed for a different order_id/payment_id pair (replay across orders)', () => {
    const validSignature = computeOrderSignature(ORDER_ID, PAYMENT_ID, SECRET);
    const result = verifyOrderSignature({
      orderId: 'order_SomeOtherOrder',
      paymentId: PAYMENT_ID,
      signature: validSignature,
      secret: SECRET,
    });
    expect(result).toBe(false);
  });

  it('rejects a completely malformed (non-hex) signature without throwing', () => {
    expect(() =>
      verifyOrderSignature({
        orderId: ORDER_ID,
        paymentId: PAYMENT_ID,
        signature: 'not-a-hex-signature!!',
        secret: SECRET,
      })
    ).not.toThrow();

    const result = verifyOrderSignature({
      orderId: ORDER_ID,
      paymentId: PAYMENT_ID,
      signature: 'not-a-hex-signature!!',
      secret: SECRET,
    });
    expect(result).toBe(false);
  });

  it('rejects missing fields (empty signature, missing secret) without throwing', () => {
    expect(
      verifyOrderSignature({ orderId: ORDER_ID, paymentId: PAYMENT_ID, signature: '', secret: SECRET })
    ).toBe(false);
    expect(
      verifyOrderSignature({ orderId: ORDER_ID, paymentId: PAYMENT_ID, signature: 'abcd', secret: '' })
    ).toBe(false);
  });
});
