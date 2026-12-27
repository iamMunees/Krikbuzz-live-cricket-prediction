import request from 'supertest';
import { createApp } from '../../src/app';

describe('Health endpoint and Global Error Handler (Stage 1 Tests 3 & 4 + 500)', () => {
  const app = createApp({
    enableHttpLogger: false,
    mountBeforeErrorHandlers: (expressApp) => {
      expressApp.get('/api/test-error', () => {
        throw new Error('Simulated unexpected failure');
      });
    },
  });

  it('GET /api/health returns 200 {"status":"ok"}', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('GET /api/v1/health returns 200 {"status":"ok"}', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /abcd returns 404 from global error handler', async () => {
    const res = await request(app).get('/abcd');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      success: false,
      code: 'ERR_NOT_FOUND',
    });
    expect(res.body.requestId).toBeDefined();
  });

  it('returns 400 on malformed JSON body', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"brokenJson"');

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      success: false,
      code: 'ERR_BAD_REQUEST',
    });
  });

  it('returns 500 without leaking raw stack trace on unexpected error', async () => {
    const res = await request(app).get('/api/test-error');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      success: false,
      code: 'ERR_INTERNAL_SERVER',
      message: 'Internal server error',
      requestId: expect.any(String),
    });
  });
});
