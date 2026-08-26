const mongoose = require('mongoose');
const { PAYMENT_STATUS } = require('../utils/constants');

const paymentSchema = new mongoose.Schema(
  {
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true },
    planId: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', required: true },
    razorpayOrderId: { type: String, required: true },
    razorpayPaymentId: { type: String, default: null },
    razorpaySignature: { type: String, default: null },
    // Amount actually charged, derived server-side from Plan.price at
    // order-creation time (CLAUDE.md §8) — never trust a client amount.
    amount: { type: Number, required: true },
    currency: { type: String, default: 'INR' },
    status: {
      type: String,
      enum: Object.values(PAYMENT_STATUS),
      default: PAYMENT_STATUS.CREATED,
    },
    verifiedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

paymentSchema.index({ razorpayOrderId: 1 });
// NOT `sparse: true`: sparse indexes still index an explicitly-stored
// `null` (they only skip documents where the field is entirely absent), and
// every Payment is created with `razorpayPaymentId: null` by default (order
// creation, before the buyer has actually paid) — a sparse unique index
// therefore rejects the SECOND such row ever inserted anywhere in the whole
// DB with E11000, i.e. the second payment/order created for ANY tenant
// fails. Identical bug already found and fixed on Subscription.js
// (razorpayOrderId) — see that model's comment. A partial index scoped to
// actual string values has the same "one payment per razorpayPaymentId"
// guarantee once billing-razorpay sets a real payment id on verification,
// without the null-collision bug. See tests/billing.integration.test.js for
// a live-DB regression test (two Payments created, no E11000).
paymentSchema.index(
  { razorpayPaymentId: 1 },
  { unique: true, partialFilterExpression: { razorpayPaymentId: { $type: 'string' } } }
);

module.exports = mongoose.models.Payment || mongoose.model('Payment', paymentSchema);
