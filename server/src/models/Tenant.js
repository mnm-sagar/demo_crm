const mongoose = require('mongoose');
const { TENANT_STATUS } = require('../utils/constants');

const tenantSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    // Not `required` at the schema level: register-company creates the
    // Tenant first, then the owner User, then patches ownerId — see
    // docs/ARCHITECTURE.md §3. auth-rbac must set this before the
    // registration transaction commits.
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    isActive: { type: Boolean, default: true },
    // PENDING_PAYMENT -> ACTIVE (CLAUDE.md §7); SUSPENDED reserved for
    // Super Admin deactivation.
    status: {
      type: String,
      enum: Object.values(TENANT_STATUS),
      default: TENANT_STATUS.PENDING_PAYMENT,
    },
  },
  { timestamps: true }
);

// One owner per tenant; sparse because ownerId is briefly null during
// registration.
tenantSchema.index({ ownerId: 1 }, { unique: true, sparse: true });

module.exports = mongoose.models.Tenant || mongoose.model('Tenant', tenantSchema);
