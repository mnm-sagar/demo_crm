const express = require('express');
const request = require('supertest');

const validate = require('../src/middleware/validate');
const errorHandler = require('../src/middleware/errorHandler');
const { sendSuccess } = require('../src/utils/apiResponse');
const { exampleBodySchema } = require('../src/validators/example.validator');

/**
 * Demonstrates the validate(schema) factory end-to-end so later agents
 * have a concrete, tested usage example beyond the inline JSDoc.
 */
function buildTestApp() {
  const app = express();
  app.use(express.json());
  app.post('/example', validate(exampleBodySchema), (req, res) => {
    sendSuccess(res, { data: { received: req.body.name } });
  });
  app.use(errorHandler);
  return app;
}

describe('validate() middleware factory', () => {
  it('passes valid input through and normalizes req.body', async () => {
    const res = await request(buildTestApp()).post('/example').send({ name: 'Ada' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { received: 'Ada' } });
  });

  it('rejects invalid input with the 422 VALIDATION_ERROR envelope', async () => {
    const res = await request(buildTestApp()).post('/example').send({ name: '' });
    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });
});
