const mongoose = require('mongoose');
const { sendSuccess } = require('../utils/apiResponse');

const READY_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

/**
 * GET /health — unauthenticated. Reports process liveness plus the current
 * Mongo connection state; it does not require an active DB connection to
 * respond (a disconnected DB is still a meaningful, reportable state, not
 * an API failure).
 */
function getHealth(req, res) {
  const readyState = mongoose.connection.readyState;
  sendSuccess(res, {
    data: {
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      db: {
        state: READY_STATES[readyState] || 'unknown',
        readyState,
      },
    },
  });
}

module.exports = { getHealth };
