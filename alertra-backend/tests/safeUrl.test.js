const { isPrivateIp, assertSafeUrl } = require('../src/utils/safeUrl');

describe('isPrivateIp', () => {
  test.each([
    ['127.0.0.1', true],
    ['10.1.2.3', true],
    ['172.16.5.4', true],
    ['192.168.0.1', true],
    ['169.254.169.254', true], // cloud metadata
    ['::1', true],
    ['fe80::1', true],
    ['fd00::1', true],
    ['8.8.8.8', false],
    ['1.1.1.1', false],
    ['140.82.121.4', false], // github
  ])('%s -> private=%s', (ip, expected) => {
    expect(isPrivateIp(ip)).toBe(expected);
  });
});

describe('assertSafeUrl', () => {
  test('rejects non-http protocols', async () => {
    await expect(assertSafeUrl('ftp://example.com')).rejects.toThrow(/http and https/);
  });
  test('rejects invalid URL', async () => {
    await expect(assertSafeUrl('not a url')).rejects.toThrow(/Invalid URL/);
  });
  test('rejects localhost', async () => {
    await expect(assertSafeUrl('http://localhost:4000')).rejects.toThrow(/internal|localhost/i);
  });
  test('allows a public https URL', async () => {
    await expect(assertSafeUrl('https://api.github.com')).resolves.toBeUndefined();
  });
});
