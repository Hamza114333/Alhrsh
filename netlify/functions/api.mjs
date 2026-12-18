import '../../backend/env.js';
import serverless from 'serverless-http';
import { app, ensureAppReady } from '../../backend/index.js';
import { flushPendingMongoWrites } from '../../backend/mongoSync.js';

const fn = serverless(app);

export async function handler(event, context) {
  await ensureAppReady();
  if (event && typeof event.path === 'string' && event.path.startsWith('/.netlify/functions/api')) {
    event.path = '/api' + event.path.slice('/.netlify/functions/api'.length);
  }
  if (event && typeof event.rawPath === 'string' && event.rawPath.startsWith('/.netlify/functions/api')) {
    event.rawPath = '/api' + event.rawPath.slice('/.netlify/functions/api'.length);
  }
  const response = await fn(event, context);
  try {
    await flushPendingMongoWrites();
  } catch (err) {
    console.warn('Serverless MongoDB write flush warning:', err.message);
  }
  return response;
}
