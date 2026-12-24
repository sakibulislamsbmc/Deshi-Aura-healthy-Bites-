/**
 * Browser Web Crypto PBKDF2-SHA256 helper matching Node's crypto.pbkdf2Sync
 * so partner passwords/PINs and 3x3 pattern locks are never stored in plaintext.
 */

const ITERATIONS = 100000;
const KEY_BITS = 256;

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function createRandomSaltHex(byteLength = 16): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

export async function hashSecretWithSalt(secret: string, saltHex: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );
  const saltBytes = hexToBytes(saltHex);
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    KEY_BITS,
  );
  return bytesToHex(new Uint8Array(derived));
}

export async function verifySecret(
  secret: string,
  saltHex: string,
  expectedHashHex: string,
): Promise<boolean> {
  if (!secret || !saltHex || !expectedHashHex) return false;
  const computed = await hashSecretWithSalt(secret, saltHex);
  if (computed.length !== expectedHashHex.length) return false;
  // Constant-time string comparison
  let diff = 0;
  for (let i = 0; i < computed.length; i += 1) {
    diff |= computed.charCodeAt(i) ^ expectedHashHex.charCodeAt(i);
  }
  return diff === 0;
}

export function formatPatternSecret(nodes: number[]): string {
  return `pattern:${nodes.join('-')}`;
}
