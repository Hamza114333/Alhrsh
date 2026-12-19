import '../env.js';
import { app } from '../index.js';
import { peekDirtyTables } from '../db.js';
import { flushPendingMongoWrites, SYNC_TABLE_SET } from '../mongoSync.js';

export default async function handler(req, res) {
  if (req.url === '/api/index.mjs' || req.url === '/api/index') {
    req.url = '/api/health';
  }

  await new Promise((resolve, reject) => {
    const origEnd = res.end.bind(res);
    let flushing = false;
    let ended = false;

    res.end = (...args) => {
      if (ended) return origEnd(...args);
      if (flushing) return res;
      const hasDirty = peekDirtyTables().some((t) => SYNC_TABLE_SET.has(t));
      if (!hasDirty) {
        ended = true;
        return origEnd(...args);
      }
      flushing = true;
      flushPendingMongoWrites()
        .catch((err) => {
          console.warn('Vercel MongoDB write flush warning:', err?.message || err);
        })
        .finally(() => {
          ended = true;
          origEnd(...args);
        });
      return res;
    };

    res.once('finish', resolve);
    res.once('close', resolve);
    res.once('error', reject);

    try {
      app(req, res);
    } catch (err) {
      reject(err);
    }
  });
}
