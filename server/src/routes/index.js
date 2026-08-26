const express = require('express');

const authRoutes = require('./auth.routes');
const plansRoutes = require('./plans.routes');
const billingRoutes = require('./billing.routes');
const usersRoutes = require('./users.routes');
const leadsRoutes = require('./leads.routes');
const adminRoutes = require('./admin.routes');

// Mounted at /api by app.js. Each sub-router is currently empty (no
// handlers registered) — see docs/ARCHITECTURE.md §6 for the full API map
// and which agent owns each group. Requests to any of these paths
// correctly fall through to the 404 handler until that agent lands.
const router = express.Router();

router.use('/auth', authRoutes);
router.use('/plans', plansRoutes);
router.use('/billing', billingRoutes);
router.use('/users', usersRoutes);
router.use('/leads', leadsRoutes);
router.use('/admin', adminRoutes);

module.exports = router;
