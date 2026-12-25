interface AllowRule {
  method: string;
  path: string | RegExp;
}

/**
 * Default-deny allowlist for users with role `cajero`.
 * Any authenticated route not matched here requires role `admin`.
 */
const CASHIER_ALLOWLIST: AllowRule[] = [
  // Auth
  { method: 'POST', path: '/api/auth/pin-login' },
  { method: 'GET', path: '/api/auth/me' },
  { method: 'POST', path: '/api/auth/logout' },

  // Catalog read-only (excludes /api/products/export and all mutations)
  { method: 'GET', path: '/api/products' },
  { method: 'GET', path: /^\/api\/products\/by-barcode\/[^/]+$/ },
  { method: 'GET', path: '/api/categories' },

  // Store profile read-only (used for ticket header/footer template)
  { method: 'GET', path: '/api/settings/store-profile' },

  // Held sales
  { method: 'GET', path: '/api/held-sales' },
  { method: 'POST', path: '/api/held-sales' },
  { method: 'DELETE', path: /^\/api\/held-sales\/[^/]+$/ },

  // Sales listing/detail (own tickets enforced in handler) & creation (cancel is admin-only)
  { method: 'GET', path: '/api/sales' },
  { method: 'GET', path: /^\/api\/sales\/[^/]+$/ },
  { method: 'POST', path: '/api/sales' },

  // Cash sessions & drawer movements (history is admin-only)
  { method: 'GET', path: '/api/cash-sessions/current' },
  { method: 'GET', path: '/api/cash-sessions/current/summary' },
  { method: 'POST', path: '/api/cash-sessions/open' },
  { method: 'POST', path: '/api/cash-sessions/close' },
  { method: 'POST', path: '/api/cash-movements' },
  { method: 'POST', path: '/api/expenses' },

  // Customers & credit payments (edit/deactivate are admin-only; ajustes verify adminPin in handler)
  { method: 'GET', path: '/api/customers' },
  { method: 'GET', path: /^\/api\/customers\/[^/]+$/ },
  { method: 'POST', path: '/api/customers' },
  { method: 'POST', path: /^\/api\/customers\/[^/]+\/abonos$/ },
  { method: 'POST', path: /^\/api\/customers\/[^/]+\/ajustes$/ },
];

export function isAllowedForCashier(method: string, path: string): boolean {
  const upperMethod = method.toUpperCase();
  return CASHIER_ALLOWLIST.some((rule) => {
    if (rule.method !== upperMethod) return false;
    return typeof rule.path === 'string' ? rule.path === path : rule.path.test(path);
  });
}
