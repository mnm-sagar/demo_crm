const express = require('express');

// Owned by billing-razorpay (plan CRUD) and multitenancy-security/auth-rbac
// (tenant management): requireRole('SUPER_ADMIN') on every handler here.
// Structurally separate from tenant routers so a tenant-scoped filter can
// never accidentally apply to these (docs/ARCHITECTURE.md §5 rule 6).
const router = express.Router();

module.exports = router;
