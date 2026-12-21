import '../backend/env.js';
import { app } from '../backend/index.js';

export default async function handler(req, res) {
  if (req.url === '/api/index.mjs' || req.url === '/api/index') {
    req.url = '/api/health';
  }

  await new Promise((resolve, reject) => {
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
