import { getDb, logAudit } from '../db.js';
import { createToken, hashPassword, needsRehash, verifyPassword } from '../auth.js';
import { getSessionUser } from '../middleware.js';
import { AVAILABLE_PERMISSIONS, normalizePermissions, resolveRolePermissions } from '../permissions.js';

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_FAILURES = 6;
const loginAttempts = new Map();

function getRateLimitKey(req, identifier) {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  return `${ip}::${String(identifier || '').toLowerCase()}`;
}

function checkLoginRateLimit(key) {
  const rec = loginAttempts.get(key);
  if (!rec) return null;
  const now = Date.now();
  if (now - rec.firstAttemptAt > LOGIN_WINDOW_MS) {
    loginAttempts.delete(key);
    return null;
  }
  if (rec.failures >= MAX_LOGIN_FAILURES) {
    const minsLeft = Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (now - rec.firstAttemptAt)) / 60000));
    return `Too many failed login attempts. Try again in ${minsLeft} minute(s).`;
  }
  return null;
}

function recordLoginFailure(key) {
  const now = Date.now();
  const rec = loginAttempts.get(key);
  if (!rec || now - rec.firstAttemptAt > LOGIN_WINDOW_MS) {
    loginAttempts.set(key, { failures: 1, firstAttemptAt: now });
  } else {
    rec.failures += 1;
  }
}

function setSessionCookie(req, res, token) {
  const isHttps = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
  res.cookie('alhrsh_session', token, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function clearSessionCookie(req, res) {
  const isHttps = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
  res.clearCookie('alhrsh_session', {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/',
  });
}

export function login(req, res) {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Username / Plumber ID and password are required' });
    }
    const db = getDb();
    const identifier = String(username).trim();
    const rateKey = getRateLimitKey(req, identifier);
    const blockedMsg = checkLoginRateLimit(rateKey);
    if (blockedMsg) {
      return res.status(429).json({ error: blockedMsg });
    }

    let user = db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)').get(identifier);
    if (!user) {
      user = db
        .prepare(
          `SELECT u.* FROM users u
           JOIN plumbers p ON p.user_id = u.id
           WHERE UPPER(p.plumber_code) = UPPER(?) OR UPPER(p.referral_code) = UPPER(?)`
        )
        .get(identifier, identifier);
    }
    if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
      recordLoginFailure(rateKey);
      return res.status(401).json({ error: 'Invalid credentials or inactive user' });
    }

    loginAttempts.delete(rateKey);
    if (needsRehash(user.password_hash)) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), user.id);
    }

    const token = createToken({
      id: user.id,
      username: user.username,
      role: user.role,
      tv: Number(user.token_version ?? 1),
    });
    const permissions = resolveRolePermissions(db, user.role);
    const plumberProfile =
      user.role === 'Plumber'
        ? db.prepare('SELECT id, plumber_code, referral_code, membership_level, account_status FROM plumbers WHERE user_id = ?').get(user.id)
        : null;

    logAudit(user, 'LOGIN', 'user', user.id, `User ${user.username} signed in`);
    setSessionCookie(req, res, token);

    return res.status(200).json({
      token,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        email: user.email,
        role: user.role,
        permissions,
        plumber: plumberProfile || undefined,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Login failed' });
  } finally {
    // Auth login attempt finalized
  }
}

export function logout(req, res) {
  try {
    clearSessionCookie(req, res);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Logout failed' });
  } finally {
    // Logout finalized
  }
}

export function getSession(req, res) {
  try {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      return res.status(200).json({ authenticated: false, user: null });
    }
    const db = getDb();
    const plumberProfile =
      sessionUser.role === 'Plumber'
        ? db.prepare('SELECT id, plumber_code, referral_code, membership_level, account_status FROM plumbers WHERE user_id = ?').get(sessionUser.id)
        : null;
    return res.status(200).json({ authenticated: true, user: { ...sessionUser, plumber: plumberProfile || undefined } });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Session lookup failed' });
  } finally {
    // Session lookup finalized
  }
}

export function getMe(req, res) {
  try {
    const db = getDb();
    const plumberProfile =
      req.user.role === 'Plumber'
        ? db.prepare('SELECT id, plumber_code, referral_code, membership_level, account_status FROM plumbers WHERE user_id = ?').get(req.user.id)
        : null;
    return res.status(200).json({ user: { ...req.user, plumber: plumberProfile || undefined } });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'User profile lookup failed' });
  } finally {
    // User profile lookup finalized
  }
}

export function changePassword(req, res) {
  try {
    const { current_password, new_password } = req.body || {};
    if (!current_password || !new_password || String(new_password).length < 6) {
      return res.status(400).json({ error: 'Valid current password and new password (min 6 chars) required' });
    }
    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!user || !verifyPassword(current_password, user.password_hash)) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    const nextTv = Number(user.token_version ?? 1) + 1;
    db.prepare('UPDATE users SET password_hash = ?, token_version = ? WHERE id = ?').run(
      hashPassword(new_password),
      nextTv,
      req.user.id
    );
    const refreshedToken = createToken({
      id: user.id,
      username: user.username,
      role: user.role,
      tv: nextTv,
    });
    setSessionCookie(req, res, refreshedToken);
    logAudit(req.user, 'PASSWORD_CHANGE', 'user', req.user.id, `Changed password for ${req.user.username}`);
    return res.status(200).json({ ok: true, token: refreshedToken });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Password change failed' });
  } finally {
    // Password change finalized
  }
}

export function listRoles(_req, res) {
  try {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role = r.name) AS user_count
         FROM roles r
         ORDER BY r.is_system DESC, r.name ASC`
      )
      .all();
    const roles = rows.map((r) => {
      let perms = [];
      try {
        perms = JSON.parse(r.permissions_json || '[]');
      } catch {
        perms = [];
      }
      return {
        id: r.id,
        name: r.name,
        description: r.description || '',
        permissions: r.name === 'Admin' ? AVAILABLE_PERMISSIONS.map((p) => p.key) : perms,
        is_system: r.is_system,
        user_count: r.user_count,
        created_at: r.created_at,
      };
    });
    return res.status(200).json({ roles, available_permissions: AVAILABLE_PERMISSIONS });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to list roles' });
  } finally {
    // Roles list finalized
  }
}

export function createRole(req, res) {
  try {
    const { name, description, permissions } = req.body || {};
    const cleanName = (name || '').trim();
    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({ error: 'Role name must be at least 2 characters' });
    }
    const db = getDb();
    const exists = db.prepare('SELECT id FROM roles WHERE LOWER(name) = LOWER(?)').get(cleanName);
    if (exists) {
      return res.status(409).json({ error: 'A role with this name already exists' });
    }
    const cleanPerms = normalizePermissions(permissions);
    const info = db
      .prepare('INSERT INTO roles (name, description, permissions_json, is_system) VALUES (?, ?, ?, 0)')
      .run(cleanName, (description || '').trim(), JSON.stringify(cleanPerms));

    logAudit(req.user, 'CREATE_ROLE', 'role', info.lastInsertRowid, `Created role ${cleanName}`, cleanPerms);
    return res.status(201).json({ id: info.lastInsertRowid });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create role' });
  } finally {
    // Create role finalized
  }
}

export function updateRole(req, res) {
  const { id } = req.params;
  const { name, description, permissions } = req.body || {};
  const db = getDb();
  let inTx = false;
  try {
    const target = db.prepare('SELECT * FROM roles WHERE id = ?').get(id);
    if (!target) return res.status(404).json({ error: 'Role not found' });
    if (target.name === 'Admin') {
      return res.status(400).json({ error: 'Admin role permissions cannot be restricted' });
    }

    const nextName = target.is_system ? target.name : (name || target.name).trim();
    if (!nextName || nextName.length < 2) {
      return res.status(400).json({ error: 'Valid role name is required' });
    }
    if (nextName !== target.name) {
      const dup = db.prepare('SELECT id FROM roles WHERE LOWER(name) = LOWER(?) AND id != ?').get(nextName, id);
      if (dup) return res.status(409).json({ error: 'Another role with this name already exists' });
    }

    const nextPerms = Array.isArray(permissions) ? normalizePermissions(permissions) : JSON.parse(target.permissions_json || '[]');

    db.exec('BEGIN');
    inTx = true;
    db.prepare(
      `UPDATE roles SET name = ?, description = ?, permissions_json = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(nextName, description !== undefined ? String(description).trim() : target.description, JSON.stringify(nextPerms), id);

    if (nextName !== target.name) {
      db.prepare('UPDATE users SET role = ? WHERE role = ?').run(nextName, target.name);
    }
    logAudit(req.user, 'UPDATE_ROLE', 'role', id, `Updated role ${nextName}`, nextPerms);
    db.exec('COMMIT');
    inTx = false;
    return res.status(200).json({ ok: true });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to update role' });
  } finally {
    // Update role finalized
  }
}

export function deleteRole(req, res) {
  try {
    const { id } = req.params;
    const db = getDb();
    const target = db.prepare('SELECT * FROM roles WHERE id = ?').get(id);
    if (!target) return res.status(404).json({ error: 'Role not found' });
    if (target.is_system) return res.status(400).json({ error: 'Built-in system roles cannot be deleted' });

    const inUse = db.prepare('SELECT COUNT(*) AS c FROM users WHERE role = ?').get(target.name).c;
    if (inUse > 0) {
      return res.status(400).json({ error: `Cannot delete "${target.name}" because ${inUse} user(s) currently have this role. Reassign them first.` });
    }

    db.prepare('DELETE FROM roles WHERE id = ?').run(id);
    logAudit(req.user, 'DELETE_ROLE', 'role', id, `Deleted role ${target.name}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to delete role' });
  } finally {
    // Delete role finalized
  }
}

export function listUsers(_req, res) {
  try {
    const db = getDb();
    const users = db
      .prepare('SELECT id, username, full_name, email, role, is_active, created_at FROM users ORDER BY id')
      .all()
      .map((u) => ({
        ...u,
        permissions: resolveRolePermissions(db, u.role),
      }));
    return res.status(200).json({ users });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to list users' });
  } finally {
    // List users finalized
  }
}

export function createUser(req, res) {
  try {
    const { username, full_name, email, password, role } = req.body || {};
    if (!username || !full_name || !password || !role) {
      return res.status(400).json({ error: 'Username, full name, password, and role are required' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    const db = getDb();
    const roleRow = db.prepare('SELECT name FROM roles WHERE name = ?').get(String(role).trim());
    if (!roleRow) {
      return res.status(400).json({ error: 'Selected role does not exist' });
    }
    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username.trim());
    if (exists) return res.status(409).json({ error: 'Username already exists' });

    const info = db
      .prepare('INSERT INTO users (username, full_name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)')
      .run(username.trim(), full_name.trim(), (email || '').trim(), hashPassword(password), roleRow.name);

    logAudit(req.user, 'CREATE_USER', 'user', info.lastInsertRowid, `Created user ${username} (${roleRow.name})`);
    return res.status(201).json({ id: info.lastInsertRowid });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create user' });
  } finally {
    // Create user finalized
  }
}

export function updateUser(req, res) {
  try {
    const { id } = req.params;
    const { full_name, email, role, is_active, password } = req.body || {};
    const db = getDb();
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!target) return res.status(404).json({ error: 'User not found' });

    let nextRole = target.role;
    if (role !== undefined && role !== null && role !== '') {
      const roleRow = db.prepare('SELECT name FROM roles WHERE name = ?').get(String(role).trim());
      if (!roleRow) return res.status(400).json({ error: 'Selected role does not exist' });
      nextRole = roleRow.name;
    }

    if (password) {
      if (String(password).length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters' });
      }
      db.prepare(
        'UPDATE users SET full_name = ?, email = ?, role = ?, is_active = ?, password_hash = ?, token_version = COALESCE(token_version, 1) + 1 WHERE id = ?'
      ).run(
        full_name ?? target.full_name,
        email ?? target.email,
        nextRole,
        is_active !== undefined ? (is_active ? 1 : 0) : target.is_active,
        hashPassword(password),
        id
      );
    } else {
      const nextActive = is_active !== undefined ? (is_active ? 1 : 0) : target.is_active;
      const bumpVersion = nextActive === 0 || nextRole !== target.role ? 1 : 0;
      db.prepare(
        'UPDATE users SET full_name = ?, email = ?, role = ?, is_active = ?, token_version = COALESCE(token_version, 1) + ? WHERE id = ?'
      ).run(
        full_name ?? target.full_name,
        email ?? target.email,
        nextRole,
        nextActive,
        bumpVersion,
        id
      );
    }
    logAudit(req.user, 'UPDATE_USER', 'user', id, `Updated user ${target.username} (${nextRole})`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update user' });
  } finally {
    // Update user finalized
  }
}
