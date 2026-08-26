const express = require('express');

// GET / owned by billing-razorpay (public, active plans only for pricing
// page). Admin plan CRUD lives under admin.routes.js.
const router = express.Router();

module.exports = router;
