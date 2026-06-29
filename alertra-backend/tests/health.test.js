const request = require('supertest');
const app = require('../src/index');

describe('GET /health', () => {
  test('returns ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.app).toBe('Alertra API');
  });
});

describe('auth validation', () => {
  test('register requires fields', async () => {
    const res = await request(app).post('/auth/register').send({ email: 'x@y.com' });
    expect(res.status).toBe(400);
  });
  test('login rejects missing creds', async () => {
    const res = await request(app).post('/auth/login').send({});
    expect(res.status).toBe(400);
  });
});
