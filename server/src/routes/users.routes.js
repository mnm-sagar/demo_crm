const express = require('express');

// Owned by auth-rbac/multitenancy-security: tenant-scoped user management,
// gated by requireFeature('USER_MANAGEMENT').
const router = express.Router();

module.exports = router;
