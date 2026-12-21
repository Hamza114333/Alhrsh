import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = import.meta.url
  ? fileURLToPath(import.meta.url)
  : path.resolve(process.cwd(), 'backend', 'env.js');
const __dirname = path.dirname(__filename);

const candidateEnvFiles = [
  path.resolve(__dirname, '..', '.env'),
  path.resolve(__dirname, '.env'),
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), 'backend', '.env'),
];

const loadedEnvFiles = new Set();
for (const envPath of candidateEnvFiles) {
  if (loadedEnvFiles.has(envPath)) continue;
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false, quiet: true });
    loadedEnvFiles.add(envPath);
  }
}

export function cleanRawMongoUri(uri) {
  let s = String(uri || '').trim();
  if (/^MONGODB_URI\s*=\s*/i.test(s)) {
    s = s.replace(/^MONGODB_URI\s*=\s*/i, '').trim();
  }
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

export function isPlaceholderMongoUri(uri) {
  const s = cleanRawMongoUri(uri);
  if (!s) return true;
  if (/<[^>]+>/.test(s) || /cluster0\.xxxxx\.mongodb\.net/i.test(s)) return true;
  if (!/^mongodb(\+srv)?:\/\//i.test(s)) return true;
  return false;
}

export function getMongoEnvStatus() {
  const s = cleanRawMongoUri(process.env.MONGODB_URI || '');
  if (!s) return 'missing';
  if (/cluster0\.xxxxx\.mongodb\.net/i.test(s)) return 'placeholder_host';
  if (/<[^>]+>/.test(s)) return 'unreplaced_brackets';
  if (!/^mongodb(\+srv)?:\/\//i.test(s)) return 'invalid_scheme';
  return 'ok';
}

export function normalizeMongoUri(uri) {
  const s = cleanRawMongoUri(uri);
  if (!s) return '';
  const m = s.match(/^(mongodb(?:\+srv)?:\/\/)([^:/?]+):(.+)@([^@/?]+.*)$/i);
  if (!m) return s;
  const [, proto, user, rawPass, hostAndRest] = m;
  let encodedPass = rawPass;
  try {
    // Only encode if rawPass isn't already safely percent-encoded or contains reserved chars like '@'
    const decoded = decodeURIComponent(rawPass);
    if (decoded === rawPass || /[@:/?#[\]]/.test(rawPass)) {
      encodedPass = encodeURIComponent(decoded === rawPass ? rawPass : decoded);
    }
  } catch {
    encodedPass = encodeURIComponent(rawPass);
  }
  return `${proto}${user}:${encodedPass}@${hostAndRest}`;
}

export function getEnvMongoUri() {
  const raw = cleanRawMongoUri(process.env.MONGODB_URI || '');
  if (!raw || isPlaceholderMongoUri(raw)) return '';
  return normalizeMongoUri(raw);
}
