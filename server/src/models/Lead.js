const mongoose = require('mongoose');
const { LEAD_STATUS } = require('../utils/constants');

const leadSchema = new mongoose.Schema(
  {
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true, default: null },
    phone: { type: String, trim: true, default: null },
    company: { type: String, trim: true, default: null },
    source: { type: String, trim: true, default: null },
    status: { type: String, enum: Object.values(LEAD_STATUS), default: LEAD_STATUS.NEW },
    // Must belong to the same tenant as the lead — enforced at write time
    // by the `leads` agent's handler, not by this schema (Mongoose refs
    // don't cross-validate tenant membership).
    assignedUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

leadSchema.index({ tenantId: 1, createdAt: -1 });
leadSchema.index({ tenantId: 1, status: 1 });
leadSchema.index({ tenantId: 1, assignedUserId: 1 });

module.exports = mongoose.models.Lead || mongoose.model('Lead', leadSchema);
