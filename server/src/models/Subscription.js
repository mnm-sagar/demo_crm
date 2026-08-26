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
subscriptionSchema.index({ razorpayOrderId: 1 }, { unique: true, sparse: true });

module.exports = mongoose.models.Subscription || mongoose.model('Subscription', subscriptionSchema);
