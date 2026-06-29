// src/utils/safeUrl.js
// SSRF protection: validate that a monitor target is a public HTTP(S) URL and
// does not resolve to a private/internal/loopback/metadata address.
const dns = require('dns').promises;

// Set ALLOW_PRIVATE_TARGETS=true to permit localhost/private IPs (local dev only).
const ALLOW_PRIVATE = process.env.ALLOW_PRIVATE_TARGETS === 'true';

function ipv4ToInt(ip) {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some(n => Number.isNaN(n) || n < 0 || n > 255)) return null;
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}

function inRange(ipInt, cidrBase, bits) {
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipInt & mask) === (ipv4ToInt(cidrBase) & mask);
}

// Returns true if an IP string is private/reserved/internal.
function isPrivateIp(ip) {
  // strip IPv4-mapped IPv6 prefix
  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  const asInt = ipv4ToInt(v4);
  if (asInt !== null) {
    return (
      inRange(asInt, '10.0.0.0', 8) ||
      inRange(asInt, '172.16.0.0', 12) ||
      inRange(asInt, '192.168.0.0', 16) ||
      inRange(asInt, '127.0.0.0', 8) ||      // loopback
      inRange(asInt, '169.254.0.0', 16) ||   // link-local (incl. 169.254.169.254 metadata)
      inRange(asInt, '100.64.0.0', 10) ||    // CGNAT
      inRange(asInt, '0.0.0.0', 8)
    );
  }
  // IPv6
  const lc = ip.toLowerCase();
  if (lc === '::1' || lc === '::') return true;               // loopback / unspecified
  if (lc.startsWith('fc') || lc.startsWith('fd')) return true; // unique-local fc00::/7
  if (lc.startsWith('fe80')) return true;                      // link-local
  return false;
}

// Throws an Error with a user-friendly message if the URL is not allowed.
async function assertSafeUrl(rawUrl) {
  let u;
  try { u = new URL(rawUrl); }
  catch { throw new Error('Invalid URL format'); }

  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('Only http and https URLs can be monitored');
  }

  if (ALLOW_PRIVATE) return; // dev override

  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) {
    throw new Error('Cannot monitor internal/localhost addresses');
  }

  // Resolve and check every address the host points to.
  let addrs;
  try {
    addrs = await dns.lookup(host, { all: true });
  } catch {
    throw new Error('Could not resolve host — check the URL');
  }
  for (const { address } of addrs) {
    if (isPrivateIp(address)) {
      throw new Error('Refusing to monitor an internal/private address');
    }
  }
}

module.exports = { assertSafeUrl, isPrivateIp };
