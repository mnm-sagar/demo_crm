/**
 * Boots a real single-node Mongo replica set in memory (mongodb-memory-server)
 * so register-company's multi-document transaction (docs/ARCHITECTURE.md
 * §10 risk #1) can be exercised against genuine Mongo transaction semantics
 * instead of being mocked out.
 *
 * First run in a fresh environment downloads the mongod binary (~780MB) from
 * the network — if that download or the instance boot fails (offline CI,
 * blocked egress, etc.), `startMemoryDb()` rejects and callers are expected
 * to catch that and skip the DB-dependent tests rather than fail the whole
 * suite. See tests/auth.integration.test.js for the skip pattern.
 */
const mongoose = require('mongoose');

let replSet;

async function startMemoryDb() {
  // Pin a Mongo server version compatible with mongodb-memory-server-core's
  // bundled driver. Left unpinned (or on a fresher default like 8.2.x), the
  // bundled driver's client-handshake metadata is rejected by the server
  // with "Missing required sub-document 'driver'..." (code 183,
  // ClientMetadataMissingField) — verified against this package version.
  // Override via the MONGOMS_VERSION env var if a future package version
  // fixes this and a newer pin is preferred.
  process.env.MONGOMS_VERSION = process.env.MONGOMS_VERSION || '7.0.14';

  // Required lazily so a `require()` of this file never triggers the
  // mongodb-memory-server package to touch the filesystem/network before
  // startMemoryDb() is actually called.
  const { MongoMemoryReplSet } = require('mongodb-memory-server');

  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    // Default launch timeout (10s) is too tight for a cold binary/first
    // boot in some sandboxes; give it real headroom.
    instanceOpts: [{ launchTimeout: 60000 }],
  });
  const uri = replSet.getUri();
  await mongoose.connect(uri);
  return uri;
}

async function stopMemoryDb() {
  await mongoose.disconnect();
  if (replSet) {
    await replSet.stop();
    replSet = null;
  }
}

async function clearCollections() {
  const { collections } = mongoose.connection;
  await Promise.all(Object.values(collections).map((c) => c.deleteMany({})));
}

module.exports = { startMemoryDb, stopMemoryDb, clearCollections };
