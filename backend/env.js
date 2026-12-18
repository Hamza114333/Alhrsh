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

export function isPlaceholderMongoUri(uri) {
  const s = String(uri || '').trim();
  if (!s) return true;
  if (/<[^>]+>/.test(s) || /cluster0\.xxxxx\.mongodb\.net/i.test(s)) return true;
  return false;
}

export function normalizeMongoUri(uri) {
  const s = String(uri || '').trim();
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
  const raw = (process.env.MONGODB_URI || '').trim();
  if (!raw || isPlaceholderMongoUri(raw)) return '';
  return normalizeMongoUri(raw);
}
