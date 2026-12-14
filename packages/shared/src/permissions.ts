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
  WORKORDER_VIEW: 'workorder:view',
  WORKORDER_RELEASE: 'workorder:release',
  WORKORDER_COMPLETE: 'workorder:complete',
  PICKING_VIEW: 'picking:view',
  PICKING_MODIFY_QTY: 'picking:modify-qty',
  PICKING_UPLOAD_SIGNED: 'picking:upload-signed',
  PICKING_CONFIRM: 'picking:confirm',
  STOCK_VIEW: 'stock:view',
  STOCK_ADJUST: 'stock:adjust',
  STOCK_SCRAP: 'stock:scrap',
  PURCHASE_VIEW: 'purchase:view',
  PURCHASE_RECEIVE: 'purchase:receive',
  DASHBOARD_PROCUREMENT: 'dashboard:procurement',
  // Standard version (2026-12-14): foundation / inventory / receiving /
  // production / quality / sales-cost additions. Create vs approve/action
  // codes stay separate, same as everywhere else.
  PLANT_READ: 'plant:read',
  PLANT_CREATE: 'plant:create',
  PLANT_UPDATE: 'plant:update',
  PLANT_DISABLE: 'plant:disable',
  LOCATION_READ: 'location:read',
  LOCATION_CREATE: 'location:create',
  LOCATION_UPDATE: 'location:update',
  LOCATION_DISABLE: 'location:disable',
  ATTACHMENT_READ: 'attachment:read',
  ATTACHMENT_UPLOAD: 'attachment:upload',
  LOT_VIEW: 'lot:view',
  STOCK_TRANSFER: 'stock:transfer',
  STOCK_COUNT: 'stock:count',
  RECEIPT_CREATE: 'receipt:create',
  RECEIPT_ACCEPT: 'receipt:accept',
  PURCHASE_RETURN: 'purchase:return',
  RECIPE_VIEW: 'recipe:view',
  RECIPE_MANAGE: 'recipe:manage',
  ROUTING_VIEW: 'routing:view',
  ROUTING_MANAGE: 'routing:manage',
  EQUIPMENT_VIEW: 'equipment:view',
  EQUIPMENT_MANAGE: 'equipment:manage',
  PRODUCTION_RECORD: 'production:record',
  QUALITY_VIEW: 'quality:view',
  QUALITY_MANAGE: 'quality:manage',
  QUALITY_INSPECT: 'quality:inspect',
  QUALITY_APPROVE: 'quality:approve',
  DELIVERY_CREATE: 'delivery:create',
  SALES_RETURN: 'sales:return',
  COST_VIEW: 'cost:view',
  // Trial version (2026-12-15): the original factory material number is a
  // secret — viewing the internal mapping is its own code, and picking
  // approval (which deducts stock directly in the trial flow) is separate
  // from the standard flow's picking confirm.
  MATERIAL_VIEW_ORIGINAL_NO: 'material:view-original-no',
  PICKING_APPROVE: 'picking:approve',
  PICKING_DESIGNATE: 'picking:designate',
} as const;

/** Every seeded permission code, in declaration order. */
export const ALL_PERMISSION_CODES: PermissionCode[] = Object.values(PERMISSIONS);

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

/** Role codes seeded with the RBAC module (design §3). */
export const ROLE_CODES = ['admin', 'purchase', 'sales', 'warehouse', 'finance'] as const;
export type RoleCode = (typeof ROLE_CODES)[number];
