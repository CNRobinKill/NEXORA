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
  SUPPLIER_DISABLE: 'supplier:disable',
  WAREHOUSE_READ: 'warehouse:read',
  WAREHOUSE_CREATE: 'warehouse:create',
  WAREHOUSE_UPDATE: 'warehouse:update',
  WAREHOUSE_DISABLE: 'warehouse:disable',
  MANUFACTURER_READ: 'manufacturer:read',
  MANUFACTURER_CREATE: 'manufacturer:create',
  MANUFACTURER_UPDATE: 'manufacturer:update',
  MANUFACTURER_DISABLE: 'manufacturer:disable',
  // Enterprise entities (our own companies / buyer letterheads) and their
  // billing (invoice) profiles, shared with suppliers (design 2026-12-10).
  ENTERPRISE_READ: 'enterprise:read',
  ENTERPRISE_CREATE: 'enterprise:create',
  ENTERPRISE_UPDATE: 'enterprise:update',
  ENTERPRISE_DISABLE: 'enterprise:disable',
  BILLING_READ: 'billing:read',
  BILLING_CREATE: 'billing:create',
  BILLING_UPDATE: 'billing:update',
  BILLING_DISABLE: 'billing:disable',
  // Generic dictionaries / option categories (design 2026-12-04 §2): the
  // maintenance UI and the CreatableSelect inline-create gate.
  DICTIONARY_READ: 'dictionary:read',
  DICTIONARY_CREATE: 'dictionary:create',
  DICTIONARY_UPDATE: 'dictionary:update',
  // Purchase requisitions (design 2026-12-04 §1): one code per action,
  // approve always separate from create/submit.
  PURCHASE_REQUISITION_VIEW: 'purchase_requisition:view',
  PURCHASE_REQUISITION_CREATE: 'purchase_requisition:create',
  PURCHASE_REQUISITION_SUBMIT: 'purchase_requisition:submit',
  PURCHASE_REQUISITION_APPROVE: 'purchase_requisition:approve',
  PURCHASE_REQUISITION_CLOSE_REMAINING: 'purchase_requisition:close_remaining',
  PURCHASE_CANCEL: 'purchase:cancel',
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
  // Material master data (design 2026-12-14): one code per action, approve
  // always separate from create/submit (same口径 as purchase requisitions).
  MATERIAL_CREATE: 'material:create',
  MATERIAL_SUBMIT: 'material:submit',
  MATERIAL_APPROVE: 'material:approve',
  MATERIAL_EDIT: 'material:edit',
  // Step-1 business flow (BOM → work order → picking), added in module 1 from
  // the step-1 flow draft v3 "权限设计": one code per action, never per person.
  MATERIAL_VIEW: 'material:view',
  MATERIAL_MANAGE: 'material:manage',
  BOM_VIEW: 'bom:view',
  BOM_MANAGE: 'bom:manage',
  WORKORDER_CREATE: 'workorder:create',
  WORKORDER_EDIT: 'workorder:edit',
  WORKORDER_CANCEL: 'workorder:cancel',
  PICKING_MODIFY_QTY: 'picking:modify-qty',
  PICKING_UPLOAD_SIGNED: 'picking:upload-signed',
  PICKING_CONFIRM: 'picking:confirm',
  STOCK_VIEW: 'stock:view',
  STOCK_ADJUST: 'stock:adjust',
  STOCK_SCRAP: 'stock:scrap',
  PURCHASE_VIEW: 'purchase:view',
  PURCHASE_RECEIVE: 'purchase:receive',
  DASHBOARD_PROCUREMENT: 'dashboard:procurement',
} as const;

/** Every seeded permission code, in declaration order. */
export const ALL_PERMISSION_CODES: PermissionCode[] = Object.values(PERMISSIONS);

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

/** Role codes seeded with the RBAC module (design §3). */
export const ROLE_CODES = ['admin', 'purchase', 'sales', 'warehouse', 'finance'] as const;
export type RoleCode = (typeof ROLE_CODES)[number];
