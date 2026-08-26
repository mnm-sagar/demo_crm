/**
 * MongoDB connection (CLAUDE.md §1, docs/ARCHITECTURE.md §10 risk #1).
 *
 * connectDB() always attempts a connection and rejects on failure — it
 * never swallows the error. Callers decide the failure policy:
 *   - server.js: catches the rejection, logs a clean message, and keeps
 *     the HTTP server running (GET /health then reports db.state as
 *     disconnected). This satisfies "no silent hang, no crash with a
 *     leaked stack trace" for a Mongo outage.
 *   - seed.js: lets the rejection propagate — seeding is pointless
 *     without a DB, so it should fail hard.
 *
 * MONGO_URI is expected to point at a replica set (standalone `mongod`
 * cannot run the multi-document transaction used by
 * auth-rbac's register-company flow) — see ARCHITECTURE.md §8/§10 #1 and
 * the README note that ships with this scaffold.
 */
const mongoose = require('mongoose');
const config = require('./env');

mongoose.connection.on('connected', () => {
  console.log(`[mongo] connected -> ${maskUri(config.MONGO_URI)}`);
});

mongoose.connection.on('error', (err) => {
  console.error(`[mongo] connection error: ${err.message}`);
});

mongoose.connection.on('disconnected', () => {
  console.warn('[mongo] disconnected');
});

function maskUri(uri) {
  try {
    return uri.replace(/\/\/([^:/@]+):([^@]+)@/, '//$1:****@');
  } catch {
    return '[unavailable]';
  }
}

async function connectDB() {
  await mongoose.connect(config.MONGO_URI, {
    serverSelectionTimeoutMS: 5000,
  });
  return mongoose.connection;
}

module.exports = connectDB;
