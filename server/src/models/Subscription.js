const mongoose = require('mongoose');
const { SUBSCRIPTION_STATUS } = require('../utils/constants');

const subscriptionSchema = new mongoose.Schema(
  {
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true },
    planId: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', required: true },
    status: {
      type: String,
      enum: Object.values(SUBSCRIPTION_STATUS),
      default: SUBSCRIPTION_STATUS.PENDING,
    },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    // Idempotency key for payment verification (docs/ARCHITECTURE.md §2/§4).
    razorpayOrderId: { type: String, default: null },
    razorpayPaymentId: { type: String, default: null },
  },
  { timestamps: true }
);

subscriptionSchema.index({ tenantId: 1, status: 1 });
// NOT `sparse: true`: sparse indexes still index an explicitly-stored
// `null` (they only skip documents where the field is entirely absent),
// and every Subscription is created with `razorpayOrderId: null` by
// default (register-company, before an order exists) — a sparse unique
// index therefore rejects the SECOND such row ever inserted anywhere in
// the whole DB with E11000, i.e. the second tenant registration always
// fails. Found live while verifying cross-tenant isolation (two tenants
// are required to prove isolation at all) — see multitenancy-security's
// final report. A partial index scoped to actual string values has the
// same idempotency-key guarantee once billing-razorpay sets a real order
// id, without that null-collision bug.
subscriptionSchema.index(
  { razorpayOrderId: 1 },
  { unique: true, partialFilterExpression: { razorpayOrderId: { $type: 'string' } } }
);

module.exports = mongoose.models.Subscription || mongoose.model('Subscription', subscriptionSchema);
