import { getEnvMongoUri } from './env.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs from 'sql.js/dist/sql-wasm-inline.js';
import { hashPassword } from './auth.js';
import { syncDuraFlowOfficialLists } from './duraFlowData.js';
import { POPULAR_PRODUCT_LINES, syncPopularOfficialLists } from './popularData.js';
import { DEFAULT_ROLES } from './permissions.js';
import { REWARD_MILESTONES_DEFAULTS, recalculatePlumberLoyalty } from './loyaltyEngine.js';

const __filename = import.meta.url
  ? fileURLToPath(import.meta.url)
  : path.resolve(process.cwd(), 'backend', 'db.js');
const __dirname = path.dirname(__filename);

const isServerlessRuntime = Boolean(process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT);
const effectiveDataRoot = process.env.ALHRSH_DATA_DIR || (isServerlessRuntime ? '/tmp/alhrsh' : null);

export const DATA_DIR = effectiveDataRoot ? path.join(effectiveDataRoot, 'data') : path.join(__dirname, 'data');
export const UPLOAD_DIR = effectiveDataRoot
  ? path.join(effectiveDataRoot, 'uploads', 'pricelists')
  : path.join(__dirname, 'uploads', 'pricelists');
export const DB_PATH = path.join(DATA_DIR, 'alhrsh.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const dirtyTables = new Set();
let suppressDirtyTracking = false;

function extractMutatedTables(sql) {
  const out = [];
  const matches = String(sql || '').matchAll(
    /\b(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM|REPLACE\s+INTO)\s+["`[]?([a-zA-Z_][a-zA-Z0-9_]*)["`\]]?/gi
  );
  for (const m of matches) {
    if (m[1]) out.push(m[1].toLowerCase());
  }
  return out;
}

export function setSuppressDirtyTracking(val) {
  suppressDirtyTracking = Boolean(val);
}

export function peekDirtyTables() {
  return [...dirtyTables];
}

export function clearDirtyTables(names = null) {
  if (!names) {
    dirtyTables.clear();
    return;
  }
  for (const n of names) dirtyTables.delete(n);
}

export function isMongoPrimaryMode() {
  return Boolean(getEnvMongoUri());
}

function sanitizeParams(args) {
  const flat = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  return flat.map((v) => {
    if (v === undefined || v === null) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'bigint') return Number(v);
    return v;
  });
}

class SqliteCompat {
  constructor(SqlModule, filePath, { readOnly = false } = {}) {
    this.SqlModule = SqlModule;
    this.filePath = filePath;
    this.readOnly = readOnly;
    this._inTx = false;
    this._txDirty = new Set();
    this._closed = false;

    const existing = filePath && fs.existsSync(filePath) ? fs.readFileSync(filePath) : null;
    this.raw = existing && existing.length > 0 ? new SqlModule.Database(existing) : new SqlModule.Database();
    this.raw.run('PRAGMA foreign_keys = ON;');
  }

  _recordMutation(sql) {
    if (suppressDirtyTracking || this.readOnly) return;
    const touched = extractMutatedTables(sql);
    for (const tbl of touched) {
      if (this._inTx) {
        this._txDirty.add(tbl);
      } else {
        dirtyTables.add(tbl);
      }
    }
  }

  _maybePersist() {
    if (this._closed || this.readOnly || !this.filePath || this._inTx) return;
    this.persist();
  }

  persist() {
    if (this._closed || this.readOnly || !this.filePath) return;
    const data = Buffer.from(this.raw.export());
    const tmpPath = `${this.filePath}.tmp`;
    try {
      fs.writeFileSync(tmpPath, data);
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      fs.writeFileSync(this.filePath, data);
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup
      }
    }
  }

  exec(sql) {
    const trimmed = String(sql || '').trim();
    if (!trimmed) return;
    if (/^BEGIN(?:\s+(?:DEFERRED|IMMEDIATE|EXCLUSIVE|TRANSACTION))?;?$/i.test(trimmed)) {
      this._inTx = true;
      this._txDirty.clear();
      this.raw.exec(trimmed);
      return;
    }
    if (/^(?:COMMIT|END)(?:\s+TRANSACTION)?;?$/i.test(trimmed)) {
      try {
        this.raw.exec(trimmed);
        for (const tbl of this._txDirty) dirtyTables.add(tbl);
      } finally {
        this._txDirty.clear();
        this._inTx = false;
      }
      this.persist();
      return;
    }
    if (/^ROLLBACK(?:\s+TRANSACTION)?;?$/i.test(trimmed)) {
      try {
        this.raw.exec(trimmed);
      } finally {
        this._txDirty.clear();
        this._inTx = false;
      }
      return;
    }
    this.raw.exec(trimmed);
    this._recordMutation(trimmed);
    if (!/^\s*(?:SELECT|PRAGMA\s+(?:table_info|foreign_keys|journal_mode))/i.test(trimmed)) {
      this._maybePersist();
    }
  }

  prepare(sql) {
    const self = this;
    const isMutatingSelect = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i.test(sql);
    return {
      run(...args) {
        const params = sanitizeParams(args);
        const stmt = self.raw.prepare(sql);
        try {
          if (params.length > 0) stmt.bind(params);
          while (stmt.step()) {
            // step through any RETURNING rows
          }
        } finally {
          stmt.free();
        }
        const changes = self.raw.getRowsModified();
        let lastInsertRowid = 0;
        const idStmt = self.raw.prepare('SELECT last_insert_rowid() AS id');
        try {
          if (idStmt.step()) {
            lastInsertRowid = Number(idStmt.getAsObject().id || 0);
          }
        } finally {
          idStmt.free();
        }
        self._recordMutation(sql);
        self._maybePersist();
        return { changes, lastInsertRowid };
      },
      get(...args) {
        const params = sanitizeParams(args);
        const stmt = self.raw.prepare(sql);
        let row = undefined;
        try {
          if (params.length > 0) stmt.bind(params);
          if (stmt.step()) {
            row = stmt.getAsObject();
          }
          while (stmt.step()) {
            // drain
          }
        } finally {
          stmt.free();
        }
        if (isMutatingSelect) {
          self._recordMutation(sql);
          self._maybePersist();
        }
        return row;
      },
      all(...args) {
        const params = sanitizeParams(args);
        const stmt = self.raw.prepare(sql);
        const rows = [];
        try {
          if (params.length > 0) stmt.bind(params);
          while (stmt.step()) {
            rows.push(stmt.getAsObject());
          }
        } finally {
          stmt.free();
        }
        if (isMutatingSelect) {
          self._recordMutation(sql);
          self._maybePersist();
        }
        return rows;
      },
    };
  }

  close() {
    if (this._closed) return;
    try {
      if (!this.readOnly && this.filePath && !this._inTx) {
        this.persist();
      }
    } catch {
      // ignore close persist errors
    }
    this._closed = true;
    this.raw.close();
  }
}

let SQL = null;
let db = null;
let dbInitPromise = null;
let dbSeeded = false;

export async function initSqlEngine() {
  if (SQL) return SQL;
  const loader = typeof initSqlJs === 'function' ? initSqlJs : initSqlJs?.default;
  SQL = await loader();
  return SQL;
}

export async function ensureDbReady() {
  if (db && dbSeeded) return db;
  if (!dbInitPromise) {
    dbInitPromise = (async () => {
      const SqlModule = await initSqlEngine();
      if (!db) {
        // When MONGODB_URI is active, run in-memory engine backed directly by MongoDB (and preload existing local DB once if present for seamless migration)
        const mongoPrimary = isMongoPrimaryMode();
        const diskPath = mongoPrimary ? null : DB_PATH;
        db = new SqliteCompat(SqlModule, diskPath);
        if (mongoPrimary && fs.existsSync(DB_PATH)) {
          try {
            const legacyBytes = fs.readFileSync(DB_PATH);
            if (legacyBytes.length > 0) {
              db.close();
              db = new SqliteCompat(SqlModule, null);
              db.raw = new SqlModule.Database(legacyBytes);
              db.raw.run('PRAGMA foreign_keys = ON;');
            }
          } catch {
            // Fallback to clean memory seed
          }
        }
        db.exec('PRAGMA foreign_keys = ON;');
      }
      if (!dbSeeded) {
        seedIfEmpty();
        dbSeeded = true;
      }
      return db;
    })();
  }
  return dbInitPromise;
}

export function getDb() {
  if (!db) {
    throw new Error('Database not initialized yet; await ensureDbReady() first.');
  }
  return db;
}

export function reopenDb() {
  if (!SQL) {
    throw new Error('SQLite WASM engine not initialized yet; await ensureDbReady() first.');
  }
  try {
    if (db) db.close();
  } catch {
    // ignore
  }
  db = new SqliteCompat(SQL, DB_PATH);
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema();
  db.persist();
  return db;
}

export function exportDbBackup(destPath) {
  const active = getDb();
  active.persist();
  const data = Buffer.from(active.raw.export());
  fs.writeFileSync(destPath, data);
}

export function inspectSqliteBackupTables(filePath) {
  if (!SQL) throw new Error('SQLite engine not ready');
  const testDb = new SqliteCompat(SQL, filePath, { readOnly: true });
  try {
    return testDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name);
  } finally {
    testDb.close();
  }
}

export function logAudit(user, action, entityType, entityId, summary, details = null) {
  try {
    db.prepare(
      `INSERT INTO audit_logs (user_id, username, user_role, action, entity_type, entity_id, summary, details_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      user?.id ?? null,
      user?.username ?? 'system',
      user?.role ?? 'System',
      action,
      entityType,
      entityId ? String(entityId) : null,
      summary,
      details ? JSON.stringify(details) : null
    );
  } catch (err) {
    console.error('Audit log write failed:', err.message);
  }
}

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      email TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      permissions_json TEXT NOT NULL DEFAULT '[]',
      is_system INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS company_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      company_name TEXT NOT NULL,
      tagline TEXT,
      address TEXT,
      phone TEXT,
      email TEXT,
      tax_number TEXT,
      currency_symbol TEXT NOT NULL DEFAULT 'Rs.',
      invoice_prefix TEXT NOT NULL DEFAULT 'INV',
      next_invoice_number INTEGER NOT NULL DEFAULT 1001,
      quotation_prefix TEXT NOT NULL DEFAULT 'QTN',
      next_quotation_number INTEGER NOT NULL DEFAULT 1001,
      invoice_footer_note TEXT,
      quotation_footer_note TEXT,
      allow_operator_price_override INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS brands (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      code TEXT NOT NULL UNIQUE,
      description TEXT,
      contact_info TEXT,
      default_discount_pct REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      parent_type TEXT NOT NULL CHECK(parent_type IN ('Sanitary', 'Electrical', 'General')),
      description TEXT,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS universal_products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      upc TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category_id INTEGER REFERENCES categories(id),
      size TEXT,
      angle_or_spec TEXT,
      material TEXT,
      unit TEXT NOT NULL DEFAULT 'Pcs',
      description TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS brand_product_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(brand_id, name)
    );

    CREATE INDEX IF NOT EXISTS idx_bpl_brand ON brand_product_lines(brand_id);

    CREATE TABLE IF NOT EXISTS brand_products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      brand_id INTEGER NOT NULL REFERENCES brands(id),
      product_line_id INTEGER REFERENCES brand_product_lines(id),
      universal_product_id INTEGER REFERENCES universal_products(id),
      brand_product_name TEXT NOT NULL,
      brand_sku TEXT NOT NULL,
      category_id INTEGER REFERENCES categories(id),
      size TEXT,
      specification TEXT,
      unit TEXT NOT NULL DEFAULT 'Pcs',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(brand_id, brand_sku)
    );

    CREATE INDEX IF NOT EXISTS idx_brand_products_upc ON brand_products(universal_product_id);
    CREATE INDEX IF NOT EXISTS idx_brand_products_brand ON brand_products(brand_id);

    CREATE TABLE IF NOT EXISTS price_lists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      brand_id INTEGER NOT NULL REFERENCES brands(id),
      product_line_id INTEGER REFERENCES brand_product_lines(id),
      name TEXT NOT NULL,
      effective_date TEXT NOT NULL,
      import_date TEXT NOT NULL DEFAULT (datetime('now')),
      source_filename TEXT,
      stored_file_path TEXT,
      default_discount_pct_snapshot REAL NOT NULL DEFAULT 0,
      notes TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS price_list_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      price_list_id INTEGER NOT NULL REFERENCES price_lists(id) ON DELETE CASCADE,
      brand_product_id INTEGER NOT NULL REFERENCES brand_products(id),
      list_price REAL NOT NULL CHECK(list_price >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(price_list_id, brand_product_id)
    );

    CREATE INDEX IF NOT EXISTS idx_pli_pl ON price_list_items(price_list_id);

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      company_name TEXT,
      phone TEXT,
      email TEXT,
      address TEXT,
      city TEXT,
      tax_id TEXT,
      opening_balance REAL NOT NULL DEFAULT 0,
      notes TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customer_brand_discounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
      discount_pct REAL NOT NULL CHECK(discount_pct >= 0 AND discount_pct <= 100),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(customer_id, brand_id)
    );

    CREATE TABLE IF NOT EXISTS price_list_customer_discounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      price_list_id INTEGER NOT NULL REFERENCES price_lists(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      discount_pct REAL NOT NULL CHECK(discount_pct >= 0 AND discount_pct <= 100),
      UNIQUE(price_list_id, customer_id)
    );

    CREATE TABLE IF NOT EXISTS quotations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quotation_number TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      brand_id INTEGER NOT NULL REFERENCES brands(id),
      price_list_id INTEGER NOT NULL REFERENCES price_lists(id),
      status TEXT NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft', 'Sent', 'Approved', 'Converted', 'Cancelled')),
      applied_discount_pct REAL NOT NULL DEFAULT 0,
      subtotal_list_amount REAL NOT NULL DEFAULT 0,
      total_discount_amount REAL NOT NULL DEFAULT 0,
      grand_total REAL NOT NULL DEFAULT 0,
      notes TEXT,
      valid_until TEXT,
      source_quotation_id INTEGER REFERENCES quotations(id),
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS quotation_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quotation_id INTEGER NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      brand_product_id INTEGER REFERENCES brand_products(id),
      universal_product_id INTEGER REFERENCES universal_products(id),
      product_name TEXT NOT NULL,
      brand_name TEXT,
      unit TEXT NOT NULL DEFAULT 'Pcs',
      quantity REAL NOT NULL,
      list_price REAL NOT NULL,
      discount_pct REAL NOT NULL,
      discounted_unit_price REAL NOT NULL,
      line_total REAL NOT NULL,
      is_manual_price INTEGER NOT NULL DEFAULT 0,
      resolution_type TEXT NOT NULL DEFAULT 'standard' CHECK(resolution_type IN ('standard', 'kept_original', 'alternative', 'excluded')),
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT NOT NULL UNIQUE,
      quotation_id INTEGER REFERENCES quotations(id),
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      brand_id INTEGER NOT NULL REFERENCES brands(id),
      price_list_id INTEGER NOT NULL REFERENCES price_lists(id),
      applied_discount_pct REAL NOT NULL DEFAULT 0,
      subtotal_list_amount REAL NOT NULL DEFAULT 0,
      total_discount_amount REAL NOT NULL DEFAULT 0,
      grand_total REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'Unpaid' CHECK(payment_status IN ('Unpaid', 'Partial', 'Paid')),
      notes TEXT,
      invoice_date TEXT NOT NULL DEFAULT (date('now')),
      due_date TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      brand_product_id INTEGER REFERENCES brand_products(id),
      universal_product_id INTEGER REFERENCES universal_products(id),
      product_name TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'Pcs',
      quantity REAL NOT NULL,
      list_price REAL NOT NULL,
      discount_pct REAL NOT NULL,
      discounted_unit_price REAL NOT NULL,
      line_total REAL NOT NULL,
      is_manual_price INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      invoice_id INTEGER REFERENCES invoices(id),
      amount REAL NOT NULL CHECK(amount > 0),
      payment_date TEXT NOT NULL DEFAULT (date('now')),
      method TEXT NOT NULL DEFAULT 'Cash',
      reference TEXT,
      notes TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS shop_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category_id INTEGER REFERENCES categories(id),
      size TEXT,
      specification TEXT,
      unit TEXT NOT NULL DEFAULT 'Pcs',
      cost_price REAL NOT NULL DEFAULT 0,
      selling_price REAL NOT NULL DEFAULT 0,
      default_discount_pct REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS plumbers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
      plumber_code TEXT NOT NULL UNIQUE,
      referral_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      mobile_number TEXT NOT NULL,
      address TEXT DEFAULT '',
      profile_picture TEXT DEFAULT '',
      registration_date TEXT NOT NULL DEFAULT (date('now')),
      membership_level TEXT NOT NULL DEFAULT 'Bronze' CHECK(membership_level IN ('Bronze', 'Silver', 'Gold', 'Platinum')),
      account_status TEXT NOT NULL DEFAULT 'Active' CHECK(account_status IN ('Active', 'Inactive', 'Suspended')),
      lifetime_referred_sales REAL NOT NULL DEFAULT 0,
      carry_forward_sales REAL NOT NULL DEFAULT 0,
      total_earned_points INTEGER NOT NULL DEFAULT 0,
      redeemed_points INTEGER NOT NULL DEFAULT 0,
      available_points INTEGER NOT NULL DEFAULT 0,
      referred_customers_count INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS referred_sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER UNIQUE REFERENCES invoices(id) ON DELETE SET NULL,
      invoice_number TEXT NOT NULL UNIQUE,
      invoice_date TEXT NOT NULL DEFAULT (date('now')),
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      customer_name TEXT NOT NULL,
      customer_mobile TEXT DEFAULT '',
      is_genuine_referral INTEGER NOT NULL DEFAULT 1,
      plumber_id INTEGER NOT NULL REFERENCES plumbers(id),
      plumber_code_snapshot TEXT NOT NULL,
      referral_code_snapshot TEXT NOT NULL,
      total_invoice_amount REAL NOT NULL DEFAULT 0,
      eligible_sales_amount REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'Unpaid' CHECK(payment_status IN ('Unpaid', 'Partial', 'Paid')),
      transaction_status TEXT NOT NULL DEFAULT 'Pending' CHECK(transaction_status IN ('Pending', 'Verified', 'Cancelled', 'Returned')),
      points_earned INTEGER NOT NULL DEFAULT 0,
      points_credited INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      verified_by INTEGER REFERENCES users(id),
      verified_at TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_ref_sales_plumber ON referred_sales(plumber_id);
    CREATE INDEX IF NOT EXISTS idx_ref_sales_date ON referred_sales(invoice_date);

    CREATE TABLE IF NOT EXISTS reward_milestones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      required_points INTEGER NOT NULL UNIQUE,
      shopping_credit REAL NOT NULL,
      description TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS reward_redemptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plumber_id INTEGER NOT NULL REFERENCES plumbers(id) ON DELETE CASCADE,
      milestone_id INTEGER NOT NULL REFERENCES reward_milestones(id),
      required_points INTEGER NOT NULL,
      reward_value REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'Approved', 'Rejected')),
      plumber_notes TEXT DEFAULT '',
      admin_notes TEXT DEFAULT '',
      requested_at TEXT NOT NULL DEFAULT (datetime('now')),
      reviewed_by INTEGER REFERENCES users(id),
      reviewed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_redemptions_plumber ON reward_redemptions(plumber_id);

    CREATE TABLE IF NOT EXISTS points_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plumber_id INTEGER NOT NULL REFERENCES plumbers(id) ON DELETE CASCADE,
      referred_sale_id INTEGER REFERENCES referred_sales(id) ON DELETE SET NULL,
      redemption_id INTEGER REFERENCES reward_redemptions(id) ON DELETE SET NULL,
      entry_type TEXT NOT NULL CHECK(entry_type IN ('EARN', 'REVERSAL', 'REDEEM', 'ADJUSTMENT')),
      points INTEGER NOT NULL,
      eligible_amount REAL NOT NULL DEFAULT 0,
      description TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_points_ledger_plumber ON points_ledger(plumber_id);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      username TEXT NOT NULL,
      user_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      summary TEXT NOT NULL,
      details_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Reusable Supplier Account & Incentive Management Module (Dura Flow & future companies)
    CREATE TABLE IF NOT EXISTS supplier_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      brand_id INTEGER REFERENCES brands(id) ON DELETE SET NULL,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL UNIQUE,
      default_fixed_discount_pct REAL NOT NULL DEFAULT 20,
      eligible_categories_label TEXT NOT NULL DEFAULT 'uPVC & PPRC Items',
      non_eligible_categories_label TEXT NOT NULL DEFAULT 'Water Tanks, Flush Tanks, Manhole Covers, Garden Pipes, Other Items',
      opening_balance REAL NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS supplier_invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id INTEGER NOT NULL REFERENCES supplier_accounts(id) ON DELETE CASCADE,
      invoice_date TEXT NOT NULL DEFAULT (date('now')),
      invoice_number TEXT NOT NULL,
      gross_amount REAL NOT NULL DEFAULT 0,
      fixed_discount_pct REAL NOT NULL DEFAULT 0,
      fixed_discount_amount REAL NOT NULL DEFAULT 0,
      net_amount REAL NOT NULL DEFAULT 0,
      upvc_pprc_amount REAL NOT NULL DEFAULT 0,
      upvc_pprc_discount_pct REAL NOT NULL DEFAULT 0,
      upvc_pprc_discount_amount REAL NOT NULL DEFAULT 0,
      water_tanks_amount REAL NOT NULL DEFAULT 0,
      water_tanks_discount_pct REAL NOT NULL DEFAULT 0,
      water_tanks_discount_amount REAL NOT NULL DEFAULT 0,
      other_items_amount REAL NOT NULL DEFAULT 0,
      other_items_discount_pct REAL NOT NULL DEFAULT 0,
      other_items_discount_amount REAL NOT NULL DEFAULT 0,
      other_items_subtype TEXT DEFAULT '',
      delivery_method TEXT NOT NULL DEFAULT 'Company Delivered',
      delivery_date TEXT DEFAULT '',
      delivery_charges REAL NOT NULL DEFAULT 0,
      delivery_notes TEXT DEFAULT '',
      issue_status TEXT NOT NULL DEFAULT 'Clear',
      ledger_matched INTEGER NOT NULL DEFAULT 0,
      reconciliation_status TEXT NOT NULL DEFAULT 'Pending Verification',
      reconciliation_notes TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(supplier_id, invoice_number)
    );
    CREATE INDEX IF NOT EXISTS idx_supp_inv_supplier_date ON supplier_invoices(supplier_id, invoice_date);

    CREATE TABLE IF NOT EXISTS supplier_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id INTEGER NOT NULL REFERENCES supplier_accounts(id) ON DELETE CASCADE,
      payment_date TEXT NOT NULL DEFAULT (date('now')),
      amount REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'Bank Transfer',
      reference_number TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      ledger_deducted INTEGER NOT NULL DEFAULT 0,
      verification_status TEXT NOT NULL DEFAULT 'Pending Verification',
      reconciliation_status TEXT NOT NULL DEFAULT 'Pending Verification',
      reconciliation_notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_supp_pay_supplier_date ON supplier_payments(supplier_id, payment_date);

    CREATE TABLE IF NOT EXISTS supplier_incentives (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id INTEGER NOT NULL REFERENCES supplier_accounts(id) ON DELETE CASCADE,
      incentive_date TEXT NOT NULL DEFAULT (date('now')),
      period_type TEXT NOT NULL DEFAULT 'Month',
      period_label TEXT NOT NULL DEFAULT '',
      period_start TEXT DEFAULT '',
      period_end TEXT DEFAULT '',
      eligible_sales_snapshot REAL NOT NULL DEFAULT 0,
      amount REAL NOT NULL DEFAULT 0,
      reference_number TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending',
      linked_invoice_id INTEGER REFERENCES supplier_invoices(id) ON DELETE SET NULL,
      reconciliation_matched INTEGER NOT NULL DEFAULT 0,
      reconciliation_notes TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_supp_inc_supplier_date ON supplier_incentives(supplier_id, incentive_date);

    CREATE TABLE IF NOT EXISTS supplier_adjustments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id INTEGER NOT NULL REFERENCES supplier_accounts(id) ON DELETE CASCADE,
      adjustment_date TEXT NOT NULL DEFAULT (date('now')),
      adjustment_type TEXT NOT NULL DEFAULT 'Credit',
      amount REAL NOT NULL DEFAULT 0,
      reference_number TEXT DEFAULT '',
      description TEXT NOT NULL,
      incentive_id INTEGER REFERENCES supplier_incentives(id) ON DELETE SET NULL,
      reconciliation_status TEXT NOT NULL DEFAULT 'Matched',
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_supp_adj_supplier_date ON supplier_adjustments(supplier_id, adjustment_date);
  `);

  // Safe migrations for existing databases
  const ensureColumn = (table, column, definition) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  };
  ensureColumn('brand_products', 'product_line_id', 'INTEGER REFERENCES brand_product_lines(id)');
  ensureColumn('price_lists', 'product_line_id', 'INTEGER REFERENCES brand_product_lines(id)');
  ensureColumn('quotation_items', 'is_shop_item', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('quotation_items', 'shop_item_id', 'INTEGER REFERENCES shop_items(id)');
  ensureColumn('invoice_items', 'is_shop_item', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('invoice_items', 'shop_item_id', 'INTEGER REFERENCES shop_items(id)');
  ensureColumn('quotations', 'walkin_name', 'TEXT');
  ensureColumn('quotations', 'walkin_phone', 'TEXT');
  ensureColumn('invoices', 'walkin_name', 'TEXT');
  ensureColumn('invoices', 'walkin_phone', 'TEXT');
  ensureColumn('company_settings', 'gemini_api_key', 'TEXT');
  ensureColumn('company_settings', 'mongodb_uri', 'TEXT');
  ensureColumn('company_settings', 'mongodb_db_name', "TEXT DEFAULT 'alhrsh'");
  ensureColumn('company_settings', 'mongodb_atlas_project_url', "TEXT DEFAULT 'https://cloud.mongodb.com/v2/6b0fbc5875abf5808e96c518#/settings/groupSettings'");
  ensureColumn('company_settings', 'mongodb_auto_sync', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('company_settings', 'mongodb_last_sync_at', 'TEXT');
  ensureColumn('company_settings', 'mongodb_last_sync_status', 'TEXT');
  ensureColumn('invoices', 'plumber_id', 'INTEGER REFERENCES plumbers(id)');
  ensureColumn('invoices', 'referral_code', 'TEXT');
  ensureColumn('invoices', 'eligible_sales_amount', 'REAL');
  ensureColumn('invoices', 'referral_verified', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('referred_sales', 'returned_amount', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('users', 'token_version', 'INTEGER NOT NULL DEFAULT 1');

  // Remove legacy CHECK(role IN (...)) constraint on users so custom roles work seamlessly
  const usersSqlRow = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get();
  if (usersSqlRow?.sql && /CHECK\s*\(/i.test(usersSqlRow.sql)) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN');
    try {
      db.exec(`
        CREATE TABLE users_migrated (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE,
          full_name TEXT NOT NULL,
          email TEXT,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO users_migrated (id, username, full_name, email, password_hash, role, is_active, created_at)
        SELECT id, username, full_name, email, password_hash, role, is_active, created_at FROM users;
        DROP TABLE users;
        ALTER TABLE users_migrated RENAME TO users;
      `);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  // Seed default system roles if missing
  const insRole = db.prepare(
    `INSERT OR IGNORE INTO roles (name, description, permissions_json, is_system) VALUES (?, ?, ?, ?)`
  );
  for (const r of DEFAULT_ROLES) {
    insRole.run(r.name, r.description, JSON.stringify(r.permissions), r.is_system);
  }
}

export function ensureBrandProductLinesBackfill() {
  const ensureLine = (brandId, name, description = '') => {
    const existing = db
      .prepare('SELECT id FROM brand_product_lines WHERE brand_id = ? AND LOWER(name) = LOWER(?)')
      .get(brandId, name);
    if (existing) return existing.id;
    return Number(
      db
        .prepare('INSERT INTO brand_product_lines (brand_id, name, description, is_active) VALUES (?, ?, ?, 1)')
        .run(brandId, name, description).lastInsertRowid
    );
  };

  const defaultsByBrandName = {
    'Dura Flow': [
      ['PPRC Pipes & Fittings', 'PPRC pipes, sockets, elbows, tees, valves, clamps'],
      ['uPVC Pipes & Fittings', 'uPVC drainage/pressure pipes, elbows, tees, traps, solvent bond'],
      ['Electric Conduit Pipes & Fittings', 'BS-6099 electric conduit pipes, bends, wall/fan/light boxes'],
      ['Water Tanks', 'Overhead and underground water storage tanks'],
      ['Flush Tanks', 'WC flush tanks and cistern fittings'],
      ['Manhole Covers', 'Heavy-duty manhole covers and frames'],
    ],
    Popular: POPULAR_PRODUCT_LINES,
    'Dura Max': [['uPVC Pipes & Fittings', 'uPVC heavy-duty pipes and fittings']],
    'Master Sanitary': [['Valves & Brass Fittings', 'Brass ball valves, gate valves, and sanitary taps']],
    'Pakistan Cables': [['Cables & Breakers', 'Copper wiring cables and MCB circuit breakers']],
    'Schneider Electric': [['Switches & Switchgear', 'Modular switches, sockets, and MCB switchgear']],
  };

  const allBrands = db.prepare('SELECT id, name FROM brands').all();
  for (const b of allBrands) {
    const defs = defaultsByBrandName[b.name];
    if (defs) {
      for (const [lineName, desc] of defs) {
        ensureLine(b.id, lineName, desc);
      }
    }

    if (b.name === 'Dura Flow') {
      const pprcId = ensureLine(b.id, 'PPRC Pipes & Fittings');
      const upvcId = ensureLine(b.id, 'uPVC Pipes & Fittings');
      const condId = ensureLine(b.id, 'Electric Conduit Pipes & Fittings');

      db.prepare(`UPDATE brand_products SET product_line_id = ? WHERE brand_id = ? AND product_line_id IS NULL AND brand_sku LIKE 'DF-PPRC-%'`).run(pprcId, b.id);
      db.prepare(`UPDATE brand_products SET product_line_id = ? WHERE brand_id = ? AND product_line_id IS NULL AND brand_sku LIKE 'DF-UPVC-%'`).run(upvcId, b.id);
      db.prepare(`UPDATE brand_products SET product_line_id = ? WHERE brand_id = ? AND product_line_id IS NULL AND brand_sku LIKE 'DF-COND-%'`).run(condId, b.id);

      db.prepare(`UPDATE price_lists SET product_line_id = ? WHERE brand_id = ? AND product_line_id IS NULL AND LOWER(name) LIKE '%pprc%'`).run(pprcId, b.id);
      db.prepare(`UPDATE price_lists SET product_line_id = ? WHERE brand_id = ? AND product_line_id IS NULL AND LOWER(name) LIKE '%upvc%'`).run(upvcId, b.id);
      db.prepare(`UPDATE price_lists SET product_line_id = ? WHERE brand_id = ? AND product_line_id IS NULL AND LOWER(name) LIKE '%conduit%'`).run(condId, b.id);
    }

    if (b.name === 'Popular') {
      const legacy = db.prepare("SELECT id FROM brand_product_lines WHERE brand_id = ? AND name = 'uPVC Pipes & Fittings'").get(b.id);
      if (legacy) {
        const used =
          db.prepare('SELECT COUNT(*) AS c FROM brand_products WHERE product_line_id = ?').get(legacy.id).c +
          db.prepare('SELECT COUNT(*) AS c FROM price_lists WHERE product_line_id = ?').get(legacy.id).c;
        if (used === 0) db.prepare('DELETE FROM brand_product_lines WHERE id = ?').run(legacy.id);
      }
    }

    const unlinkedProdCount = db.prepare('SELECT COUNT(*) AS c FROM brand_products WHERE brand_id = ? AND product_line_id IS NULL').get(b.id).c;
    const unlinkedPlCount = db.prepare('SELECT COUNT(*) AS c FROM price_lists WHERE brand_id = ? AND product_line_id IS NULL').get(b.id).c;
    if (unlinkedProdCount > 0 || unlinkedPlCount > 0) {
      const firstLine = db.prepare('SELECT id FROM brand_product_lines WHERE brand_id = ? ORDER BY id LIMIT 1').get(b.id);
      const fallbackId = firstLine ? firstLine.id : ensureLine(b.id, 'General Products', `Standard ${b.name} product range`);
      db.prepare('UPDATE brand_products SET product_line_id = ? WHERE brand_id = ? AND product_line_id IS NULL').run(fallbackId, b.id);
      db.prepare('UPDATE price_lists SET product_line_id = ? WHERE brand_id = ? AND product_line_id IS NULL').run(fallbackId, b.id);
    }
  }
}

function seedShopItemsIfEmpty() {
  const count = db.prepare('SELECT COUNT(*) AS c FROM shop_items').get().c;
  if (count > 0) return;

  const catPipe = db.prepare("SELECT id FROM categories WHERE parent_type = 'Sanitary' ORDER BY id LIMIT 1").get()?.id || null;
  const catElec = db.prepare("SELECT id FROM categories WHERE parent_type = 'Electrical' ORDER BY id LIMIT 1").get()?.id || null;

  const ins = db.prepare(
    `INSERT INTO shop_items (sku, name, category_id, size, specification, unit, cost_price, selling_price, default_discount_pct)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  ins.run('SHOP-BN-050', 'Barrel Nipple 1/2 Inch (Brass)', catPipe, '1/2 Inch', 'Heavy Brass', 'Pcs', 110, 140, 0);
  ins.run('SHOP-BN-075', 'Barrel Nipple 3/4 Inch (Brass)', catPipe, '3/4 Inch', 'Heavy Brass', 'Pcs', 150, 190, 0);
  ins.run('SHOP-PH-004', 'Pipe Hook / Clamp 4 Inch', catPipe, '4 Inch', 'Heavy GI Clamp', 'Pcs', 45, 65, 0);
  ins.run('SHOP-PH-003', 'Pipe Hook / Clamp 3 Inch', catPipe, '3 Inch', 'Heavy GI Clamp', 'Pcs', 35, 50, 0);
  ins.run('SHOP-TT-001', 'PTFE Teflon Tape (12mm)', catPipe, '12mm', 'Thread Seal Tape', 'Roll', 30, 45, 0);
  ins.run('SHOP-SC-100', 'uPVC Solvent Cement (100ml)', catPipe, '100ml', 'Fast Weld Adhesive', 'Tin', 170, 220, 0);
  ins.run('SHOP-RP-100', 'Steel Screws & Rawal Plugs (Box)', catPipe, 'Standard', '100 Pcs Pack', 'Box', 260, 350, 0);
  ins.run('SHOP-ET-001', 'PVC Electrical Insulation Tape', catElec, 'Standard', 'Flame Retardant', 'Roll', 40, 60, 0);
}

function seedLoyaltyIfEmpty() {
  // Always ensure official reward milestones exist
  const insMilestone = db.prepare(
    `INSERT OR IGNORE INTO reward_milestones (title, required_points, shopping_credit, description, sort_order, is_active)
     VALUES (?, ?, ?, ?, ?, 1)`
  );
  for (const m of REWARD_MILESTONES_DEFAULTS) {
    insMilestone.run(m.title, m.required_points, m.shopping_credit, m.description, m.sort_order);
  }

  // Ensure Manager role in existing DB includes manage_loyalty
  const mgrRole = db.prepare("SELECT id, permissions_json FROM roles WHERE name = 'Manager'").get();
  if (mgrRole) {
    try {
      const perms = JSON.parse(mgrRole.permissions_json || '[]');
      if (Array.isArray(perms) && !perms.includes('manage_loyalty')) {
        perms.push('manage_loyalty');
        db.prepare('UPDATE roles SET permissions_json = ? WHERE id = ?').run(JSON.stringify(perms), mgrRole.id);
      }
    } catch {
      // ignore
    }
  }

  const plumberCount = db.prepare('SELECT COUNT(*) AS c FROM plumbers').get().c;
  if (plumberCount > 0) return;

  const insUser = db.prepare(
    `INSERT OR IGNORE INTO users (username, full_name, email, password_hash, role, is_active)
     VALUES (?, ?, ?, ?, 'Plumber', ?)`
  );
  const getUser = db.prepare('SELECT id FROM users WHERE username = ?');
  const insPlumber = db.prepare(
    `INSERT INTO plumbers (
      user_id, plumber_code, referral_code, full_name, mobile_number, address,
      profile_picture, registration_date, account_status, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const samplePlumbers = [
    {
      username: 'ahmed',
      code: 'PLB-1001',
      ref: 'REF-1001',
      name: 'Ahmed Raza',
      mobile: '+92 300 4128901',
      address: 'House 14, Block C, Model Town, Lahore',
      regDate: '2026-07-05',
      status: 'Active',
      notes: 'Lead sanitary & PPRC installer — Model Town & Gulberg zone',
    },
    {
      username: 'kamran',
      code: 'PLB-1002',
      ref: 'REF-1002',
      name: 'Kamran Siddiqui',
      mobile: '+92 321 9045123',
      address: 'Street 7, Johar Town Phase II, Lahore',
      regDate: '2026-07-18',
      status: 'Active',
      notes: 'Commercial plumbing contractor (Platinum tier partner)',
    },
    {
      username: 'zubair',
      code: 'PLB-1003',
      ref: 'REF-1003',
      name: 'Zubair Khan',
      mobile: '+92 333 7812340',
      address: 'Main Boulevard, DHA Phase 5, Lahore',
      regDate: '2026-08-12',
      status: 'Active',
      notes: 'Residential bathrooms & water tank specialist',
    },
    {
      username: 'imran',
      code: 'PLB-1004',
      ref: 'REF-1004',
      name: 'Imran Qureshi',
      mobile: '+92 345 6623190',
      address: 'Circular Road, Iqbal Town, Lahore',
      regDate: '2026-09-22',
      status: 'Active',
      notes: 'uPVC drainage & concealed cistern installer',
    },
    {
      username: 'salman',
      code: 'PLB-1005',
      ref: 'REF-1005',
      name: 'Salman Tariq',
      mobile: '+92 312 8854321',
      address: 'Sector F-10, Islamabad',
      regDate: '2026-10-14',
      status: 'Active',
      notes: 'New registered sanitary plumber',
    },
    {
      username: 'nadeem',
      code: 'PLB-1006',
      ref: 'REF-1006',
      name: 'Nadeem Abbas',
      mobile: '+92 301 5541122',
      address: 'Samanabad Main Market, Lahore',
      regDate: '2026-11-03',
      status: 'Suspended',
      notes: 'Temporarily suspended pending referral verification audit',
    },
  ];

  const plumberIds = {};
  for (const p of samplePlumbers) {
    insUser.run(p.username, p.name, `${p.username}@plumber.alhrsh.pk`, hashPassword('plumber123'), p.status === 'Active' ? 1 : 0);
    const u = getUser.get(p.username);
    const info = insPlumber.run(
      u?.id ?? null,
      p.code,
      p.ref,
      p.name,
      p.mobile,
      p.address,
      '',
      p.regDate,
      p.status,
      p.notes
    );
    plumberIds[p.code] = Number(info.lastInsertRowid);
  }

  const insSale = db.prepare(
    `INSERT INTO referred_sales (
      invoice_number, invoice_date, customer_name, customer_mobile, is_genuine_referral,
      plumber_id, plumber_code_snapshot, referral_code_snapshot,
      total_invoice_amount, eligible_sales_amount, payment_status, transaction_status,
      notes, verified_by, verified_at, created_by
    ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );

  // Sample referred sales (Ahmed PLB-1001 sums to exactly Rs. 375,000 verified paid = 3,750 pts, Silver tier)
  const sampleSales = [
    // Ahmed (PLB-1001): 65,000 + 85,000 + 95,000 + 130,000 = 375,000 verified paid (plus 1 pending & 1 returned)
    ['LOY-2001', '2026-08-10', 'Ch. Naveed Akhtar', '+92 300 1122334', 'PLB-1001', 'REF-1001', 68000, 65000, 'Paid', 'Verified', 'Dura Flow PPRC full house piping'],
    ['LOY-2002', '2026-09-14', 'Mrs. Sadia Farooq', '+92 321 2233445', 'PLB-1001', 'REF-1001', 85000, 85000, 'Paid', 'Verified', 'Bathroom sanitary ware & uPVC lot'],
    ['LOY-2003', '2026-10-20', 'Mian Khalid Mehmood', '+92 333 3344556', 'PLB-1001', 'REF-1001', 102000, 95000, 'Paid', 'Verified', 'Double-story drainage & water tanks'],
    ['LOY-2004', '2026-12-06', 'Haji Bashir Ahmad', '+92 345 4455667', 'PLB-1001', 'REF-1001', 135000, 130000, 'Paid', 'Verified', 'Master sanitary valves & PPRC'],
    ['LOY-2005', '2026-12-15', 'Rana Waqas', '+92 301 9988776', 'PLB-1001', 'REF-1001', 42000, 40000, 'Paid', 'Pending', 'Awaiting Admin referral confirmation'],
    ['LOY-2006', '2026-11-18', 'Saadullah Khan', '+92 322 7766554', 'PLB-1001', 'REF-1001', 25000, 25000, 'Paid', 'Returned', 'Goods returned — points reversed'],

    // Kamran (PLB-1002): Platinum (>= 1,000,000) -> 1,125,000 verified paid = 11,250 pts
    ['LOY-2007', '2026-07-24', 'Al-Fatah Commercial Plaza', '+92 321 5500112', 'PLB-1002', 'REF-1002', 360000, 350000, 'Paid', 'Verified', 'Commercial plaza Phase 1 piping'],
    ['LOY-2008', '2026-09-09', 'Beacon Housing Society', '+92 300 6611223', 'PLB-1002', 'REF-1002', 425000, 425000, 'Paid', 'Verified', 'Main sewer & PPRC lines'],
    ['LOY-2009', '2026-11-28', 'Grand City Suites', '+92 333 7722334', 'PLB-1002', 'REF-1002', 350000, 350000, 'Paid', 'Verified', 'Sanitary fixtures & concealed cisterns'],

    // Zubair (PLB-1003): Gold (>= 500,000) -> 620,450 verified paid = 6,204 pts + Rs. 50 carry-forward
    ['LOY-2010', '2026-08-22', 'Col. (R) Tariq Aziz', '+92 334 8833445', 'PLB-1003', 'REF-1003', 280000, 280000, 'Paid', 'Verified', 'DHA villa sanitary package'],
    ['LOY-2011', '2026-10-11', 'Dr. Amna Shah', '+92 300 9944556', 'PLB-1003', 'REF-1003', 210450, 210450, 'Paid', 'Verified', 'Complete bathroom fittings & PPRC'],
    ['LOY-2012', '2026-12-03', 'Bilal Residency', '+92 321 1055667', 'PLB-1003', 'REF-1003', 130000, 130000, 'Paid', 'Verified', 'Roof water tank & pressure pump lot'],
    ['LOY-2013', '2026-12-16', 'Hamza Developers', '+92 345 2066778', 'PLB-1003', 'REF-1003', 95000, 95000, 'Partial', 'Verified', 'Partial payment received; points credit on Full Paid'],

    // Imran (PLB-1004): Silver (245,000)
    ['LOY-2014', '2026-09-29', 'Hassan Enterprises', '+92 313 3077889', 'PLB-1004', 'REF-1004', 145000, 145000, 'Paid', 'Verified', 'Popular uPVC pipes & fittings'],
    ['LOY-2015', '2026-11-12', 'Zafar Builders', '+92 322 4088990', 'PLB-1004', 'REF-1004', 100000, 100000, 'Paid', 'Verified', 'Sanitary hardware & brass valves'],

    // Salman (PLB-1005): Bronze (118,550)
    ['LOY-2016', '2026-10-28', 'Usman Ali', '+92 312 5099001', 'PLB-1005', 'REF-1005', 68550, 68550, 'Paid', 'Verified', 'Home renovation plumbing'],
    ['LOY-2017', '2026-12-09', 'Fawad Ahmed', '+92 302 6100112', 'PLB-1005', 'REF-1005', 50000, 50000, 'Paid', 'Verified', 'Bath accessories & fittings'],
  ];

  for (const s of sampleSales) {
    const isVerified = s[11] === 'Verified';
    insSale.run(
      s[0],
      s[1],
      s[2],
      s[3],
      plumberIds[s[4]],
      s[4],
      s[5],
      s[6],
      s[7],
      s[8],
      s[9],
      s[10],
      isVerified ? 1 : null,
      isVerified ? `${s[1]} 14:00:00` : null
    );
  }

  // Sample redemptions
  const m1000 = db.prepare('SELECT * FROM reward_milestones WHERE required_points = 1000').get();
  const m2500 = db.prepare('SELECT * FROM reward_milestones WHERE required_points = 2500').get();
  const m5000 = db.prepare('SELECT * FROM reward_milestones WHERE required_points = 5000').get();

  if (m5000 && plumberIds['PLB-1002']) {
    const redInfo = db
      .prepare(
        `INSERT INTO reward_redemptions (plumber_id, milestone_id, required_points, reward_value, status, plumber_notes, admin_notes, requested_at, reviewed_by, reviewed_at)
         VALUES (?, ?, ?, ?, 'Approved', ?, ?, '2026-11-30 11:00:00', 1, '2026-11-30 15:30:00')`
      )
      .run(plumberIds['PLB-1002'], m5000.id, m5000.required_points, m5000.shopping_credit, 'Claiming Rs. 5,000 shopping credit for tool & fitting purchase', 'Approved and credited at counter');
    db.prepare(
      `INSERT INTO points_ledger (plumber_id, redemption_id, entry_type, points, eligible_amount, description, created_by, created_at)
       VALUES (?, ?, 'REDEEM', ?, 0, ?, 1, '2026-11-30 15:30:00')`
    ).run(plumberIds['PLB-1002'], redInfo.lastInsertRowid, -m5000.required_points, `Redeemed ${m5000.required_points} pts for Rs. ${m5000.shopping_credit} shopping credit`);
  }

  if (m2500 && plumberIds['PLB-1003']) {
    db.prepare(
      `INSERT INTO reward_redemptions (plumber_id, milestone_id, required_points, reward_value, status, plumber_notes, requested_at)
       VALUES (?, ?, ?, ?, 'Pending', ?, '2026-12-17 16:20:00')`
    ).run(plumberIds['PLB-1003'], m2500.id, m2500.required_points, m2500.shopping_credit, 'Requesting Rs. 2,500 store shopping credit');
  }

  if (m1000 && plumberIds['PLB-1004']) {
    const redInfo2 = db
      .prepare(
        `INSERT INTO reward_redemptions (plumber_id, milestone_id, required_points, reward_value, status, plumber_notes, admin_notes, requested_at, reviewed_by, reviewed_at)
         VALUES (?, ?, ?, ?, 'Approved', ?, ?, '2026-11-20 10:00:00', 1, '2026-11-20 12:15:00')`
      )
      .run(plumberIds['PLB-1004'], m1000.id, m1000.required_points, m1000.shopping_credit, 'First milestone claim', 'Approved by store admin');
    db.prepare(
      `INSERT INTO points_ledger (plumber_id, redemption_id, entry_type, points, eligible_amount, description, created_by, created_at)
       VALUES (?, ?, 'REDEEM', ?, 0, ?, 1, '2026-11-20 12:15:00')`
    ).run(plumberIds['PLB-1004'], redInfo2.lastInsertRowid, -m1000.required_points, `Redeemed ${m1000.required_points} pts for Rs. ${m1000.shopping_credit} shopping credit`);
  }

  // Recalculate all plumbers so points, carry-forward, customer counts & membership levels are 100% consistent
  for (const id of Object.values(plumberIds)) {
    recalculatePlumberLoyalty(db, id, { id: 1 });
  }
}

export function seedSupplierAccountsIfEmpty() {
  const existing = db.prepare('SELECT id FROM supplier_accounts LIMIT 1').get();
  if (!existing) {
    const dfBrand = db.prepare("SELECT id FROM brands WHERE LOWER(name) = 'dura flow' LIMIT 1").get();
    db.prepare(
      `INSERT INTO supplier_accounts (
        brand_id, code, name, default_fixed_discount_pct,
        eligible_categories_label, non_eligible_categories_label,
        opening_balance, notes, is_active
      ) VALUES (?, 'DURAFLOW', 'Dura Flow', 20, 'uPVC & PPRC Items', 'Water Tanks, Flush Tanks, Manhole Covers, Garden Pipes, Other Items', 0, 'Primary Dura Flow supplier purchase account, incentives & ledger reconciliation', 1)`
    ).run(dfBrand ? dfBrand.id : null);
  }

  // Ensure built-in Manager role has manage_suppliers permission on existing databases
  const mgr = db.prepare("SELECT id, permissions_json FROM roles WHERE name = 'Manager'").get();
  if (mgr) {
    try {
      const parsed = JSON.parse(mgr.permissions_json || '[]');
      if (Array.isArray(parsed) && !parsed.includes('manage_suppliers')) {
        parsed.push('manage_suppliers');
        db.prepare('UPDATE roles SET permissions_json = ? WHERE id = ?').run(JSON.stringify(parsed), mgr.id);
      }
    } catch {
      // ignore
    }
  }
}

export function seedIfEmpty() {
  initSchema();
  const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (userCount > 0) {
    seedShopItemsIfEmpty();
    ensureBrandProductLinesBackfill();
    seedLoyaltyIfEmpty();
    seedSupplierAccountsIfEmpty();
    return;
  }

  db.exec('BEGIN');
  try {
    // 1. Users
    const insertUser = db.prepare(
      `INSERT INTO users (username, full_name, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?, 1)`
    );
    insertUser.run('admin', 'ALHRSH Administrator', 'admin@alhrsh.com', hashPassword('admin123'), 'Admin');
    insertUser.run('manager', 'Tariq Mahmood (Manager)', 'manager@alhrsh.com', hashPassword('manager123'), 'Manager');
    insertUser.run('operator', 'Bilal Ahmed (Billing)', 'billing@alhrsh.com', hashPassword('operator123'), 'Billing Operator');

    // 2. Company Settings
    db.prepare(
      `INSERT INTO company_settings (
        id, company_name, tagline, address, phone, email, tax_number,
        currency_symbol, invoice_prefix, next_invoice_number, quotation_prefix, next_quotation_number,
        invoice_footer_note, quotation_footer_note, allow_operator_price_override
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'ALHRSH Billing & Quotation System',
      'Sanitary Ware, uPVC Pipes, Fittings & Electrical Solutions',
      'Main Sanitary & Electrical Market, Suite 14, Lahore',
      '+92 300 5550192',
      'sales@alhrsh.com',
      'NTN-4498210-7',
      'Rs.',
      'INV',
      1003,
      'QTN',
      1003,
      'Goods once sold will be exchanged within 7 days in original condition. Thank you for your business!',
      'Quotation valid for 15 days from issue date. Rates subject to brand price list revision.',
      0
    );

    // 3. Categories
    const insertCat = db.prepare(`INSERT INTO categories (name, parent_type, description) VALUES (?, ?, ?)`);
    const catPipe = insertCat.run('Sanitary - Pipes & Fittings', 'Sanitary', 'uPVC, PPRC pipes, elbows, tees, sockets, traps').lastInsertRowid;
    const catValve = insertCat.run('Sanitary - Valves & Taps', 'Sanitary', 'Brass ball valves, gate valves, bib cocks').lastInsertRowid;
    const catSwitch = insertCat.run('Electrical - Switches & Sockets', 'Electrical', 'Modular switches, multi sockets, dimmers').lastInsertRowid;
    const catCable = insertCat.run('Electrical - Cables & Breakers', 'Electrical', 'Copper cables, MCB breakers, DB boxes').lastInsertRowid;

    // 4. Brands
    const insertBrand = db.prepare(
      `INSERT INTO brands (name, code, description, contact_info, default_discount_pct, is_active) VALUES (?, ?, ?, ?, ?, 1)`
    );
    const bDuraFlow = insertBrand.run('Dura Flow', 'DF', 'Premium uPVC & PPRC sanitary piping systems', 'support@duraflow.pk', 49).lastInsertRowid;
    const bPopular = insertBrand.run('Popular', 'POP', 'Popular Pipes & Sanitary Fittings', 'sales@popularpipes.pk', 40).lastInsertRowid;
    const bDuraMax = insertBrand.run('Dura Max', 'DM', 'Dura Max heavy-duty sanitary fittings', 'info@duramax.pk', 45).lastInsertRowid;
    const bMaster = insertBrand.run('Master Sanitary', 'MST', 'Master sanitary valves and brass fittings', 'orders@mastersanitary.pk', 35).lastInsertRowid;
    const bPakCables = insertBrand.run('Pakistan Cables', 'PKC', 'Copper wiring cables & conductors', 'sales@pakistancables.com', 25).lastInsertRowid;
    const bSchneider = insertBrand.run('Schneider Electric', 'SCH', 'MCBs, switches, and electrical distribution', 'care@se.com', 30).lastInsertRowid;

    // 5. Universal Products (UPC)
    const insertUpc = db.prepare(
      `INSERT INTO universal_products (upc, name, category_id, size, angle_or_spec, material, unit, description)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const uElb90_4 = insertUpc.run('SAN-ELB-090-004', 'Elbow 90° 4 Inch', catPipe, '4 Inch', '90°', 'uPVC', 'Pcs', '4-inch 90 degree uPVC elbow').lastInsertRowid;
    const uElb45_4 = insertUpc.run('SAN-ELB-045-004', 'Elbow 45° 4 Inch', catPipe, '4 Inch', '45°', 'uPVC', 'Pcs', '4-inch 45 degree uPVC elbow').lastInsertRowid;
    const uTee4 = insertUpc.run('SAN-TEE-004', 'Tee 4 Inch', catPipe, '4 Inch', 'Equal Tee', 'uPVC', 'Pcs', '4-inch uPVC equal tee').lastInsertRowid;
    const uSoc4 = insertUpc.run('SAN-SOC-004', 'Socket 4 Inch', catPipe, '4 Inch', 'Plain Socket', 'uPVC', 'Pcs', '4-inch uPVC coupler socket').lastInsertRowid;
    const uPipe4 = insertUpc.run('SAN-PIP-004-10F', 'uPVC Pipe 4 Inch Class B (10ft)', catPipe, '4 Inch', 'Class B 10ft', 'uPVC', 'Length', '10ft uPVC drainage pipe').lastInsertRowid;
    const uElb90_3 = insertUpc.run('SAN-ELB-090-003', 'Elbow 90° 3 Inch', catPipe, '3 Inch', '90°', 'uPVC', 'Pcs', '3-inch 90 degree uPVC elbow').lastInsertRowid;
    const uTee3 = insertUpc.run('SAN-TEE-003', 'Tee 3 Inch', catPipe, '3 Inch', 'Equal Tee', 'uPVC', 'Pcs', '3-inch uPVC equal tee').lastInsertRowid;
    const uRed43 = insertUpc.run('SAN-RED-043', 'Reducer 4x3 Inch', catPipe, '4x3 Inch', 'Concentric', 'uPVC', 'Pcs', '4 to 3 inch reducer bush').lastInsertRowid;
    const uTrap4 = insertUpc.run('SAN-TRP-004', 'P-Trap 4 Inch', catPipe, '4 Inch', 'Deep Seal', 'uPVC', 'Pcs', '4-inch uPVC P-Trap').lastInsertRowid;
    const uValve2 = insertUpc.run('SAN-VLV-002', 'Ball Valve 2 Inch Brass', catValve, '2 Inch', 'PN25 Heavy', 'Brass', 'Pcs', '2-inch heavy brass ball valve').lastInsertRowid;

    const uSw1G = insertUpc.run('ELC-SWI-1G', '1-Gang 1-Way Switch 10A', catSwitch, 'Standard', '10A 250V', 'Polycarbonate', 'Pcs', 'Modular 10A 1-way switch').lastInsertRowid;
    const uSoc13A = insertUpc.run('ELC-SOC-13A', '13A Multi Socket with Switch', catSwitch, 'Standard', '13A 250V', 'Polycarbonate', 'Pcs', 'Universal 13A switched socket').lastInsertRowid;
    const uMcb32 = insertUpc.run('ELC-MCB-032', 'MCB Circuit Breaker 32A 1P', catCable, '1-Pole', '32A 6kA Type-C', 'Thermoplastic', 'Pcs', 'Single pole 32A circuit breaker').lastInsertRowid;
    const uCable25 = insertUpc.run('ELC-CBL-250', 'Copper Cable 2.5mm Single Core (90m)', catCable, '2.5mm', '450/750V 90m', 'Copper/PVC', 'Coil', '90 meter pure copper coil').lastInsertRowid;

    // 6. Brand Products
    const insertBP = db.prepare(
      `INSERT INTO brand_products (brand_id, universal_product_id, brand_product_name, brand_sku, category_id, size, specification, unit)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );

    // Dura Flow and Popular official products & price lists are synced via syncDuraFlowOfficialLists() & syncPopularOfficialLists() below

    // Dura Max products (deliberately omit Reducer 4x3" to demonstrate brand variance)
    const dmElb90_4 = insertBP.run(bDuraMax, uElb90_4, 'Dura Max 4" 90° Elbow', 'DM-90E-4', catPipe, '4 Inch', '90° uPVC', 'Pcs').lastInsertRowid;
    const dmElb45_4 = insertBP.run(bDuraMax, uElb45_4, 'Dura Max 4" 45° Elbow', 'DM-45E-4', catPipe, '4 Inch', '45° uPVC', 'Pcs').lastInsertRowid;
    const dmTee4 = insertBP.run(bDuraMax, uTee4, 'Dura Max 4" Tee', 'DM-TEE-4', catPipe, '4 Inch', 'Equal Tee uPVC', 'Pcs').lastInsertRowid;
    const dmSoc4 = insertBP.run(bDuraMax, uSoc4, 'Dura Max 4" Socket', 'DM-SOC-4', catPipe, '4 Inch', 'Plain Socket uPVC', 'Pcs').lastInsertRowid;
    const dmPipe4 = insertBP.run(bDuraMax, uPipe4, 'Dura Max 4" uPVC Pipe 10ft', 'DM-PIP-4', catPipe, '4 Inch', 'Class B 10ft', 'Length').lastInsertRowid;
    const dmElb90_3 = insertBP.run(bDuraMax, uElb90_3, 'Dura Max 3" 90° Elbow', 'DM-90E-3', catPipe, '3 Inch', '90° uPVC', 'Pcs').lastInsertRowid;
    const dmTee3 = insertBP.run(bDuraMax, uTee3, 'Dura Max 3" Tee', 'DM-TEE-3', catPipe, '3 Inch', 'Equal Tee uPVC', 'Pcs').lastInsertRowid;
    const dmTrap4 = insertBP.run(bDuraMax, uTrap4, 'Dura Max 4" P-Trap', 'DM-TRP-4', catPipe, '4 Inch', 'Deep Seal uPVC', 'Pcs').lastInsertRowid;
    const dmValve2 = insertBP.run(bDuraMax, uValve2, 'Dura Max 2" Brass Valve', 'DM-BV-2', catValve, '2 Inch', 'PN25 Brass', 'Pcs').lastInsertRowid;

    // Master Sanitary products
    const msValve2 = insertBP.run(bMaster, uValve2, 'Master 2" Heavy Brass Ball Valve', 'MST-BV-2', catValve, '2 Inch', 'PN25 Brass', 'Pcs').lastInsertRowid;
    const msElb90_4 = insertBP.run(bMaster, uElb90_4, 'Master 4" 90° Elbow', 'MST-E90-4', catPipe, '4 Inch', '90° uPVC', 'Pcs').lastInsertRowid;

    // Electrical brands
    const schSw1G = insertBP.run(bSchneider, uSw1G, 'Schneider AvatarOn 1G Switch 10A', 'SCH-AV-1G', catSwitch, 'Standard', '10A 250V', 'Pcs').lastInsertRowid;
    const schSoc13 = insertBP.run(bSchneider, uSoc13A, 'Schneider AvatarOn 13A Multi Socket', 'SCH-AV-13A', catSwitch, 'Standard', '13A 250V', 'Pcs').lastInsertRowid;
    const schMcb32 = insertBP.run(bSchneider, uMcb32, 'Schneider Easy9 MCB 32A 1P', 'SCH-E9-32', catCable, '1-Pole', '32A 6kA', 'Pcs').lastInsertRowid;

    const pkcMcb32 = insertBP.run(bPakCables, uMcb32, 'Pakistan Cables MCB 32A 1-Pole', 'PKC-MCB-32', catCable, '1-Pole', '32A 6kA', 'Pcs').lastInsertRowid;
    const pkcCab25 = insertBP.run(bPakCables, uCable25, 'Pakistan Cables 2.5mm Copper 90m', 'PKC-25-90', catCable, '2.5mm', '450/750V 90m', 'Coil').lastInsertRowid;

    // 7. Historical Price Lists (July, August, September 2026)
    const insertPL = db.prepare(
      `INSERT INTO price_lists (brand_id, name, effective_date, import_date, source_filename, default_discount_pct_snapshot, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    );
    const insertPLI = db.prepare(
      `INSERT INTO price_list_items (price_list_id, brand_product_id, list_price) VALUES (?, ?, ?)`
    );

    const addPLWithItems = (brandId, name, effDate, impDate, filename, discSnap, notes, items) => {
      const plId = insertPL.run(brandId, name, effDate, impDate, filename, discSnap, notes).lastInsertRowid;
      for (const [bpId, price] of items) {
        insertPLI.run(plId, bpId, price);
      }
      return plId;
    };

    // Dura Max versions (45% default discount)
    const dmJul = addPLWithItems(bDuraMax, 'July 2026 Price List', '2026-07-01', '2026-07-04 10:20:00', 'duramax_july_2026.xlsx', 43, 'July 2026 rates', [
      [dmElb90_4, 910], [dmElb45_4, 840], [dmTee4, 1120], [dmSoc4, 325], [dmPipe4, 4000],
      [dmElb90_3, 550], [dmTee3, 670], [dmTrap4, 1320], [dmValve2, 3850],
    ]);
    const dmSep = addPLWithItems(bDuraMax, 'September 2026 Price List', '2026-09-01', '2026-09-03 15:10:00', 'duramax_sept_2026.xlsx', 45, 'September 2026 rates', [
      [dmElb90_4, 963.64], [dmElb45_4, 880], [dmTee4, 1181.82], [dmSoc4, 345.45], [dmPipe4, 4300],
      [dmElb90_3, 585], [dmTee3, 705], [dmTrap4, 1410], [dmValve2, 4100],
    ]);

    // Master, Schneider, Pakistan Cables active price lists
    addPLWithItems(bMaster, 'September 2026 Price List', '2026-09-01', '2026-09-04 10:00:00', 'master_sept_2026.xlsx', 35, 'Standard sanitary fittings', [
      [msValve2, 3900], [msElb90_4, 880],
    ]);
    addPLWithItems(bSchneider, 'Q4 2026 Electrical List', '2026-09-15', '2026-09-15 11:00:00', 'schneider_q4_2026.xlsx', 30, 'Electrical switchgear & modular accessories', [
      [schSw1G, 650], [schSoc13, 1250], [schMcb32, 1650],
    ]);
    addPLWithItems(bPakCables, 'Q4 2026 Wire & Cable List', '2026-09-15', '2026-09-15 11:30:00', 'pakcables_q4_2026.xlsx', 25, 'Copper cable & breaker rates', [
      [pkcMcb32, 1380], [pkcCab25, 16800],
    ]);

    // 8. Customers
    const insertCust = db.prepare(
      `INSERT INTO customers (name, company_name, phone, email, address, city, tax_id, opening_balance, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const cMadina = insertCust.run(
      'Haji Muhammad Aslam', 'Al-Madina Builders & Contractors', '+92 321 4409112', 'procurement@almadinabuilders.pk',
      'Plot 42, Gulberg III', 'Lahore', 'NTN-882104', 0, 'Preferred contractor - special Dura Flow discount'
    ).lastInsertRowid;
    const cCrescent = insertCust.run(
      'Faisal Raza', 'Crescent Sanitary & Hardware', '+92 333 9821044', 'crescent.sanitary@gmail.com',
      'Shop 9, Brandreth Road', 'Lahore', '', 12500, 'Regular wholesale dealer'
    ).lastInsertRowid;
    const cSkyline = insertCust.run(
      'Engr. Usman Tariq', 'Skyline Electrical & MEP', '+92 345 7712033', 'usman@skylinemep.pk',
      'Office 204, Blue Area', 'Islamabad', 'NTN-330192', 0, 'MEP turnkey projects'
    ).lastInsertRowid;
    const cWalkin = insertCust.run(
      'Walk-in Cash Customer', 'Cash Counter', '0000-0000000', '', 'Counter Sale', 'Lahore', '', 0, 'Default walk-in account'
    ).lastInsertRowid;

    // Customer-specific discount overrides
    db.prepare(`INSERT INTO customer_brand_discounts (customer_id, brand_id, discount_pct) VALUES (?, ?, ?)`).run(cMadina, bDuraFlow, 51);
    db.prepare(`INSERT INTO customer_brand_discounts (customer_id, brand_id, discount_pct) VALUES (?, ?, ?)`).run(cMadina, bPopular, 42);

    // Sync official Dura Flow & Popular PDF price lists and shared UPC links
    const dfSync = syncDuraFlowOfficialLists(db, 1, { manageTransaction: false });
    syncPopularOfficialLists(db, 1, { manageTransaction: false });
    const dfUpvcPlId = dfSync.priceLists[0].id;
    const findDfItem = (sku) =>
      db
        .prepare(
          `SELECT bp.id, bp.brand_product_name, bp.unit, bp.universal_product_id, pli.list_price
           FROM brand_products bp
           JOIN price_list_items pli ON pli.brand_product_id = bp.id AND pli.price_list_id = ?
           WHERE bp.brand_id = ? AND bp.brand_sku = ?`
        )
        .get(dfUpvcPlId, bDuraFlow, sku);

    const dfElb90_4 = findDfItem('DF-UPVC-ELB90-4IN-MAX');
    const dfElb45_4 = findDfItem('DF-UPVC-ELB45-4IN');
    const dfTee4 = findDfItem('DF-UPVC-TEE-4IN');
    const dfSoc4 = findDfItem('DF-UPVC-SOC-4IN');
    const dfTrap4 = findDfItem('DF-UPVC-PTRAP-4IN');
    const dfPipe4 = findDfItem('DF-UPVC-PIPE-4IN-CLASS-B');

    // 9. Sample Quotations
    const insertQtn = db.prepare(
      `INSERT INTO quotations (quotation_number, customer_id, brand_id, price_list_id, status, applied_discount_pct, subtotal_list_amount, total_discount_amount, grand_total, notes, valid_until, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    );
    const insertQI = db.prepare(
      `INSERT INTO quotation_items (quotation_id, sort_order, brand_product_id, universal_product_id, product_name, brand_name, unit, quantity, list_price, discount_pct, discounted_unit_price, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    // Quotation 1: Crescent Sanitary (Dura Flow default 49% on uPVC 28-09-2026 PL)
    const q1Items = [
      [dfElb90_4.id, dfElb90_4.universal_product_id, dfElb90_4.brand_product_name, 'Dura Flow', dfElb90_4.unit, 10, dfElb90_4.list_price, 49],
      [dfTee4.id, dfTee4.universal_product_id, dfTee4.brand_product_name, 'Dura Flow', dfTee4.unit, 5, dfTee4.list_price, 49],
      [dfSoc4.id, dfSoc4.universal_product_id, dfSoc4.brand_product_name, 'Dura Flow', dfSoc4.unit, 20, dfSoc4.list_price, 49],
      [dfTrap4.id, dfTrap4.universal_product_id, dfTrap4.brand_product_name, 'Dura Flow', dfTrap4.unit, 4, dfTrap4.list_price, 49],
    ];
    let q1Sub = 0, q1Grand = 0;
    for (const it of q1Items) {
      const unitDisc = Math.round(it[6] * (1 - it[7] / 100) * 100) / 100;
      const tot = Math.round(unitDisc * it[5] * 100) / 100;
      q1Sub += it[6] * it[5];
      q1Grand += tot;
    }
    q1Sub = Math.round(q1Sub * 100) / 100;
    q1Grand = Math.round(q1Grand * 100) / 100;
    const q1Id = insertQtn.run(
      'QTN-1001', cCrescent, bDuraFlow, dfUpvcPlId, 'Sent', 49, q1Sub, Math.round((q1Sub - q1Grand) * 100) / 100, q1Grand,
      'Site Phase-1 Drainage Fittings (Compare with Popular / Dura Max)', '2026-12-30'
    ).lastInsertRowid;
    q1Items.forEach((it, idx) => {
      const unitDisc = Math.round(it[6] * (1 - it[7] / 100) * 100) / 100;
      const tot = Math.round(unitDisc * it[5] * 100) / 100;
      insertQI.run(q1Id, idx + 1, it[0], it[1], it[2], it[3], it[4], it[5], it[6], it[7], unitDisc, tot);
    });

    // Quotation 2: Al-Madina Builders (Dura Flow 51% customer override)
    const q2Items = [
      [dfPipe4.id, dfPipe4.universal_product_id, dfPipe4.brand_product_name, 'Dura Flow', dfPipe4.unit, 25, dfPipe4.list_price, 51],
      [dfElb90_4.id, dfElb90_4.universal_product_id, dfElb90_4.brand_product_name, 'Dura Flow', dfElb90_4.unit, 30, dfElb90_4.list_price, 51],
      [dfElb45_4.id, dfElb45_4.universal_product_id, dfElb45_4.brand_product_name, 'Dura Flow', dfElb45_4.unit, 15, dfElb45_4.list_price, 51],
    ];
    let q2Sub = 0, q2Grand = 0;
    for (const it of q2Items) {
      const unitDisc = Math.round(it[6] * (1 - it[7] / 100) * 100) / 100;
      q2Sub += it[6] * it[5];
      q2Grand += Math.round(unitDisc * it[5] * 100) / 100;
    }
    q2Sub = Math.round(q2Sub * 100) / 100;
    q2Grand = Math.round(q2Grand * 100) / 100;
    const q2Id = insertQtn.run(
      'QTN-1002', cMadina, bDuraFlow, dfUpvcPlId, 'Approved', 51, q2Sub, Math.round((q2Sub - q2Grand) * 100) / 100, q2Grand,
      'Al-Madina Tower Block B Sanitary Lot', '2026-12-31'
    ).lastInsertRowid;
    q2Items.forEach((it, idx) => {
      const unitDisc = Math.round(it[6] * (1 - it[7] / 100) * 100) / 100;
      const tot = Math.round(unitDisc * it[5] * 100) / 100;
      insertQI.run(q2Id, idx + 1, it[0], it[1], it[2], it[3], it[4], it[5], it[6], it[7], unitDisc, tot);
    });

    // 10. Sample Invoices & Payment
    const insertInv = db.prepare(
      `INSERT INTO invoices (invoice_number, quotation_id, customer_id, brand_id, price_list_id, applied_discount_pct, subtotal_list_amount, total_discount_amount, grand_total, paid_amount, payment_status, notes, invoice_date, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    );
    const insertII = db.prepare(
      `INSERT INTO invoice_items (invoice_id, sort_order, brand_product_id, universal_product_id, product_name, unit, quantity, list_price, discount_pct, discounted_unit_price, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const inv1Unit = Math.round(dfElb90_4.list_price * (1 - 0.49) * 100) / 100;
    const inv1Tot = Math.round(inv1Unit * 20 * 100) / 100;
    const inv1Sub = Math.round(dfElb90_4.list_price * 20 * 100) / 100;
    const inv1Id = insertInv.run(
      'INV-1001', null, cCrescent, bDuraFlow, dfUpvcPlId, 49, inv1Sub, Math.round((inv1Sub - inv1Tot) * 100) / 100, inv1Tot, inv1Tot, 'Paid', 'Counter delivery completed', '2026-12-10'
    ).lastInsertRowid;
    insertII.run(inv1Id, 1, dfElb90_4.id, dfElb90_4.universal_product_id, dfElb90_4.brand_product_name, dfElb90_4.unit, 20, dfElb90_4.list_price, 49, inv1Unit, inv1Tot);

    const inv2Unit1 = Math.round(650 * 0.7 * 100) / 100; // 455
    const inv2Unit2 = Math.round(1650 * 0.7 * 100) / 100; // 1155
    const inv2Grand = inv2Unit1 * 40 + inv2Unit2 * 12; // 18200 + 13860 = 32060
    const inv2Sub = 650 * 40 + 1650 * 12; // 45800
    const schPlId = db.prepare(`SELECT id FROM price_lists WHERE brand_id = ? LIMIT 1`).get(bSchneider).id;
    const inv2Id = insertInv.run(
      'INV-1002', null, cSkyline, bSchneider, schPlId, 30, inv2Sub, inv2Sub - inv2Grand, inv2Grand, 20000, 'Partial', 'Phase 1 Switchgear Lot', '2026-12-12'
    ).lastInsertRowid;
    insertII.run(inv2Id, 1, schSw1G, uSw1G, 'Schneider AvatarOn 1G Switch 10A', 'Pcs', 40, 650, 30, inv2Unit1, inv2Unit1 * 40);
    insertII.run(inv2Id, 2, schMcb32, uMcb32, 'Schneider Easy9 MCB 32A 1P', 'Pcs', 12, 1650, 30, inv2Unit2, inv2Unit2 * 12);

    db.prepare(
      `INSERT INTO payments (customer_id, invoice_id, amount, payment_date, method, reference, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    ).run(cCrescent, inv1Id, inv1Tot, '2026-12-10', 'Cash', 'RCPT-01', 'Full settlement for INV-1001');

    db.prepare(
      `INSERT INTO payments (customer_id, invoice_id, amount, payment_date, method, reference, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    ).run(cSkyline, inv2Id, 20000, '2026-12-12', 'Bank Transfer', 'HBL-88412', 'Advance payment for INV-1002');

    seedShopItemsIfEmpty();
    ensureBrandProductLinesBackfill();
    seedLoyaltyIfEmpty();
    seedSupplierAccountsIfEmpty();
    logAudit({ id: 1, username: 'admin', role: 'Admin' }, 'SYSTEM_SEED', 'system', 'init', 'Initialized ALHRSH Billing & Quotation System with default catalog, historical price lists, and sample records');

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
