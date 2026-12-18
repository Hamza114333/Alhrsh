import React, { useEffect, useMemo, useState } from 'react';
import { Settings, Shield, Database, ClipboardList, Download, Upload, Plus, CheckCircle2, Edit2, Trash2, KeyRound, Users, Cloud, RefreshCw, ExternalLink } from 'lucide-react';
import { apiFetch, downloadWithAuth } from '../api';
import { hasPermission } from '../permissions';
import { CompanySettings, PermissionMeta, RoleDefinition, User } from '../types';

interface Props {
  user: User;
  company: CompanySettings;
  onCompanyUpdated: () => void;
}

export default function SettingsPage({ user, company, onCompanyUpdated }: Props) {
  const [tab, setTab] = useState<'company' | 'users' | 'backup' | 'audit'>(() =>
    user.role === 'Admin' ? 'company' : 'audit'
  );
  const [form, setForm] = useState<CompanySettings>(company);
  const [usersList, setUsersList] = useState<User[]>([]);
  const [rolesList, setRolesList] = useState<RoleDefinition[]>([]);
  const [availablePermissions, setAvailablePermissions] = useState<PermissionMeta[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // MongoDB Atlas Cloud state
  const [mongoConfig, setMongoConfig] = useState<{
    masked_uri: string;
    has_uri: boolean;
    source?: string;
    active_mode?: string;
    db_name: string;
    atlas_project_url: string;
    auto_sync: boolean;
    last_sync_at: string | null;
    last_sync_status: string | null;
  } | null>(null);
  const [mongoUriInput, setMongoUriInput] = useState('');
  const [mongoDbName, setMongoDbName] = useState('alhrsh');
  const [mongoAtlasUrl, setMongoAtlasUrl] = useState('https://cloud.mongodb.com/v2/6b0fbc5875abf5808e96c518#/settings/groupSettings');
  const [mongoAutoSync, setMongoAutoSync] = useState(false);
  const [mongoBusy, setMongoBusy] = useState(false);

  // Create / Edit user modal
  const [showUserModal, setShowUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [userForm, setUserForm] = useState({
    username: '',
    full_name: '',
    email: '',
    password: '',
    role: 'Billing Operator',
    is_active: 1,
  });

  // Create / Edit role modal
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleDefinition | null>(null);
  const [roleForm, setRoleForm] = useState<{ name: string; description: string; permissions: string[] }>({
    name: '',
    description: '',
    permissions: ['create_invoices'],
  });

  const isAdmin = user.role === 'Admin';
  const canViewAudit = hasPermission(user, 'view_audit');

  const permissionGroups = useMemo(() => {
    const groups: Record<string, PermissionMeta[]> = {};
    for (const p of availablePermissions) {
      if (!groups[p.group]) groups[p.group] = [];
      groups[p.group].push(p);
    }
    return Object.entries(groups);
  }, [availablePermissions]);

  useEffect(() => {
    setForm(company);
  }, [company]);

  async function loadUsersAndRoles() {
    if (!isAdmin) return;
    const [uRes, rRes] = await Promise.all([
      apiFetch<{ users: User[] }>('/api/auth/users'),
      apiFetch<{ roles: RoleDefinition[]; available_permissions: PermissionMeta[] }>('/api/auth/roles'),
    ]);
    setUsersList(uRes.users);
    setRolesList(rRes.roles);
    setAvailablePermissions(rRes.available_permissions || []);
  }

  async function loadAudit() {
    if (!canViewAudit) return;
    const res = await apiFetch<{ logs: any[] }>('/api/admin/audit-logs?limit=150');
    setAuditLogs(res.logs);
  }

  async function loadMongoStatus() {
    if (!isAdmin) return;
    const res = await apiFetch<{ config: any }>('/api/mongodb/status');
    setMongoConfig(res.config);
    setMongoDbName(res.config.db_name || 'alhrsh');
    setMongoAtlasUrl(
      res.config.atlas_project_url || 'https://cloud.mongodb.com/v2/6b0fbc5875abf5808e96c518#/settings/groupSettings'
    );
    setMongoAutoSync(Boolean(res.config.auto_sync));
  }

  useEffect(() => {
    if (tab === 'users') loadUsersAndRoles().catch((e) => setErr(e.message));
    if (tab === 'backup') loadMongoStatus().catch((e) => setErr(e.message));
    if (tab === 'audit') loadAudit().catch((e) => setErr(e.message));
  }, [tab]);

  async function saveCompanySettings(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiFetch('/api/admin/settings', { method: 'PUT', body: JSON.stringify(form) });
      setMsg('Company, numbering, and template settings updated.');
      onCompanyUpdated();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  function openNewUserModal() {
    setEditingUser(null);
    const defaultRole = rolesList.find((r) => r.name === 'Billing Operator')?.name || rolesList[0]?.name || 'Billing Operator';
    setUserForm({ username: '', full_name: '', email: '', password: '', role: defaultRole, is_active: 1 });
    setShowUserModal(true);
  }

  function openEditUserModal(u: User) {
    setEditingUser(u);
    setUserForm({
      username: u.username,
      full_name: u.full_name,
      email: u.email || '',
      password: '',
      role: u.role,
      is_active: u.is_active ?? 1,
    });
    setShowUserModal(true);
  }

  async function saveUser(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      if (editingUser) {
        const body: any = {
          full_name: userForm.full_name,
          email: userForm.email,
          role: userForm.role,
          is_active: userForm.is_active,
        };
        if (userForm.password.trim()) {
          body.password = userForm.password;
        }
        await apiFetch(`/api/auth/users/${editingUser.id}`, { method: 'PUT', body: JSON.stringify(body) });
        setMsg(`Updated user "${editingUser.username}" (${userForm.role}).`);
      } else {
        await apiFetch('/api/auth/users', { method: 'POST', body: JSON.stringify(userForm) });
        setMsg(`User "${userForm.username}" created with role "${userForm.role}".`);
      }
      setShowUserModal(false);
      await loadUsersAndRoles();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function toggleUserActive(u: User) {
    setErr('');
    await apiFetch(`/api/auth/users/${u.id}`, {
      method: 'PUT',
      body: JSON.stringify({ is_active: u.is_active ? 0 : 1 }),
    });
    loadUsersAndRoles();
  }

  function openNewRoleModal() {
    setEditingRole(null);
    setRoleForm({ name: '', description: '', permissions: ['create_invoices'] });
    setShowRoleModal(true);
  }

  function openEditRoleModal(r: RoleDefinition) {
    setEditingRole(r);
    setRoleForm({ name: r.name, description: r.description || '', permissions: [...r.permissions] });
    setShowRoleModal(true);
  }

  function togglePermissionKey(key: string) {
    setRoleForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(key) ? prev.permissions.filter((p) => p !== key) : [...prev.permissions, key],
    }));
  }

  async function saveRole(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      if (editingRole) {
        await apiFetch(`/api/auth/roles/${editingRole.id}`, { method: 'PUT', body: JSON.stringify(roleForm) });
        setMsg(`Role "${roleForm.name}" permissions updated.`);
      } else {
        await apiFetch('/api/auth/roles', { method: 'POST', body: JSON.stringify(roleForm) });
        setMsg(`Created custom role "${roleForm.name}".`);
      }
      setShowRoleModal(false);
      await loadUsersAndRoles();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function deleteRole(r: RoleDefinition) {
    if (!confirm(`Delete custom role "${r.name}"?`)) return;
    setErr('');
    setMsg('');
    try {
      await apiFetch(`/api/auth/roles/${r.id}`, { method: 'DELETE' });
      setMsg(`Deleted role "${r.name}".`);
      await loadUsersAndRoles();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function saveMongoConfig(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setMsg('');
    setMongoBusy(true);
    try {
      const payload: any = {
        mongodb_db_name: mongoDbName,
        mongodb_atlas_project_url: mongoAtlasUrl,
        mongodb_auto_sync: mongoAutoSync,
      };
      if (mongoUriInput.trim()) {
        payload.mongodb_uri = mongoUriInput.trim();
      }
      const res = await apiFetch<{ config: any }>('/api/mongodb/config', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setMongoConfig(res.config);
      setMongoUriInput('');
      setMsg('MongoDB configuration saved.');
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setMongoBusy(false);
    }
  }

  async function handleTestMongo() {
    setErr('');
    setMsg('');
    setMongoBusy(true);
    try {
      const res = await apiFetch<{ db_name: string; collection_count: number }>('/api/mongodb/test', {
        method: 'POST',
        body: JSON.stringify({
          mongodb_uri: mongoUriInput.trim() || undefined,
          mongodb_db_name: mongoDbName,
        }),
      });
      setMsg(`Connected to MongoDB database "${res.db_name}" successfully (${res.collection_count} collection(s) found).`);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setMongoBusy(false);
    }
  }

  async function handleSyncMongoNow() {
    setErr('');
    setMsg('');
    setMongoBusy(true);
    try {
      if (mongoUriInput.trim()) {
        await apiFetch('/api/mongodb/config', {
          method: 'POST',
          body: JSON.stringify({
            mongodb_uri: mongoUriInput.trim(),
            mongodb_db_name: mongoDbName,
            mongodb_atlas_project_url: mongoAtlasUrl,
            mongodb_auto_sync: mongoAutoSync,
          }),
        });
        setMongoUriInput('');
      }
      const res = await apiFetch<{ db_name: string; counts: Record<string, number>; config: any }>('/api/mongodb/sync', {
        method: 'POST',
      });
      setMongoConfig(res.config);
      setMsg(
        `Synced to MongoDB "${res.db_name}": ${res.counts.brands ?? 0} brands, ${res.counts.brand_products ?? 0} products, ${res.counts.invoices ?? 0} invoices, ${res.counts.quotations ?? 0} quotations, ${res.counts.customers ?? 0} customers.`
      );
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setMongoBusy(false);
    }
  }

  async function handleRestoreMongo() {
    if (!confirm('Restore full database from MongoDB Atlas? Current local data will be replaced by the MongoDB snapshot.')) return;
    setErr('');
    setMsg('');
    setMongoBusy(true);
    try {
      const res = await apiFetch<{ db_name: string; counts: Record<string, number>; config: any }>('/api/mongodb/restore', {
        method: 'POST',
      });
      setMongoConfig(res.config);
      setMsg(`Database restored from MongoDB "${res.db_name}" (${res.counts.brand_products ?? 0} products, ${res.counts.invoices ?? 0} invoices).`);
      onCompanyUpdated();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setMongoBusy(false);
    }
  }

  async function handleRestoreDb(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!confirm('Restoring a database backup will replace current live data. Continue?')) return;
    setErr('');
    setMsg('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      await apiFetch('/api/admin/restore-db', { method: 'POST', body: fd });
      setMsg('Database restored successfully! Refreshing settings...');
      onCompanyUpdated();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <Settings className="w-6 h-6 text-navy-800" />
          Settings &amp; Administration
        </h1>
        <p className="text-sm text-slate-500">
          Manage company details, invoice/quotation templates &amp; numbering, role-based access, backups, and audit logs.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-xl border border-slate-200 w-fit">
        <button
          onClick={() => setTab('company')}
          className={`px-4 py-2 rounded-lg text-sm font-medium cursor-pointer ${
            tab === 'company' ? 'bg-navy-800 text-white' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          Company &amp; Templates
        </button>
        {isAdmin && (
          <button
            onClick={() => setTab('users')}
            className={`px-4 py-2 rounded-lg text-sm font-medium cursor-pointer flex items-center gap-1.5 ${
              tab === 'users' ? 'bg-navy-800 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Shield className="w-4 h-4" /> Users &amp; Roles
          </button>
        )}
        {isAdmin && (
          <button
            onClick={() => setTab('backup')}
            className={`px-4 py-2 rounded-lg text-sm font-medium cursor-pointer flex items-center gap-1.5 ${
              tab === 'backup' ? 'bg-navy-800 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Database className="w-4 h-4" /> Backup &amp; MongoDB
          </button>
        )}
        {canViewAudit && (
          <button
            onClick={() => setTab('audit')}
            className={`px-4 py-2 rounded-lg text-sm font-medium cursor-pointer flex items-center gap-1.5 ${
              tab === 'audit' ? 'bg-navy-800 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <ClipboardList className="w-4 h-4" /> Audit Logs
          </button>
        )}
      </div>

      {err && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{err}</div>}
      {msg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-lg text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" /> {msg}
        </div>
      )}

      {tab === 'company' && (
        <form onSubmit={saveCompanySettings} className="bg-white p-6 rounded-xl border border-slate-200 space-y-5 max-w-4xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Company / System Name</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.company_name}
                onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tagline</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.tagline || ''}
                onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.phone || ''}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                disabled={!isAdmin}
                value={form.email || ''}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm disabled:bg-slate-50"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Business Address</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.address || ''}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="border-t pt-4 grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Currency</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.currency_symbol}
                onChange={(e) => setForm({ ...form, currency_symbol: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Prefix</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.invoice_prefix}
                onChange={(e) => setForm({ ...form, invoice_prefix: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Next Invoice #</label>
              <input
                type="number"
                disabled={!isAdmin}
                value={form.next_invoice_number}
                onChange={(e) => setForm({ ...form, next_invoice_number: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quotation Prefix</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.quotation_prefix}
                onChange={(e) => setForm({ ...form, quotation_prefix: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Next QTN #</label>
              <input
                type="number"
                disabled={!isAdmin}
                value={form.next_quotation_number}
                onChange={(e) => setForm({ ...form, next_quotation_number: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Footer Note</label>
              <textarea
                rows={2}
                disabled={!isAdmin}
                value={form.invoice_footer_note || ''}
                onChange={(e) => setForm({ ...form, invoice_footer_note: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quotation Footer Note</label>
              <textarea
                rows={2}
                disabled={!isAdmin}
                value={form.quotation_footer_note || ''}
                onChange={(e) => setForm({ ...form, quotation_footer_note: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              Gemini Vision API Key (Optional — for messy handwritten paper slips)
            </label>
            <input
              type="password"
              disabled={!isAdmin}
              value={form.gemini_api_key || ''}
              onChange={(e) => setForm({ ...form, gemini_api_key: e.target.value })}
              placeholder="Leave blank to use built-in free offline OCR scanner"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            />
            <p className="text-[11px] text-slate-500">
              Paper Slip Scanner works completely offline using built-in OCR. Adding an optional Gemini API key boosts accuracy for very cursive handwriting.
            </p>
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              disabled={!isAdmin}
              checked={form.allow_operator_price_override === 1}
              onChange={(e) => setForm({ ...form, allow_operator_price_override: e.target.checked ? 1 : 0 })}
            />
            Allow Billing Operators to manually adjust unit prices during billing
          </label>

          {isAdmin && (
            <button type="submit" className="bg-navy-800 hover:bg-navy-900 text-white px-5 py-2.5 rounded-lg text-sm font-semibold cursor-pointer">
              Save System Settings
            </button>
          )}
        </form>
      )}

      {tab === 'users' && isAdmin && (
        <div className="space-y-6">
          {/* Roles & Access Permissions */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b flex flex-wrap items-center justify-between gap-3 bg-slate-50">
              <div>
                <h2 className="font-semibold text-slate-900 flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-navy-800" />
                  Roles &amp; Access Permissions
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Create custom roles (e.g. Billing Only, Item Editor without Delete, Store Operator) and assign exact permissions.
                </p>
              </div>
              <button
                onClick={openNewRoleModal}
                className="inline-flex items-center gap-1.5 bg-navy-800 hover:bg-navy-900 text-white px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Create Role
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {rolesList.map((r) => (
                <div key={r.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900 text-sm">{r.name}</span>
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${
                          r.is_system ? 'bg-slate-100 text-slate-600' : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                        }`}
                      >
                        {r.is_system ? 'System Role' : 'Custom Role'}
                      </span>
                      <span className="text-xs text-slate-500">• {r.user_count ?? 0} user(s)</span>
                    </div>
                    {r.description && <p className="text-xs text-slate-500">{r.description}</p>}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {r.name === 'Admin' ? (
                        <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-medium">
                          Full Access (All Modules, Users, Roles &amp; Backups)
                        </span>
                      ) : r.permissions.length === 0 ? (
                        <span className="text-[11px] px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200">
                          No permissions assigned
                        </span>
                      ) : (
                        r.permissions.map((pkey) => {
                          const meta = availablePermissions.find((p) => p.key === pkey);
                          return (
                            <span
                              key={pkey}
                              className="text-[11px] px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200"
                            >
                              {meta ? meta.label : pkey}
                            </span>
                          );
                        })
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {r.name !== 'Admin' && (
                      <button
                        onClick={() => openEditRoleModal(r)}
                        className="inline-flex items-center gap-1 text-xs px-3 py-1.5 border border-slate-300 rounded-lg hover:bg-slate-100 text-slate-700 font-medium cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5" /> Edit Permissions
                      </button>
                    )}
                    {!r.is_system && (
                      <button
                        onClick={() => deleteRole(r)}
                        className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 border border-red-200 rounded-lg hover:bg-red-50 text-red-600 cursor-pointer"
                        title="Delete Role"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* User Accounts */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b flex flex-wrap items-center justify-between gap-3 bg-slate-50">
              <div>
                <h2 className="font-semibold text-slate-900 flex items-center gap-2">
                  <Users className="w-4 h-4 text-navy-800" />
                  User Accounts
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Create usernames &amp; passwords for staff members and assign them a Role.
                </p>
              </div>
              <button
                onClick={openNewUserModal}
                className="inline-flex items-center gap-1.5 bg-navy-800 hover:bg-navy-900 text-white px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add User
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Username</th>
                    <th className="px-4 py-2.5 text-left">Full Name</th>
                    <th className="px-4 py-2.5 text-left">Assigned Role</th>
                    <th className="px-4 py-2.5 text-center">Status</th>
                    <th className="px-4 py-2.5 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {usersList.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold">{u.username}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{u.full_name}</div>
                        {u.email && <div className="text-xs text-slate-400">{u.email}</div>}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 text-xs font-medium border border-blue-200">
                          {u.role}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-xs ${u.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                          {u.is_active ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-center whitespace-nowrap">
                        <button
                          onClick={() => openEditUserModal(u)}
                          className="text-xs px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-100 text-slate-700 cursor-pointer mr-1.5"
                        >
                          Edit
                        </button>
                        {u.username !== user.username && (
                          <button
                            onClick={() => toggleUserActive(u)}
                            className="text-xs px-2.5 py-1 border rounded hover:bg-slate-50 cursor-pointer"
                          >
                            {u.is_active ? 'Disable' : 'Activate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'backup' && isAdmin && (
        <div className="space-y-6 max-w-5xl">
          {/* MongoDB Atlas Cloud Sync & Backup */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-gradient-to-r from-[#0b1f3a] to-[#122d52] text-white flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold flex items-center gap-2 text-base">
                  <Cloud className="w-5 h-5 text-emerald-300" />
                  MongoDB Atlas Cloud Database Sync &amp; Backup
                </h3>
                <p className="text-xs text-blue-200 mt-0.5">
                  Connect your MongoDB Atlas cluster so brands, products, price lists, invoices, quotations, customers &amp; roles sync to the cloud while local billing stays fast and offline-ready.
                </p>
              </div>
              {mongoAtlasUrl && (
                <a
                  href={mongoAtlasUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs bg-white/10 hover:bg-white/20 text-white px-3 py-1.5 rounded-lg border border-white/20"
                >
                  Open Atlas Project <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            <form onSubmit={saveMongoConfig} className="p-6 space-y-4">
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-3.5 text-xs text-blue-900 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold">How to connect MongoDB Atlas (.env or UI):</div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      mongoConfig?.has_uri
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                        : 'bg-amber-100 text-amber-800 border border-amber-300'
                    }`}
                  >
                    {mongoConfig?.source === 'env'
                      ? 'MongoDB Primary (.env Active)'
                      : mongoConfig?.has_uri
                        ? 'MongoDB Connected (Settings)'
                        : 'Waiting for MONGODB_URI in .env / Settings'}
                  </span>
                </div>
                <div>
                  1. Open your Atlas Project -&gt; <strong>Database</strong> -&gt; click <strong>Connect</strong> on your cluster -&gt; choose <strong>Drivers (Node.js)</strong>.
                </div>
                <div>
                  2. Copy the URI starting with <code className="bg-white px-1 py-0.5 rounded border border-blue-200">mongodb+srv://...</code>, replace <code className="bg-white px-1 py-0.5 rounded border border-blue-200">&lt;db_password&gt;</code> with your database user password, and ensure <strong>Network Access</strong> allows your IP (or <code className="bg-white px-1 py-0.5 rounded border border-blue-200">0.0.0.0/0</code>).
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">MongoDB Connection String (URI)</label>
                    {mongoConfig?.has_uri && (
                      <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                        Saved: {mongoConfig.masked_uri}
                      </span>
                    )}
                  </div>
                  <input
                    type="password"
                    value={mongoUriInput}
                    onChange={(e) => setMongoUriInput(e.target.value)}
                    placeholder={
                      mongoConfig?.has_uri
                        ? 'Saved (enter a new mongodb+srv://... URI only if replacing)'
                        : 'mongodb+srv://username:password@cluster0.xxxxx.mongodb.net/alhrsh'
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Database Name</label>
                  <input
                    type="text"
                    value={mongoDbName}
                    onChange={(e) => setMongoDbName(e.target.value)}
                    placeholder="alhrsh"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Atlas Project Console Link (Optional)</label>
                  <input
                    type="url"
                    value={mongoAtlasUrl}
                    onChange={(e) => setMongoAtlasUrl(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-600 bg-white"
                  />
                </div>
                <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer pt-4">
                  <input
                    type="checkbox"
                    checked={mongoAutoSync}
                    onChange={(e) => setMongoAutoSync(e.target.checked)}
                  />
                  <span>Auto-Sync changes to MongoDB after bills, quotations &amp; catalog updates</span>
                </label>
              </div>

              {mongoConfig?.last_sync_at && (
                <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Last Sync: <strong>{new Date(mongoConfig.last_sync_at).toLocaleString()}</strong>
                  </span>
                  <span
                    className={`font-medium ${
                      mongoConfig.last_sync_status?.startsWith('Error') ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {mongoConfig.last_sync_status || 'Ready'}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap gap-2.5 pt-2">
                <button
                  type="submit"
                  disabled={mongoBusy}
                  className="inline-flex items-center gap-1.5 bg-navy-800 hover:bg-navy-900 text-white px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" /> Save MongoDB Settings
                </button>
                <button
                  type="button"
                  onClick={handleTestMongo}
                  disabled={mongoBusy}
                  className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Test Connection
                </button>
                <button
                  type="button"
                  onClick={handleSyncMongoNow}
                  disabled={mongoBusy || (!mongoConfig?.has_uri && !mongoUriInput.trim())}
                  className="inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${mongoBusy ? 'animate-spin' : ''}`} /> Sync All Data to MongoDB
                </button>
                <button
                  type="button"
                  onClick={handleRestoreMongo}
                  disabled={mongoBusy || !mongoConfig?.has_uri}
                  className="inline-flex items-center gap-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Restore From MongoDB
                </button>
              </div>
            </form>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-3">
              <h3 className="font-semibold text-slate-900 flex items-center gap-2">
                <Download className="w-5 h-5 text-navy-800" /> Download Local Database Backup
              </h3>
              <p className="text-xs text-slate-500">
                Exports a complete consistent SQLite snapshot (.db) containing all brands, universal codes, historical price lists, invoices, quotations, customers, and audit logs.
              </p>
              <button
                onClick={() => downloadWithAuth('/api/admin/backup-db')}
                className="inline-flex items-center gap-2 bg-navy-800 hover:bg-navy-900 text-white px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer"
              >
                <Download className="w-4 h-4" /> Download .db Backup
              </button>
            </div>

            <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-3">
              <h3 className="font-semibold text-slate-900 flex items-center gap-2">
                <Upload className="w-5 h-5 text-amber-700" /> Restore From Local Backup (.db)
              </h3>
              <p className="text-xs text-slate-500">
                Upload a previously exported ALHRSH `.db` backup file to restore system state.
              </p>
              <label className="inline-flex items-center gap-2 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer">
                <Upload className="w-4 h-4" /> Choose Backup File (.db)
                <input type="file" accept=".db" onChange={handleRestoreDb} className="hidden" />
              </label>
            </div>
          </div>
        </div>
      )}

      {tab === 'audit' && canViewAudit && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b font-semibold text-slate-900">System Audit Trail</div>
          <div className="overflow-x-auto max-h-[540px]">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase sticky top-0 border-b">
                <tr>
                  <th className="px-4 py-2.5 text-left">Timestamp</th>
                  <th className="px-4 py-2.5 text-left">User</th>
                  <th className="px-4 py-2.5 text-left">Action</th>
                  <th className="px-4 py-2.5 text-left">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2 text-slate-500 whitespace-nowrap">{l.created_at}</td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span className="font-semibold text-slate-800">{l.username}</span>{' '}
                      <span className="text-slate-400">({l.user_role})</span>
                    </td>
                    <td className="px-4 py-2 font-mono text-navy-800 whitespace-nowrap">{l.action}</td>
                    <td className="px-4 py-2 text-slate-700">{l.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showUserModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-navy-900 text-white flex justify-between items-center">
              <h3 className="font-semibold">{editingUser ? `Edit User — ${editingUser.username}` : 'Create User Account'}</h3>
              <button onClick={() => setShowUserModal(false)} className="text-slate-300 hover:text-white cursor-pointer">
                ✕
              </button>
            </div>
            <form onSubmit={saveUser} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Username *</label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingUser)}
                  value={userForm.username}
                  onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={userForm.full_name}
                  onChange={(e) => setUserForm({ ...userForm, full_name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Role *</label>
                <select
                  value={userForm.role}
                  onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}
                  disabled={editingUser?.username === user.username}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white disabled:bg-slate-100"
                >
                  {rolesList.map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                </select>
                {(() => {
                  const selectedRole = rolesList.find((r) => r.name === userForm.role);
                  if (!selectedRole) return null;
                  return (
                    <div className="mt-1.5 text-[11px] bg-blue-50 border border-blue-200 rounded p-2 text-blue-800">
                      <strong>Access:</strong>{' '}
                      {selectedRole.name === 'Admin'
                        ? 'Full System Admin'
                        : selectedRole.permissions.length === 0
                          ? 'None selected'
                          : selectedRole.permissions
                              .map((k) => availablePermissions.find((p) => p.key === k)?.label || k)
                              .join(', ')}
                    </div>
                  );
                })()}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {editingUser ? 'New Password (leave blank to keep current)' : 'Password * (min 6 chars)'}
                </label>
                <input
                  type="password"
                  required={!editingUser}
                  minLength={6}
                  value={userForm.password}
                  onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                  placeholder={editingUser ? 'Leave blank to keep existing password' : ''}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowUserModal(false)} className="px-4 py-2 text-sm border rounded-lg cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-navy-800 hover:bg-navy-900 text-white rounded-lg cursor-pointer">
                  {editingUser ? 'Save User Changes' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showRoleModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-2xl w-full shadow-xl overflow-hidden my-auto">
            <div className="px-5 py-4 bg-navy-900 text-white flex justify-between items-center">
              <h3 className="font-semibold">
                {editingRole ? `Edit Role Permissions — ${editingRole.name}` : 'Create Custom Role'}
              </h3>
              <button onClick={() => setShowRoleModal(false)} className="text-slate-300 hover:text-white cursor-pointer">
                ✕
              </button>
            </div>
            <form onSubmit={saveRole} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Role Name *</label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingRole?.is_system)}
                    value={roleForm.name}
                    onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })}
                    placeholder="e.g. Cashier, Item Editor, Data Entry"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                  <input
                    type="text"
                    value={roleForm.description}
                    onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })}
                    placeholder="Short note about what this role handles"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                <span className="text-[11px] font-semibold text-slate-600 mr-1">Quick Presets:</span>
                <button
                  type="button"
                  onClick={() => setRoleForm((f) => ({ ...f, permissions: ['create_invoices'] }))}
                  className="text-[11px] px-2.5 py-1 rounded bg-white border border-slate-300 hover:bg-blue-50 text-slate-700 cursor-pointer"
                >
                  Billing Only
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setRoleForm((f) => ({ ...f, permissions: ['create_invoices', 'manage_quotations', 'compare_rates'] }))
                  }
                  className="text-[11px] px-2.5 py-1 rounded bg-white border border-slate-300 hover:bg-blue-50 text-slate-700 cursor-pointer"
                >
                  Billing + Quotations
                </button>
                <button
                  type="button"
                  onClick={() => setRoleForm((f) => ({ ...f, permissions: ['add_items', 'edit_items'] }))}
                  className="text-[11px] px-2.5 py-1 rounded bg-white border border-slate-300 hover:bg-blue-50 text-slate-700 cursor-pointer"
                >
                  Add &amp; Edit Items (No Delete)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setRoleForm((f) => ({ ...f, permissions: availablePermissions.map((p) => p.key) }))
                  }
                  className="text-[11px] px-2.5 py-1 rounded bg-white border border-slate-300 hover:bg-blue-50 text-slate-700 cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => setRoleForm((f) => ({ ...f, permissions: [] }))}
                  className="text-[11px] px-2.5 py-1 rounded bg-white border border-slate-300 hover:bg-red-50 text-red-600 cursor-pointer"
                >
                  Clear All
                </button>
              </div>

              <div className="max-h-72 overflow-y-auto space-y-3 pr-1">
                {permissionGroups.map(([groupName, perms]) => (
                  <div key={groupName} className="border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-3 py-1.5 bg-slate-100 text-xs font-semibold text-slate-700 border-b border-slate-200">
                      {groupName}
                    </div>
                    <div className="divide-y divide-slate-100">
                      {perms.map((perm) => {
                        const checked = roleForm.permissions.includes(perm.key);
                        return (
                          <label
                            key={perm.key}
                            className="flex items-start gap-2.5 px-3 py-2 hover:bg-blue-50/40 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => togglePermissionKey(perm.key)}
                              className="mt-0.5"
                            />
                            <div>
                              <div className="text-xs font-semibold text-slate-800">{perm.label}</div>
                              <div className="text-[11px] text-slate-500">{perm.description}</div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t">
                <button type="button" onClick={() => setShowRoleModal(false)} className="px-4 py-2 text-sm border rounded-lg cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-navy-800 hover:bg-navy-900 text-white rounded-lg cursor-pointer">
                  {editingRole ? 'Save Role Permissions' : 'Create Role'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
