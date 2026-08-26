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
const dns = require('dns');
const mongoose = require('mongoose');
const config = require('./env');

// Some Windows/VPN/corporate network setups report a broken loopback
// resolver (dns.getServers() === ['127.0.0.1']) to Node's c-ares stack even
// though the OS's own resolver works fine (e.g. nslookup succeeds). This
// breaks the DNS SRV lookup `mongodb+srv://` URIs depend on with
// `querySrv ECONNREFUSED`, even though the network itself is fine. Detected
// and reproduced on this project's dev machine. Rather than bake a
// permanent override into every environment, only fall back to public
// resolvers, and only once, if the first connection attempt fails with a
// DNS-shaped error.
function isDnsLookupError(err) {
  return Boolean(
    err &&
      (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN') &&
      /querysrv|querySrv|getaddrinfo|dns/i.test(String(err.message || err))
  );
}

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
  try {
    await mongoose.connect(config.MONGO_URI, {
      serverSelectionTimeoutMS: 5000,
    });
  } catch (err) {
    if (!isDnsLookupError(err)) throw err;
    console.warn(
      '[mongo] initial connection failed with a DNS-shaped error ' +
        `(${err.code}); retrying once with public DNS resolvers (1.1.1.1, 8.8.8.8) ` +
        'as a fallback for broken local resolver configs.'
    );
    dns.setServers(['1.1.1.1', '8.8.8.8']);
    await mongoose.connect(config.MONGO_URI, {
      serverSelectionTimeoutMS: 5000,
    });
  }
  return mongoose.connection;
}

module.exports = connectDB;
