import './env.js';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getEnvMongoUri } from './env.js';
import { ensureDbReady } from './db.js';
import { bootstrapMongoState, refreshFromMongoIfStaleOnServerless, scheduleMongoAutoSync } from './mongoSync.js';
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
import supplierAccountRoutes from './routes/supplierAccountRoutes.js';
import mongodbRoutes from './routes/mongodbRoutes.js';

const __filename = import.meta.url
  ? fileURLToPath(import.meta.url)
  : path.resolve(process.cwd(), 'backend', 'index.js');
const __dirname = path.dirname(__filename);

let bootPromise = null;
export async function ensureAppReady() {
  if (!bootPromise) {
    bootPromise = (async () => {
      await ensureDbReady();
      if (getEnvMongoUri()) {
        try {
          await bootstrapMongoState();
        } catch (err) {
          console.warn('MongoDB initial bootstrap skipped:', err.message);
        }
      }
    })().catch((err) => {
      bootPromise = null;
      throw err;
    });
  }
  return bootPromise;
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
  cors((req, callback) => {
    const origin = req.headers.origin;
    if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
      return callback(null, { origin: true, credentials: true });
    }
    try {
      const originUrl = new URL(origin);
      const reqHost = req.headers['x-forwarded-host'] || req.headers.host;
      if (reqHost && originUrl.host === String(reqHost).split(',')[0].trim()) {
        return callback(null, { origin: true, credentials: true });
      }
      if (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(originUrl.host)) {
        return callback(null, { origin: true, credentials: true });
      }
    } catch {
      // ignore invalid origin URL
    }
    return callback(new Error(`Origin ${origin} not allowed by CORS`));
  })
);
app.use(express.json({ limit: '15mb' }));

// Fast-path health check and unauthenticated session probe before DB initialization
app.get('/api/health', (_req, res) => {
  try {
    return res.status(200).json({
      ok: true,
      system: 'ALHRSH Billing & Quotation System',
      storage: getEnvMongoUri() ? 'mongodb' : 'local_fallback',
      time: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Health check failed' });
  } finally {
    if (!res.headersSent) {
      res.setHeader('X-API-Handled', '1');
    }
  }
});

app.get('/api/auth/session', (req, res, next) => {
  try {
    const cookieHeader = String(req.headers.cookie || '');
    const authHeader = String(req.headers.authorization || '');
    const hasCookie = /(?:^|;\s*)alhrsh_session=/.test(cookieHeader);
    const hasBearer = authHeader.startsWith('Bearer ') && authHeader.length > 10;
    if (!hasCookie && !hasBearer) {
      return res.status(200).json({ authenticated: false, user: null });
    }
    return next();
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Session probe failed' });
  } finally {
    // Session probe completed
  }
});

// Ensure database engine + MongoDB Atlas state are ready, and flush dirty collections after mutations
app.use('/api', async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  try {
    await ensureAppReady();
    await refreshFromMongoIfStaleOnServerless();
  } catch (err) {
    return next(err);
  }
  if (
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
    !req.path.startsWith('/admin/mongodb') &&
    !req.path.startsWith('/mongodb')
  ) {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        scheduleMongoAutoSync();
      }
    });
  }
  next();
});

app.use('/api/auth', authRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/pricelists', priceListRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/comparisons', comparisonRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/mongodb', mongodbRoutes);
app.use('/api/loyalty', loyaltyRoutes);
app.use('/api/plumber', plumberPortalRoutes);
app.use('/api/suppliers', supplierAccountRoutes);

// Serve built React frontend locally when frontend/dist exists
const distCandidates = [
  path.join(__dirname, '..', 'frontend', 'dist'),
  path.join(__dirname, 'dist'),
];
const distDir = distCandidates.find((d) => fs.existsSync(d));
if (distDir) {
  app.use(
    express.static(distDir, {
      setHeaders: (res, filePath) => {
        if (path.basename(filePath) === 'index.html') {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        }
      },
    })
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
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

export async function startServer(port = PORT) {
  await ensureAppReady();
  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: typeof addr === 'object' && addr ? addr.port : port });
    });
    server.on('error', reject);
  });
}

if (import.meta.url && process.argv[1] === __filename) {
  ensureAppReady()
    .then(() => {
      app.listen(PORT, () => {
        console.log(`ALHRSH Billing & Quotation System API running at http://localhost:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to initialize ALHRSH backend:', err);
      process.exit(1);
    });
}
