import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const serverless = require('../../backend/node_modules/serverless-http');

if (!process.env.ALHRSH_DATA_DIR && (process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME)) {
  process.env.ALHRSH_DATA_DIR = '/tmp/alhrsh';
}

let cachedHandler = null;

async function getHandler() {
  if (cachedHandler) return cachedHandler;
  const { app } = await import('../../backend/index.js');
  cachedHandler = serverless(app);
  return cachedHandler;
}

export async function handler(event, context) {
  if (event && typeof event.path === 'string' && event.path.startsWith('/.netlify/functions/api')) {
    event.path = '/api' + event.path.slice('/.netlify/functions/api'.length);
  }
  if (event && typeof event.rawPath === 'string' && event.rawPath.startsWith('/.netlify/functions/api')) {
    event.rawPath = '/api' + event.rawPath.slice('/.netlify/functions/api'.length);
  }
  const fn = await getHandler();
  return fn(event, context);
}
