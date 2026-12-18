import { verifyToken } from './auth.js';
import { getDb } from './db.js';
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

export function getSessionUser(req) {
  const authHeader = req.headers.authorization || '';
  const queryToken = req.query.token;
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7)
    : queryToken || cookies.alhrsh_session;

  const payload = verifyToken(rawToken);
  if (!payload) return null;

  const db = getDb();
  const user = db.prepare('SELECT id, username, full_name, email, role, is_active, token_version FROM users WHERE id = ?').get(payload.id);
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
    permissions: resolveRolePermissions(db, user.role),
  };
}

export function requireAuth(req, res, next) {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  req.user = sessionUser;
  next();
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
