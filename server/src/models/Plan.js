const mongoose = require('mongoose');
const { FEATURES } = require('../utils/constants');

const planSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    // Rupees (matches CLAUDE.md §1 pricing table, e.g. 499, 1099).
    // billing-razorpay converts to paise when calling the Razorpay Orders
    // API — the server always derives the amount from this field, never
    // from client input (CLAUDE.md §8).
    price: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR' },
    validityDays: { type: Number, required: true, min: 1 },
    features: { type: [String], enum: Object.values(FEATURES), default: [] },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.models.Plan || mongoose.model('Plan', planSchema);
