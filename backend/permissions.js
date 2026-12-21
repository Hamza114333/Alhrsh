import { col } from './db.js';

export const AVAILABLE_PERMISSIONS = [
  {
    key: 'create_invoices',
    label: 'Create Bills & Invoices',
    group: 'Billing & Sales',
    description: 'Create bills/invoices, collect invoice payments, and print/download customer bills',
  },
  {
    key: 'override_prices',
    label: 'Manual Unit Price Override',
    group: 'Billing & Sales',
    description: 'Manually type custom unit prices on bills and quotations',
  },
  {
    key: 'manage_quotations',
    label: 'Manage Quotations',
    group: 'Quotations & Comparison',
    description: 'Create, edit, duplicate, and export quotations',
  },
  {
    key: 'compare_rates',
    label: 'Brand & Historical Comparisons',
    group: 'Quotations & Comparison',
    description: 'Run cross-brand and historical rate comparisons',
  },
  {
    key: 'add_items',
    label: 'Add Items & Brands',
    group: 'Catalog & Inventory',
    description: 'Add new brands, product lines, universal UPC codes, brand products, and shop items',
  },
  {
    key: 'edit_items',
    label: 'Edit Items & Brands',
    group: 'Catalog & Inventory',
    description: 'Edit existing brands, product lines, universal UPC codes, products, and shop items',
  },
  {
    key: 'delete_items',
    label: 'Delete / Deactivate Items',
    group: 'Catalog & Inventory',
    description: 'Delete or deactivate brands, product lines, products, and shop items',
  },
  {
    key: 'import_pricelists',
    label: 'Import Price Lists (Excel)',
    group: 'Price Lists',
    description: 'Upload Excel files, create price list versions, and update prices',
  },
  {
    key: 'manage_customers',
    label: 'Manage Customers & Discounts',
    group: 'Customers',
    description: 'Add/edit customers and configure customer-brand discounts',
  },
  {
    key: 'manage_loyalty',
    label: 'Plumber Loyalty & Rewards',
    group: 'Loyalty & Referrals',
    description: 'Manage plumbers, verify referrals, edit referred sales, and approve reward redemptions',
  },
  {
    key: 'manage_suppliers',
    label: 'Supplier Accounts & Incentives',
    group: 'Supplier Accounts',
    description: 'Manage company purchase invoices (Dura Flow & others), payments, incentives, ledger & reconciliation',
  },
  {
    key: 'view_reports',
    label: 'View & Export Reports',
    group: 'Reports & Audit',
    description: 'Access sales reports, receivable balances, and Excel/PDF exports',
  },
  {
    key: 'view_audit',
    label: 'View Audit Trail',
    group: 'Reports & Audit',
    description: 'View system change history and user activity logs',
  },
];

export const ALL_PERMISSION_KEYS = AVAILABLE_PERMISSIONS.map((p) => p.key);

export const DEFAULT_ROLES = [
  {
    name: 'Admin',
    description: 'Full unrestricted system administration, users, roles, backups, and all modules',
    permissions: ALL_PERMISSION_KEYS,
    is_system: 1,
  },
  {
    name: 'Manager',
    description: 'Store operations manager with catalog, pricing, billing, customers, and reports access',
    permissions: ALL_PERMISSION_KEYS,
    is_system: 1,
  },
  {
    name: 'Billing Operator',
    description: 'Front-desk billing & quotations operator (cannot add/edit/delete catalog items or import lists)',
    permissions: ['create_invoices', 'manage_quotations', 'compare_rates'],
    is_system: 1,
  },
  {
    name: 'Plumber',
    description: 'Registered Plumber Portal account (views only their own dashboard, points, rewards, and referrals)',
    permissions: [],
    is_system: 1,
  },
];

export function normalizePermissions(raw) {
  if (!Array.isArray(raw)) return [];
  const valid = new Set(ALL_PERMISSION_KEYS);
  return [...new Set(raw.map((p) => String(p).trim()).filter((p) => valid.has(p)))];
}

export async function resolveRolePermissions(_db, roleName) {
  if (roleName === 'Admin') return [...ALL_PERMISSION_KEYS];
  const row = await col('roles').findOne({ name: roleName });
  if (row) {
    try {
      const parsed = JSON.parse(row.permissions_json || '[]');
      return normalizePermissions(parsed);
    } catch {
      return [];
    }
  }
  const fallback = DEFAULT_ROLES.find((r) => r.name === roleName);
  return fallback ? [...fallback.permissions] : [];
}
