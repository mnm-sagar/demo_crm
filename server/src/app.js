const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');

const config = require('./config/env');
const healthRoutes = require('./routes/health.routes');
const apiRoutes = require('./routes');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');

/**
 * Builds and returns the Express app. Deliberately has NO side effects
 * (no Mongo connection, no app.listen) so it can be imported directly by
 * tests (see tests/health.test.js) without needing a live DB or a bound
 * port. server.js is the process entrypoint that adds those.
 */
const app = express();

app.use(helmet());
app.use(
  cors({
    origin: config.CLIENT_URL,
    credentials: true,
  })
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

if (config.NODE_ENV !== 'test') {
  app.use(morgan(config.NODE_ENV === 'development' ? 'dev' : 'combined'));
}

// Unauthenticated infra check — kept outside /api on purpose.
app.use('/health', healthRoutes);

// All business routes (currently empty stubs — see routes/index.js).
app.use('/api', apiRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
