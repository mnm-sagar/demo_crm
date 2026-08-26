const express = require('express');

const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { authRateLimiter } = require('../middleware/rateLimiter');
const { registerCompanySchema, loginSchema } = require('../validators/auth.validator');
const authController = require('../controllers/auth.controller');

// Owned by auth-rbac: POST /register-company, /login, /logout, GET /me.
const router = express.Router();

// Brute-force / abuse protection (docs/ARCHITECTURE.md §8 Ambiguities
// Resolved #11) — applies to every route in this router.
router.use(authRateLimiter);

router.post('/register-company', validate(registerCompanySchema), authController.registerCompany);
router.post('/login', validate(loginSchema), authController.login);
router.post('/logout', ...authenticate, authController.logout);
router.get('/me', ...authenticate, authController.me);

module.exports = router;
