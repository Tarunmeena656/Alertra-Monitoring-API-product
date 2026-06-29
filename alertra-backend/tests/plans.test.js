const { planOf } = require('../src/config/plans');

describe('planOf', () => {
  test('starter limits', () => {
    const p = planOf('starter');
    expect(p.maxEndpoints).toBe(10);
    expect(p.minInterval).toBe(300);
    expect(p.slack).toBe(false);
  });
  test('pro is unlimited + fast + all channels', () => {
    const p = planOf('pro');
    expect(p.maxEndpoints).toBe(Infinity);
    expect(p.minInterval).toBe(30);
    expect(p.slack).toBe(true);
    expect(p.pagerduty).toBe(true);
  });
  test('unknown plan falls back to starter', () => {
    expect(planOf('bogus').maxEndpoints).toBe(10);
  });
});
