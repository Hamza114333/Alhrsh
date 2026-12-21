import { col, findAll, insertDoc, logAudit, updateDoc, updateManyDocs, deleteDocs, escapeRegex } from '../db.js';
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

export async function login(req, res) {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Username / Plumber ID and password are required' });
    }
    const identifier = String(username).trim();
    const rateKey = getRateLimitKey(req, identifier);
    const blockedMsg = checkLoginRateLimit(rateKey);
    if (blockedMsg) {
      return res.status(429).json({ error: blockedMsg });
    }

    const idRegex = { $regex: `^${escapeRegex(identifier)}$`, $options: 'i' };
    let user = await col('users').findOne({ username: idRegex });
    if (!user) {
      const plumber = await col('plumbers').findOne({
        $or: [{ plumber_code: idRegex }, { referral_code: idRegex }],
      });
      if (plumber?.user_id) {
        user = await col('users').findOne({ id: plumber.user_id });
      }
    }

    if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
      recordLoginFailure(rateKey);
      return res.status(401).json({ error: 'Invalid credentials or inactive user' });
    }

    loginAttempts.delete(rateKey);
    if (needsRehash(user.password_hash)) {
      await updateDoc('users', { id: user.id }, { password_hash: hashPassword(password) });
    }

    const token = createToken({
      id: user.id,
      username: user.username,
      role: user.role,
      tv: Number(user.token_version ?? 1),
    });
    const permissions = await resolveRolePermissions(null, user.role);
    const plumberProfile =
      user.role === 'Plumber'
        ? await col('plumbers').findOne(
            { user_id: user.id },
            { projection: { id: 1, plumber_code: 1, referral_code: 1, membership_level: 1, account_status: 1, _id: 0 } }
          )
        : null;

    await logAudit(user, 'LOGIN', 'user', user.id, `User ${user.username} signed in`);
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

export async function getSession(req, res) {
  try {
    const sessionUser = await getSessionUser(req);
    if (!sessionUser) {
      return res.status(200).json({ authenticated: false, user: null });
    }
    const plumberProfile =
      sessionUser.role === 'Plumber'
        ? await col('plumbers').findOne(
            { user_id: sessionUser.id },
            { projection: { id: 1, plumber_code: 1, referral_code: 1, membership_level: 1, account_status: 1, _id: 0 } }
          )
        : null;
    return res.status(200).json({ authenticated: true, user: { ...sessionUser, plumber: plumberProfile || undefined } });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Session lookup failed' });
  } finally {
    // Session lookup finalized
  }
}

export async function getMe(req, res) {
  try {
    const plumberProfile =
      req.user.role === 'Plumber'
        ? await col('plumbers').findOne(
            { user_id: req.user.id },
            { projection: { id: 1, plumber_code: 1, referral_code: 1, membership_level: 1, account_status: 1, _id: 0 } }
          )
        : null;
    return res.status(200).json({ user: { ...req.user, plumber: plumberProfile || undefined } });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'User profile lookup failed' });
  } finally {
    // User profile lookup finalized
  }
}

export async function changePassword(req, res) {
  try {
    const { current_password, new_password } = req.body || {};
    if (!current_password || !new_password || String(new_password).length < 6) {
      return res.status(400).json({ error: 'Valid current password and new password (min 6 chars) required' });
    }
    const user = await col('users').findOne({ id: Number(req.user.id) });
    if (!user || !verifyPassword(current_password, user.password_hash)) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    const nextTv = Number(user.token_version ?? 1) + 1;
    await updateDoc('users', { id: user.id }, {
      password_hash: hashPassword(new_password),
      token_version: nextTv,
    });
    const refreshedToken = createToken({
      id: user.id,
      username: user.username,
      role: user.role,
      tv: nextTv,
    });
    setSessionCookie(req, res, refreshedToken);
    await logAudit(req.user, 'PASSWORD_CHANGE', 'user', req.user.id, `Changed password for ${req.user.username}`);
    return res.status(200).json({ ok: true, token: refreshedToken });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Password change failed' });
  } finally {
    // Password change finalized
  }
}

export async function listRoles(_req, res) {
  try {
    const [rows, users] = await Promise.all([
      findAll('roles', {}, { is_system: -1, name: 1 }),
      findAll('users', {}),
    ]);
    const countByRole = new Map();
    for (const u of users) {
      countByRole.set(u.role, (countByRole.get(u.role) || 0) + 1);
    }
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
        user_count: countByRole.get(r.name) || 0,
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

export async function createRole(req, res) {
  try {
    const { name, description, permissions } = req.body || {};
    const cleanName = (name || '').trim();
    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({ error: 'Role name must be at least 2 characters' });
    }
    const exists = await col('roles').findOne({ name: { $regex: `^${escapeRegex(cleanName)}$`, $options: 'i' } });
    if (exists) {
      return res.status(409).json({ error: 'A role with this name already exists' });
    }
    const cleanPerms = normalizePermissions(permissions);
    const created = await insertDoc('roles', {
      name: cleanName,
      description: (description || '').trim(),
      permissions_json: JSON.stringify(cleanPerms),
      is_system: 0,
    });

    await logAudit(req.user, 'CREATE_ROLE', 'role', created.id, `Created role ${cleanName}`, cleanPerms);
    return res.status(201).json({ id: created.id });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create role' });
  } finally {
    // Create role finalized
  }
}

export async function updateRole(req, res) {
  try {
    const id = Number(req.params.id);
    const { name, description, permissions } = req.body || {};
    const target = await col('roles').findOne({ id });
    if (!target) return res.status(404).json({ error: 'Role not found' });
    if (target.name === 'Admin') {
      return res.status(400).json({ error: 'Admin role permissions cannot be restricted' });
    }

    const nextName = target.is_system ? target.name : (name || target.name).trim();
    if (!nextName || nextName.length < 2) {
      return res.status(400).json({ error: 'Valid role name is required' });
    }
    if (nextName !== target.name) {
      const dup = await col('roles').findOne({
        name: { $regex: `^${escapeRegex(nextName)}$`, $options: 'i' },
        id: { $ne: id },
      });
      if (dup) return res.status(409).json({ error: 'Another role with this name already exists' });
    }

    const nextPerms = Array.isArray(permissions) ? normalizePermissions(permissions) : JSON.parse(target.permissions_json || '[]');
    await updateDoc('roles', { id }, {
      name: nextName,
      description: description !== undefined ? String(description).trim() : target.description,
      permissions_json: JSON.stringify(nextPerms),
    });

    if (nextName !== target.name) {
      await updateManyDocs('users', { role: target.name }, { role: nextName });
    }
    await logAudit(req.user, 'UPDATE_ROLE', 'role', id, `Updated role ${nextName}`, nextPerms);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update role' });
  } finally {
    // Update role finalized
  }
}

export async function deleteRole(req, res) {
  try {
    const id = Number(req.params.id);
    const target = await col('roles').findOne({ id });
    if (!target) return res.status(404).json({ error: 'Role not found' });
    if (target.is_system) return res.status(400).json({ error: 'Built-in system roles cannot be deleted' });

    const inUse = await col('users').countDocuments({ role: target.name });
    if (inUse > 0) {
      return res.status(400).json({ error: `Cannot delete "${target.name}" because ${inUse} user(s) currently have this role. Reassign them first.` });
    }

    await deleteDocs('roles', { id });
    await logAudit(req.user, 'DELETE_ROLE', 'role', id, `Deleted role ${target.name}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to delete role' });
  } finally {
    // Delete role finalized
  }
}

export async function listUsers(_req, res) {
  try {
    const rawUsers = await col('users')
      .find({}, { projection: { id: 1, username: 1, full_name: 1, email: 1, role: 1, is_active: 1, created_at: 1, _id: 0 } })
      .sort({ id: 1 })
      .toArray();
    const users = await Promise.all(
      rawUsers.map(async (u) => ({
        ...u,
        permissions: await resolveRolePermissions(null, u.role),
      }))
    );
    return res.status(200).json({ users });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to list users' });
  } finally {
    // List users finalized
  }
}

export async function createUser(req, res) {
  try {
    const { username, full_name, email, password, role } = req.body || {};
    if (!username || !full_name || !password || !role) {
      return res.status(400).json({ error: 'Username, full name, password, and role are required' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    const roleRow = await col('roles').findOne({ name: String(role).trim() });
    if (!roleRow) {
      return res.status(400).json({ error: 'Selected role does not exist' });
    }
    const exists = await col('users').findOne({ username: username.trim() });
    if (exists) return res.status(409).json({ error: 'Username already exists' });

    const created = await insertDoc('users', {
      username: username.trim(),
      full_name: full_name.trim(),
      email: (email || '').trim(),
      password_hash: hashPassword(password),
      role: roleRow.name,
      is_active: 1,
      token_version: 1,
    });

    await logAudit(req.user, 'CREATE_USER', 'user', created.id, `Created user ${username} (${roleRow.name})`);
    return res.status(201).json({ id: created.id });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create user' });
  } finally {
    // Create user finalized
  }
}

export async function updateUser(req, res) {
  try {
    const id = Number(req.params.id);
    const { full_name, email, role, is_active, password } = req.body || {};
    const target = await col('users').findOne({ id });
    if (!target) return res.status(404).json({ error: 'User not found' });

    let nextRole = target.role;
    if (role !== undefined && role !== null && role !== '') {
      const roleRow = await col('roles').findOne({ name: String(role).trim() });
      if (!roleRow) return res.status(400).json({ error: 'Selected role does not exist' });
      nextRole = roleRow.name;
    }

    const nextActive = is_active !== undefined ? (is_active ? 1 : 0) : target.is_active;
    const fields = {
      full_name: full_name ?? target.full_name,
      email: email ?? target.email,
      role: nextRole,
      is_active: nextActive,
    };

    if (password) {
      if (String(password).length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters' });
      }
      fields.password_hash = hashPassword(password);
      fields.token_version = Number(target.token_version ?? 1) + 1;
    } else if (nextActive === 0 || nextRole !== target.role) {
      fields.token_version = Number(target.token_version ?? 1) + 1;
    }

    await updateDoc('users', { id }, fields);
    await logAudit(req.user, 'UPDATE_USER', 'user', id, `Updated user ${target.username} (${nextRole})`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update user' });
  } finally {
    // Update user finalized
  }
}
