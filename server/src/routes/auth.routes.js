const express = require('express');

// Owned by auth-rbac: POST /register-company, /login, /logout, GET /me.
// Intentionally empty here — backend-core adds no business handlers.
const router = express.Router();

module.exports = router;
