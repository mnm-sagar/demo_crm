/**
 * Runs before every test file (see package.json "jest.setupFiles"). Makes
 * the test suite self-contained: it never depends on a real server/.env
 * existing, so a fresh clone can run `npm test` immediately.
 */
process.env.NODE_ENV = 'test';
process.env.MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/warrgyizmorsch_test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-secret-do-not-use-in-prod';
process.env.JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '15m';
process.env.CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';
process.env.PORT = process.env.PORT || '5000';
