import { User } from './types';

export function hasPermission(user: User | null | undefined, perm: string): boolean {
  if (!user) return false;
  if (user.role === 'Admin') return true;
  if (Array.isArray(user.permissions)) {
    return user.permissions.includes(perm);
  }
  // Legacy fallback if permissions array wasn't attached
  if (user.role === 'Manager') return true;
  if (user.role === 'Billing Operator') {
    return ['create_invoices', 'manage_quotations', 'compare_rates'].includes(perm);
  }
  return false;
}

export function hasAnyPermission(user: User | null | undefined, perms: string[]): boolean {
  return perms.some((p) => hasPermission(user, p));
}
