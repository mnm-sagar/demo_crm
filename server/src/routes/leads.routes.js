const express = require('express');

// Owned by the leads agent: CRUD/search/filter/pagination/assignment/
// status, gated by requireFeature('LEAD_MANAGEMENT').
const router = express.Router();

module.exports = router;
