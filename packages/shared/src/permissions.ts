/**
 * Permission codes (design §3, §8): `module:action`, one code per action so
 * granularity is fine enough for a future AI service account using the exact
 * same permission system as humans. Create and approve are always separate.
 */
export const PERMISSIONS = {
  // auth / RBAC
  USER_READ: 'user:read',
  USER_CREATE: 'user:create',
  USER_UPDATE: 'user:update',
  USER_DISABLE: 'user:disable',
  ROLE_READ: 'role:read',
  ROLE_CREATE: 'role:create',
  ROLE_UPDATE: 'role:update',
  // master data
  PRODUCT_READ: 'product:read',
  PRODUCT_CREATE: 'product:create',
  PRODUCT_UPDATE: 'product:update',
  PRODUCT_DISABLE: 'product:disable',
  CUSTOMER_READ: 'customer:read',
  CUSTOMER_CREATE: 'customer:create',
  CUSTOMER_UPDATE: 'customer:update',
  SUPPLIER_READ: 'supplier:read',
  SUPPLIER_CREATE: 'supplier:create',
  SUPPLIER_UPDATE: 'supplier:update',
  WAREHOUSE_READ: 'warehouse:read',
  WAREHOUSE_CREATE: 'warehouse:create',
  WAREHOUSE_UPDATE: 'warehouse:update',
  // reserved for later Phase 1 modules (inventory / purchasing / sales / finance)
  INVENTORY_READ: 'inventory:read',
  INVENTORY_ADJUST: 'inventory:adjust',
  PURCHASE_READ: 'purchase:read',
  PURCHASE_CREATE: 'purchase:create',
  PURCHASE_APPROVE: 'purchase:approve',
  SALES_READ: 'sales:read',
  SALES_CREATE: 'sales:create',
  SALES_APPROVE: 'sales:approve',
  FINANCE_READ: 'finance:read',
  FINANCE_CREATE: 'finance:create',
  FINANCE_APPROVE: 'finance:approve',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

/** Role codes seeded with the RBAC module (design §3). */
export const ROLE_CODES = ['admin', 'purchase', 'sales', 'warehouse', 'finance'] as const;
export type RoleCode = (typeof ROLE_CODES)[number];
