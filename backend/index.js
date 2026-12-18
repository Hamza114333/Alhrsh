import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { seedIfEmpty } from './db.js';
import { restoreFromMongo, scheduleMongoAutoSync } from './mongoSync.js';
import authRoutes from './routes/authRoutes.js';
import catalogRoutes from './routes/catalogRoutes.js';
import priceListRoutes from './routes/priceListRoutes.js';
import customerRoutes from './routes/customerRoutes.js';
import billingRoutes from './routes/billingRoutes.js';
import comparisonRoutes from './routes/comparisonRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import loyaltyRoutes from './routes/loyaltyRoutes.js';
import plumberPortalRoutes from './routes/plumberPortalRoutes.js';

const __filename = import.meta.url
  ? fileURLToPath(import.meta.url)
  : path.resolve(process.cwd(), 'backend', 'index.js');
const __dirname = path.dirname(__filename);

seedIfEmpty();

const isServerlessRuntime = Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT);
let serverlessMongoBootPromise = null;
function ensureServerlessMongoBootstrap() {
  if (!isServerlessRuntime || !process.env.MONGODB_URI) return Promise.resolve();
  if (!serverlessMongoBootPromise) {
    serverlessMongoBootPromise = restoreFromMongo(null).catch((err) => {
      console.warn('Serverless MongoDB initial restore skipped:', err.message);
    });
  }
  return serverlessMongoBootPromise;
}

export const app = express();
const PORT = Number(process.env.PORT || 3001);

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

const allowedOrigins = (process.env.FRONTEND_ORIGIN || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '15mb' }));

// Trigger debounced MongoDB cloud sync after mutating API operations (when Auto-Sync is enabled)
app.use('/api', async (req, res, next) => {
  await ensureServerlessMongoBootstrap();
  if (['POST', 'PUT', 'DELETE'].includes(req.method) && !req.path.startsWith('/admin/mongodb') && !req.path.startsWith('/auth/login')) {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        scheduleMongoAutoSync();
      }
    });
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, system: 'ALHRSH Billing & Quotation System', time: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/pricelists', priceListRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/comparisons', comparisonRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/loyalty', loyaltyRoutes);
app.use('/api/plumber', plumberPortalRoutes);

// Serve built React frontend locally when frontend/dist exists
const distCandidates = [
  path.join(__dirname, '..', 'frontend', 'dist'),
  path.join(__dirname, 'dist'),
];
const distDir = distCandidates.find((d) => fs.existsSync(d));
if (distDir) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.json({ ok: true, service: 'ALHRSH Backend API', health: '/api/health' });
  });
}

app.use((err, _req, res, _next) => {
  console.error('API Error:', err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

export function startServer(port = PORT) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: typeof addr === 'object' && addr ? addr.port : port });
    });
    server.on('error', reject);
  });
}

if (import.meta.url && process.argv[1] === __filename) {
  app.listen(PORT, () => {
    console.log(`ALHRSH Billing & Quotation System API running at http://localhost:${PORT}`);
  });
}
