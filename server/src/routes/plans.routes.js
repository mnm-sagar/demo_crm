const express = require('express');

const plansController = require('../controllers/plans.controller');

/**
 * GET / — public (no auth), active plans only, for the pricing/registration
 * page. Admin plan CRUD lives under admin.routes.js's requireRole(SUPER_ADMIN)
 * guard, not here.
 */
const router = express.Router();

router.get('/', plansController.listPublicPlans);

module.exports = router;
