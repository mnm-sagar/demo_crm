const app = require('./app');
const config = require('./config/env');
const connectDB = require('./config/db');

process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled promise rejection:', reason instanceof Error ? reason.message : reason);
});

process.on('uncaughtException', (err) => {
  console.error('[server] Uncaught exception:', err.message);
});

async function bootstrap() {
  try {
    await connectDB();
  } catch (err) {
    // Deliberately does not exit the process: the HTTP layer still comes
    // up so /health can report the DB as disconnected, rather than
    // silently hanging or dying with a leaked stack trace. See
    // docs/ARCHITECTURE.md §10 risk #1 for the replica-set requirement.
    console.error(`[server] MongoDB connection failed: ${err.message}`);
    if (config.NODE_ENV === 'development') console.error(err.stack);
    console.error('[server] Continuing to serve HTTP requests; DB-dependent routes will fail until MongoDB is reachable. Check MONGO_URI.');
  }

  const httpServer = app.listen(config.PORT, () => {
    console.log(`[server] Warrgyizmorsch CRM API listening on port ${config.PORT} (${config.NODE_ENV})`);
  });

  // Unlike a Mongo outage (tolerated above), a failure to bind the HTTP
  // port at all (EADDRINUSE, EACCES, ...) means the process isn't serving
  // anything — exit cleanly with a clear message rather than lingering in
  // a half-started state or relying on the generic uncaughtException
  // handler below.
  httpServer.on('error', (err) => {
    console.error(`[server] Failed to start HTTP server: ${err.message}`);
    process.exit(1);
  });
}

bootstrap();
