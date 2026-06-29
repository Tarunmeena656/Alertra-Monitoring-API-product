const { evaluateAssertions, getJsonPath } = require('../src/services/monitor');

describe('getJsonPath', () => {
  const obj = { data: { status: 'ok', items: [{ id: 1 }, { id: 2 }] } };
  test('reads nested key', () => expect(getJsonPath(obj, 'data.status')).toBe('ok'));
  test('reads array index', () => expect(getJsonPath(obj, 'data.items.1.id')).toBe(2));
  test('missing path -> undefined', () => expect(getJsonPath(obj, 'data.nope.x')).toBeUndefined());
});

describe('evaluateAssertions', () => {
  test('passes with no assertions', () => {
    expect(evaluateAssertions({}, { status: 200, data: {} })).toBeNull();
  });
  test('expected_status mismatch fails', () => {
    expect(evaluateAssertions({ expected_status: 200 }, { status: 201, data: {} }))
      .toMatch(/Expected status 200/);
  });
  test('expected_status match passes', () => {
    expect(evaluateAssertions({ expected_status: 200 }, { status: 200, data: {} })).toBeNull();
  });
  test('assert_contains on object body', () => {
    expect(evaluateAssertions({ assert_contains: 'ok' }, { status: 200, data: { s: 'ok' } })).toBeNull();
    expect(evaluateAssertions({ assert_contains: 'missing' }, { status: 200, data: { s: 'ok' } }))
      .toMatch(/did not contain/);
  });
  test('assert_contains on string body', () => {
    expect(evaluateAssertions({ assert_contains: 'hello' }, { status: 200, data: 'hello world' })).toBeNull();
  });
  test('json path equals', () => {
    const ep = { assert_json_path: 'data.status', assert_json_equals: 'ok' };
    expect(evaluateAssertions(ep, { status: 200, data: { data: { status: 'ok' } } })).toBeNull();
    expect(evaluateAssertions(ep, { status: 200, data: { data: { status: 'down' } } }))
      .toMatch(/expected "ok"/);
  });
});
