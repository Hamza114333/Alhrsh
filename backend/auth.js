import './env.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = import.meta.url
  ? fileURLToPath(import.meta.url)
  : path.resolve(process.cwd(), 'backend', 'auth.js');
const __dirname = path.dirname(__filename);

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

function resolveTokenSecret() {
  if (process.env.ALHRSH_SECRET && process.env.ALHRSH_SECRET.trim().length >= 16) {
    return process.env.ALHRSH_SECRET.trim();
  }
  const isServerlessRuntime = Boolean(process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT);
  const dataDir = process.env.ALHRSH_DATA_DIR
    ? path.join(process.env.ALHRSH_DATA_DIR, 'data')
    : isServerlessRuntime
      ? '/tmp/alhrsh/data'
      : path.join(__dirname, 'data');
  const secretFile = path.join(dataDir, '.auth_secret');
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    // Ephemeral fallback if filesystem is read-only without ALHRSH_SECRET env var
    return crypto.randomBytes(48).toString('hex');
  }
}

const TOKEN_SECRET = resolveTokenSecret();

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto
    .scryptSync(String(password), salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P })
    .toString('hex');
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${hash}`;
}

export function needsRehash(storedHash) {
  return typeof storedHash === 'string' && !storedHash.startsWith(`scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$`);
}

export function verifyPassword(password, storedHash) {
  if (!password || !storedHash || typeof storedHash !== 'string') return false;
  try {
    if (storedHash.startsWith('scrypt$')) {
      const parts = storedHash.split('$');
      if (parts.length !== 6) return false;
      const [, nStr, rStr, pStr, salt, originalHash] = parts;
      const N = Number(nStr);
      const r = Number(rStr);
      const p = Number(pStr);
      if (!salt || !originalHash || !Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
        return false;
      }
      const derived = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN, { N, r, p });
      const origBuf = Buffer.from(originalHash, 'hex');
      if (derived.length !== origBuf.length) return false;
      return crypto.timingSafeEqual(derived, origBuf);
    }

    if (storedHash.includes(':')) {
      const [salt, originalHash] = storedHash.split(':');
      if (!salt || !originalHash) return false;
      const derived = crypto.scryptSync(String(password), salt, 64);
      const origBuf = Buffer.from(originalHash, 'hex');
      if (derived.length !== origBuf.length) return false;
      return crypto.timingSafeEqual(derived, origBuf);
    }
    return false;
  } catch {
    return false;
  }
}

export function createToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({
      ...payload,
      iss: 'alhrsh-api',
      jti: crypto.randomBytes(16).toString('hex'),
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7, // 7 days
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(`${header}.${body}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (decoded.iss !== 'alhrsh-api') return null;
    if (decoded.exp && decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}
