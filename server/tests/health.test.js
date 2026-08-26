const request = require('supertest');
const app = require('../src/app');

describe('GET /health', () => {
  it('returns the success envelope with a db state, with no DB connection required', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveProperty('status', 'ok');
    expect(res.body.data).toHaveProperty('db');
    expect(res.body.data.db).toHaveProperty('state');
    expect(res.body.data.db).toHaveProperty('readyState');
  });
});

describe('unmatched routes', () => {
  it('returns the 404 error envelope', async () => {
    const res = await request(app).get('/api/definitely-not-a-real-route');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, code: 'NOT_FOUND' });
    expect(typeof res.body.message).toBe('string');
  });
});
