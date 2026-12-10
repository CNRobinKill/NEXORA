import { ALL_PERMISSION_CODES, BUYER_DEFAULT, PERMISSIONS } from '@nexora/shared';

/**
 * Seed catalogue for module 1 (brief step 5): every permission code from the
 * shared package is seeded once, with a human-readable Chinese name and its
 * module prefix. Codes come from @nexora/shared so the API, the web UI and a
 * future AI service account all speak the same permission language (§8).
 */
const PERMISSION_NAMES: Record<string, string> = {
  'user:read': '查看用户',
  'user:create': '创建用户',
  'user:update': '修改用户',
  'user:disable': '停用用户',
  'role:read': '查看角色',
  'role:create': '创建角色',
  'role:update': '修改角色权限',
  'product:read': '查看商品',
  'product:create': '创建商品',
  'product:update': '修改商品',
  'product:disable': '停用商品',
  'customer:read': '查看客户',
  'customer:create': '创建客户',
  'customer:update': '修改客户',
  'supplier:read': '查看供应商',
  'supplier:create': '创建供应商',
  'supplier:update': '修改供应商',
  'supplier:disable': '停用供应商',
  'warehouse:read': '查看仓库',
  'warehouse:create': '创建仓库',
  'warehouse:update': '修改仓库',
  'warehouse:disable': '停用仓库',
  'manufacturer:read': '查看制造工厂',
  'manufacturer:create': '创建制造工厂',
  'manufacturer:update': '修改制造工厂',
  'manufacturer:disable': '停用制造工厂',
  'enterprise:read': '查看企业主体',
  'enterprise:create': '创建企业主体',
  'enterprise:update': '修改企业主体',
  'enterprise:disable': '停用企业主体',
  'billing:read': '查看开票信息',
  'billing:create': '创建开票信息',
  'billing:update': '修改开票信息',
  'billing:disable': '停用开票信息',
  'dictionary:read': '查看字典',
  'dictionary:create': '创建字典选项',
  'dictionary:update': '修改字典选项',
  'purchase_requisition:view': '查看请购单',
  'purchase_requisition:create': '创建请购单',
  'purchase_requisition:submit': '提交请购单',
  'purchase_requisition:approve': '审核请购单',
  'purchase:cancel': '取消采购订单',
  'inventory:read': '查看库存',
  'inventory:adjust': '库存调整（旧码）',
  'purchase:read': '查看采购（旧码）',
  'purchase:create': '采购下单',
  'purchase:approve': '采购审批',
  'sales:read': '查看销售',
  'sales:create': '创建销售单',
  'sales:approve': '销售审批',
  'finance:read': '查看财务',
  'finance:create': '创建财务单据',
  'finance:approve': '财务审批',
  'material:view': '查看物料',
  'material:manage': '管理物料',
  'bom:view': '查看 BOM',
  'bom:manage': '管理 BOM',
  'workorder:create': '创建工单',
  'workorder:edit': '修改工单',
  'workorder:cancel': '取消工单',
  'picking:modify-qty': '修改领料量',
  'picking:upload-signed': '上传签字领料表',
  'picking:confirm': '确认领料扣账',
  'stock:view': '查看库存（原料）',
  'stock:adjust': '手工调平库存',
  'stock:scrap': '报废录入',
  'purchase:view': '查看采购',
  'purchase:receive': '采购签收入库',
  'dashboard:procurement': '采购监控看板',
};

/**
 * Purchasing master-data seeds (PO design 2026-12-04): the supplier and the
 * delivery warehouse from the real FG-20261024-1 purchase order. Inserted
 * with ON CONFLICT (name) DO NOTHING by MigrationService, so restarts and
 * UI-made edits never duplicate or overwrite them.
 */
export interface SupplierSeed {
  name: string;
  address: string;
  contactName: string;
  contactEmail: string;
  manufacturerName: string;
}

export const SUPPLIER_SEEDS: SupplierSeed[] = [
  {
    name: '珠海宏昌电子材料有限公司',
    address: '珠海市高栏港经济区石化七路1916号',
    contactName: '刘相如',
    contactEmail: 'u712661@gracethw.com',
    manufacturerName: '宏昌',
  },
];

export interface DeliveryWarehouseSeed {
  name: string;
  address: string;
  consigneeCompany: string;
  consigneeName: string;
  consigneePhone: string;
}

export const DELIVERY_WAREHOUSE_SEEDS: DeliveryWarehouseSeed[] = [
  {
    name: '龙南仓库',
    address: '江西省赣州市龙南市赣州电子信息产业科技城5G智能科技园16号厂房',
    consigneeCompany: '江西纵胜新材料股份有限公司',
    consigneeName: '龚俊辉',
    consigneePhone: '15002017180',
  },
];

/**
 * Dictionary seeds (design 2026-12-04 §2): the value-only option categories
 * and their starting options — the values the PO form previously hardcoded
 * (PAYMENT_TERMS_OPTIONS / INCOTERMS_OPTIONS / the RMB·USD·EUR list), plus
 * units and packaging forms. Seeded idempotently by MigrationService:
 * types refresh name/permission only (an admin's allow_inline_create
 * toggle is never overwritten), options are insert-only.
 */
export interface DictionaryTypeSeed {
  code: string;
  name: string;
  createPermission: string;
  sortOrder: number;
}

export const DICTIONARY_TYPE_SEEDS: DictionaryTypeSeed[] = [
  { code: 'currency', name: '币种', createPermission: 'dictionary:create', sortOrder: 1 },
  { code: 'payment_terms', name: '付款方式', createPermission: 'dictionary:create', sortOrder: 2 },
  { code: 'incoterms', name: '交货方式', createPermission: 'dictionary:create', sortOrder: 3 },
  { code: 'unit', name: '单位', createPermission: 'dictionary:create', sortOrder: 4 },
  { code: 'packaging', name: '包装形式', createPermission: 'dictionary:create', sortOrder: 5 },
];

export const DICTIONARY_OPTION_SEEDS: Record<string, string[]> = {
  currency: ['RMB', 'USD', 'EUR', 'HKD', 'JPY'],
  payment_terms: ['票到发货', '款到发货', '先款后货', '当月结', '月结30天', '现金+银承', '银承'],
  incoterms: ['DDP 买方指定仓库', 'DDP', 'DAP', 'FOB', 'EXW', 'CIF'],
  unit: ['kg', 't', 'L', '张', '卷', '桶', '箱', '包', 'm', '㎡', '件'],
  packaging: ['220kg/drum', '25kg/bag', '200kg/drum', '散装'],
};

/** Archive option categories and the permission code that creates their records. */
export const ARCHIVE_TYPE_SEEDS: DictionaryTypeSeed[] = [
  { code: 'supplier', name: '供应商', createPermission: 'supplier:create', sortOrder: 11 },
  { code: 'manufacturer', name: '制造工厂', createPermission: 'manufacturer:create', sortOrder: 12 },
  { code: 'warehouse', name: '收货仓库', createPermission: 'warehouse:create', sortOrder: 13 },
  { code: 'product', name: '物料/产品', createPermission: 'product:create', sortOrder: 14 },
];

/**
 * One-time grant (design 2026-12-04 rollout): the purchase role receives
 * the new module's codes on existing deployments exactly once (recorded
 * in seed_grants); later UI re-assignments are never overwritten.
 */
export const PURCHASE_ROLE_NEW_CODES_GRANT = {
  key: '20261204_pr_dictionary_masterdata_purchase_role',
  roleCode: 'purchase',
  codes: [
    'purchase_requisition:view',
    'purchase_requisition:create',
    'purchase_requisition:submit',
    'purchase:cancel',
    'dictionary:read',
    'dictionary:create',
    'dictionary:update',
    'supplier:disable',
    'warehouse:create',
    'warehouse:update',
    'warehouse:disable',
    'manufacturer:read',
    'manufacturer:create',
    'manufacturer:update',
    'manufacturer:disable',
  ],
} as const;

/**
 * Enterprise entity seed (design 2026-12-10; activation model 2026-12-11):
 * the BUYER_DEFAULT company （广东复高） becomes the maintained entity and
 * starts out as the active （可用） subject on fresh installs. Inserted with
 * ON CONFLICT (name) DO NOTHING by MigrationService, so maintenance-UI
 * edits are never overwritten.
 */
export interface EnterpriseEntitySeed {
  name: string;
  address: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string | null;
}

export const ENTERPRISE_ENTITY_SEEDS: EnterpriseEntitySeed[] = [
  {
    name: BUYER_DEFAULT.buyerCompanyName,
    address: BUYER_DEFAULT.buyerAddress,
    contactName: BUYER_DEFAULT.buyerContactName,
    contactPhone: BUYER_DEFAULT.buyerContactPhone,
    contactEmail: BUYER_DEFAULT.buyerContactEmail,
  },
];

/**
 * One-time grants for the enterprise/billing module (design 2026-12-10):
 * purchase maintains entities and billing profiles end-to-end (same口径 as
 * suppliers); finance only reads them (invoice handling starts there).
 */
export const ENTERPRISE_BILLING_ROLE_GRANTS = [
  {
    key: '20261210_enterprise_billing_purchase_role',
    roleCode: 'purchase',
    codes: [
      'enterprise:read',
      'enterprise:create',
      'enterprise:update',
      'enterprise:disable',
      'billing:read',
      'billing:create',
      'billing:update',
      'billing:disable',
    ],
  },
  {
    key: '20261210_enterprise_billing_finance_role',
    roleCode: 'finance',
    codes: ['enterprise:read', 'billing:read'],
  },
] as const;

/** Every one-time role grant, applied in order by MigrationService. */
export const ONE_TIME_ROLE_GRANTS = [
  PURCHASE_ROLE_NEW_CODES_GRANT,
  ...ENTERPRISE_BILLING_ROLE_GRANTS,
] as const;

export interface PermissionSeed {
  code: string;
  name: string;
  module: string;
}

export const PERMISSION_SEEDS: PermissionSeed[] = ALL_PERMISSION_CODES.map((code) => ({
  code,
  name: PERMISSION_NAMES[code] ?? code,
  module: code.split(':')[0],
}));

/**
 * Seeded roles (design §3). `admin` receives every permission at seed time.
 * The other roles get a sensible starting subset for the test phase; Robin's
 * rule is that assignment is configuration, not code — admins can re-assign
 * any of this later from the permission management page without a redeploy.
 */
export interface RoleSeed {
  code: string;
  name: string;
  description: string;
  permissions: string[] | 'ALL';
}

const P = PERMISSIONS;

export const ROLE_SEEDS: RoleSeed[] = [
  { code: 'admin', name: '系统管理员', description: '全部权限', permissions: 'ALL' },
  {
    code: 'purchase',
    name: '采购',
    description: '采购下单/签收、物料与 BOM 查看、采购看板',
    permissions: [
      P.PURCHASE_VIEW, P.PURCHASE_CREATE, P.PURCHASE_RECEIVE, P.PURCHASE_READ,
      P.MATERIAL_VIEW, P.BOM_VIEW, P.STOCK_VIEW, P.DASHBOARD_PROCUREMENT,
      P.PRODUCT_READ, P.SUPPLIER_READ, P.SUPPLIER_CREATE, P.SUPPLIER_UPDATE,
      P.WORKORDER_CREATE, P.WORKORDER_EDIT,
      P.PURCHASE_REQUISITION_VIEW, P.PURCHASE_REQUISITION_CREATE,
      P.PURCHASE_REQUISITION_SUBMIT, P.PURCHASE_CANCEL,
      P.DICTIONARY_READ, P.DICTIONARY_CREATE, P.DICTIONARY_UPDATE,
      P.SUPPLIER_DISABLE, P.WAREHOUSE_CREATE, P.WAREHOUSE_UPDATE, P.WAREHOUSE_DISABLE,
      P.MANUFACTURER_READ, P.MANUFACTURER_CREATE, P.MANUFACTURER_UPDATE,
      P.MANUFACTURER_DISABLE,
      P.ENTERPRISE_READ, P.ENTERPRISE_CREATE, P.ENTERPRISE_UPDATE, P.ENTERPRISE_DISABLE,
      P.BILLING_READ, P.BILLING_CREATE, P.BILLING_UPDATE, P.BILLING_DISABLE,
    ],
  },
  {
    code: 'warehouse',
    name: '仓库',
    description: '领料确认、库存查看/调平/报废',
    permissions: [
      P.STOCK_VIEW, P.STOCK_ADJUST, P.STOCK_SCRAP, P.PICKING_CONFIRM,
      P.MATERIAL_VIEW, P.BOM_VIEW, P.PRODUCT_READ, P.WAREHOUSE_READ, P.INVENTORY_READ,
    ],
  },
  {
    code: 'sales',
    name: '销售',
    description: '客户与销售单',
    permissions: [
      P.SALES_READ, P.SALES_CREATE, P.CUSTOMER_READ, P.CUSTOMER_CREATE,
      P.CUSTOMER_UPDATE, P.PRODUCT_READ,
    ],
  },
  {
    code: 'finance',
    name: '财务',
    description: '财务查看与审批',
    permissions: [
      P.FINANCE_READ, P.FINANCE_CREATE, P.FINANCE_APPROVE, P.PURCHASE_READ,
      P.ENTERPRISE_READ, P.BILLING_READ,
    ],
  },
];
