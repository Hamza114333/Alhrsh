import { verifyToken } from './auth.js';
import { col } from './db.js';
import { resolveRolePermissions } from './permissions.js';

function parseCookies(header) {
  const out = {};
  if (!header || typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export async function getSessionUser(req) {
  const authHeader = req.headers.authorization || '';
  const queryToken = req.query.token;
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7)
    : queryToken || cookies.alhrsh_session;

  const payload = verifyToken(rawToken);
  if (!payload) return null;

  const user = await col('users').findOne(
    { id: Number(payload.id) },
    { projection: { id: 1, username: 1, full_name: 1, email: 1, role: 1, is_active: 1, token_version: 1, _id: 0 } }
  );
  if (!user || !user.is_active) return null;
  if (payload.tv !== undefined && Number(payload.tv) !== Number(user.token_version ?? 1)) {
    return null;
  }

  return {
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    email: user.email,
    role: user.role,
    is_active: user.is_active,
    permissions: await resolveRolePermissions(null, user.role),
  };
}

export async function requireAuth(req, res, next) {
  try {
    const sessionUser = await getSessionUser(req);
    if (!sessionUser) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    req.user = sessionUser;
    return next();
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Authentication failed' });
  }
}

export function hasPermission(user, perm) {
  if (!user) return false;
  if (user.role === 'Admin') return true;
  return Array.isArray(user.permissions) && user.permissions.includes(perm);
}

export function requirePermission(...perms) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (req.user.role === 'Admin' || perms.some((p) => hasPermission(req.user, p))) {
      return next();
    }
    return res.status(403).json({ error: `Access denied. Required permission: ${perms.join(' or ')}` });
  };
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: `Access denied. Required role: ${roles.join(' or ')}` });
    }
    next();
  };
}

export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
