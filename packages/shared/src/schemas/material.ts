import { z } from 'zod';

/**
 * Material master data (design 2026-12-14): one record for every purchase
 * object, classified by purchase category (8 categories) → material group →
 * material type. Category profiles (default control flags + process
 * availability) live in the database as data and drive both the create
 * form's defaults and the server's process limits.
 *
 * Money/quantity fields are decimal strings at the API boundary, exactly
 * like products/purchase documents.
 */

const quantityString = z
  .string()
  .regex(/^\d+(\.\d{1,4})?$/, 'quantity must be a decimal with at most 4 places');
const factorString = z
  .string()
  .regex(/^\d+(\.\d{1,6})?$/, 'conversion factor must be a decimal with at most 6 places');
const taxRateString = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'tax rate must be a decimal with at most 2 places');

export const purchaseCategorySchema = z.enum([
  'raw_material',
  'auxiliary',
  'packaging',
  'spare_parts',
  'tooling',
  'office_supplies',
  'fixed_asset',
  'service',
]);
export type PurchaseCategory = z.infer<typeof purchaseCategorySchema>;

export const PURCHASE_CATEGORY_LABELS: Record<PurchaseCategory, string> = {
  raw_material: '原材料',
  auxiliary: '辅助材料',
  packaging: '包装材料',
  spare_parts: '备品备件',
  tooling: '工装工具',
  office_supplies: '办公用品',
  fixed_asset: '固定资产',
  service: '服务',
};

/** Server-side code prefixes per category (design §五). */
export const PURCHASE_CATEGORY_PREFIXES: Record<PurchaseCategory, string> = {
  raw_material: 'YL',
  auxiliary: 'FZ',
  packaging: 'BZ',
  spare_parts: 'BJ',
  tooling: 'GZ',
  office_supplies: 'BG',
  fixed_asset: 'ZC',
  service: 'FW',
};

export const materialStatusSchema = z.enum(['draft', 'pending', 'active', 'frozen', 'disabled']);
export type MaterialStatus = z.infer<typeof materialStatusSchema>;

export const MATERIAL_STATUS_LABELS: Record<MaterialStatus, string> = {
  draft: '草稿',
  pending: '待审批',
  active: '启用',
  frozen: '冻结',
  disabled: '停用',
};

export const materialSourceTypeSchema = z.enum(['purchased', 'self_made', 'both']);
export type MaterialSourceType = z.infer<typeof materialSourceTypeSchema>;

export const valuationMethodSchema = z.enum([
  'moving_average',
  'standard_cost',
  'fifo',
  'expense',
  'asset_card',
]);
export type ValuationMethod = z.infer<typeof valuationMethodSchema>;

export const VALUATION_METHOD_LABELS: Record<ValuationMethod, string> = {
  moving_average: '移动平均',
  standard_cost: '标准成本',
  fifo: '先进先出',
  expense: '费用化',
  asset_card: '资产卡片（资本化）',
};

/** The seven control flags every material carries (design §二). */
export const materialControlFlagsSchema = z.object({
  isStockManaged: z.boolean(),
  isMrp: z.boolean(),
  isBomAllowed: z.boolean(),
  isBatchManaged: z.boolean(),
  isSerialManaged: z.boolean(),
  isQualityInspection: z.boolean(),
  isAsset: z.boolean(),
});
export type MaterialControlFlags = z.infer<typeof materialControlFlagsSchema>;

/** Process availability per category (design §四), stored as data. */
export const categoryProcessesSchema = z.object({
  requisition: z.boolean(),
  purchaseOrder: z.boolean(),
  receiving: z.boolean(),
  stockIn: z.boolean(),
  issue: z.boolean(),
  expensePosting: z.boolean(),
  assetCapitalization: z.boolean(),
  returns: z.boolean(),
});
export type CategoryProcesses = z.infer<typeof categoryProcessesSchema>;

export const purchaseCategoryProfileSchema = z.object({
  category: purchaseCategorySchema,
  categoryName: z.string(),
  codePrefix: z.string(),
  defaults: materialControlFlagsSchema,
  defaultValuationMethod: valuationMethodSchema,
  /** Percent value as a decimal string, e.g. '13'. */
  defaultTaxRate: z.string(),
  processes: categoryProcessesSchema,
  sortOrder: z.number().int(),
});
export type PurchaseCategoryProfile = z.infer<typeof purchaseCategoryProfileSchema>;

export const updateCategoryProfileRequestSchema = z.object({
  defaults: materialControlFlagsSchema.optional(),
  defaultValuationMethod: valuationMethodSchema.optional(),
  defaultTaxRate: taxRateString.optional(),
  processes: categoryProcessesSchema.optional(),
});
export type UpdateCategoryProfileRequest = z.infer<typeof updateCategoryProfileRequestSchema>;

export const materialGroupSchema = z.object({
  id: z.string().uuid(),
  category: purchaseCategorySchema,
  /** Short code used inside the generated material code, e.g. GB for 玻璃布. */
  code: z.string(),
  name: z.string(),
  isActive: z.boolean(),
  sortOrder: z.number().int(),
  remarks: z.string().nullable(),
});
export type MaterialGroup = z.infer<typeof materialGroupSchema>;

export const createMaterialGroupRequestSchema = z.object({
  category: purchaseCategorySchema,
  code: z.string().trim().min(1).max(8),
  name: z.string().trim().min(1).max(100),
  sortOrder: z.number().int().min(0).max(9999).default(100),
  remarks: z.string().trim().max(500).optional(),
});
export type CreateMaterialGroupRequest = z.infer<typeof createMaterialGroupRequestSchema>;

export const updateMaterialGroupRequestSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  remarks: z.string().trim().max(500).nullable().optional(),
});
export type UpdateMaterialGroupRequest = z.infer<typeof updateMaterialGroupRequestSchema>;

/**
 * A pending major change on an active material: the live row keeps its old
 * values until an approver applies the snapshot (version then increments).
 */
export const materialPendingChangeSchema = z.object({
  fields: z.record(z.string(), z.unknown()),
  disable: z.boolean(),
  requestedBy: z.string().uuid().nullable(),
  note: z.string().nullable(),
});
export type MaterialPendingChange = z.infer<typeof materialPendingChangeSchema>;

export const materialSchema = z.object({
  id: z.string().uuid(),
  /** Server-generated 类别前缀-物料组代码-流水号， unique and immutable. */
  materialCode: z.string(),
  materialName: z.string(),
  specModel: z.string().nullable(),
  manufacturerModel: z.string().nullable(),
  manufacturerId: z.string().uuid().nullable(),
  manufacturerName: z.string().nullable(),
  purchaseCategory: purchaseCategorySchema,
  materialGroupId: z.string().uuid(),
  materialGroupCode: z.string(),
  materialGroupName: z.string(),
  materialType: z.string().nullable(),
  sourceType: materialSourceTypeSchema,
  status: materialStatusSchema,
  /** Quick-created from a document dropdown with minimal fields （待补全）. */
  incomplete: z.boolean(),
  /** Common selectable marks, e.g. recycling requirements （铁架回收/塑料管回收）. */
  specialFlags: z.array(z.string()),
  remarks: z.string().nullable(),
  baseUnit: z.string(),
  procurementUnit: z.string().nullable(),
  productionUnit: z.string().nullable(),
  procurementConversionFactor: z.string().nullable(),
  productionConversionFactor: z.string().nullable(),
  packageSpec: z.string().nullable(),
  /** Trial version: smallest packaging unit (kg per drum/bottle) used to
   * round picking deductions up to whole packages for glue/solvent lines. */
  minPackageQty: z.string().nullable(),
  isStockManaged: z.boolean(),
  isMrp: z.boolean(),
  isBomAllowed: z.boolean(),
  isBatchManaged: z.boolean(),
  isSerialManaged: z.boolean(),
  isQualityInspection: z.boolean(),
  isAsset: z.boolean(),
  defaultWarehouseId: z.string().uuid().nullable(),
  defaultWarehouseName: z.string().nullable(),
  safetyStock: z.string().nullable(),
  minStock: z.string().nullable(),
  maxStock: z.string().nullable(),
  shelfLifeDays: z.number().int().nullable(),
  storageCondition: z.string().nullable(),
  defaultSupplierId: z.string().uuid().nullable(),
  defaultSupplierName: z.string().nullable(),
  leadTimeDays: z.number().int().nullable(),
  moq: z.string().nullable(),
  orderMultiple: z.string().nullable(),
  valuationMethod: valuationMethodSchema,
  taxRate: z.string(),
  defaultGlAccount: z.string().nullable(),
  defaultCostCenter: z.string().nullable(),
  /** Service categories: how the service is priced （次/项/月…), from the unit dictionary. */
  pricingUnit: z.string().nullable(),
  assetCategory: z.string().nullable(),
  usefulLifeYears: z.number().int().nullable(),
  /** Category/group-specific attributes (design §二), keyed by attribute name. */
  attributes: z.record(z.string(), z.unknown()),
  version: z.number().int(),
  hasPendingChange: z.boolean(),
  pendingChange: materialPendingChangeSchema.nullable(),
  createdBy: z.string().uuid().nullable(),
  createdAt: z.string(),
  /** Non-blocking validation warnings returned on write responses (not stored). */
  warnings: z.array(z.string()).default([]),
});
export type Material = z.infer<typeof materialSchema>;

/** Fields shared by create and update requests. */
const materialWriteFields = {
  materialName: z.string().trim().min(1).max(200),
  specModel: z.string().trim().max(200).optional(),
  manufacturerModel: z.string().trim().max(200).optional(),
  manufacturerId: z.string().uuid().optional(),
  materialType: z.string().trim().max(100).optional(),
  sourceType: materialSourceTypeSchema.default('purchased'),
  specialFlags: z.array(z.string().trim().max(64)).default([]),
  remarks: z.string().trim().max(1000).optional(),
  baseUnit: z.string().trim().min(1).max(16),
  procurementUnit: z.string().trim().max(16).optional(),
  productionUnit: z.string().trim().max(16).optional(),
  procurementConversionFactor: factorString.optional(),
  productionConversionFactor: factorString.optional(),
  packageSpec: z.string().trim().max(100).optional(),
  minPackageQty: quantityString.optional(),
  /** Secret: the original factory's own material number. Write-only on the
   * normal material payloads — never returned by material reads; the value
   * is exposed only through the permission-gated mapping endpoint. */
  originalFactoryNo: z.string().trim().max(100).optional(),
  isStockManaged: z.boolean().optional(),
  isMrp: z.boolean().optional(),
  isBomAllowed: z.boolean().optional(),
  isBatchManaged: z.boolean().optional(),
  isSerialManaged: z.boolean().optional(),
  isQualityInspection: z.boolean().optional(),
  isAsset: z.boolean().optional(),
  defaultWarehouseId: z.string().uuid().optional(),
  safetyStock: quantityString.optional(),
  minStock: quantityString.optional(),
  maxStock: quantityString.optional(),
  shelfLifeDays: z.number().int().positive().max(36500).optional(),
  storageCondition: z.string().trim().max(300).optional(),
  defaultSupplierId: z.string().uuid().optional(),
  leadTimeDays: z.number().int().min(0).max(3650).optional(),
  moq: quantityString.optional(),
  orderMultiple: quantityString.optional(),
  valuationMethod: valuationMethodSchema.optional(),
  taxRate: taxRateString.optional(),
  defaultGlAccount: z.string().trim().max(100).optional(),
  defaultCostCenter: z.string().trim().max(100).optional(),
  pricingUnit: z.string().trim().max(16).optional(),
  assetCategory: z.string().trim().max(100).optional(),
  usefulLifeYears: z.number().int().positive().max(200).optional(),
  attributes: z.record(z.string(), z.unknown()).default({}),
};

export const createMaterialRequestSchema = z.object({
  ...materialWriteFields,
  purchaseCategory: purchaseCategorySchema,
  materialGroupId: z.string().uuid(),
  /** Dropdown quick-create: minimal fields only, saved as an incomplete draft. */
  quickCreate: z.boolean().default(false),
  createdFrom: z.enum(['maintenance', 'inline']).default('maintenance'),
});
export type CreateMaterialRequest = z.infer<typeof createMaterialRequestSchema>;

/**
 * Update request. On a draft material every field applies directly. On an
 * active material the service splits the payload: minor fields (remarks,
 * default supplier, lead time, MOQ, order multiple, package spec) apply
 * directly; any major field goes into the pending-change snapshot for
 * approval; `disable: true` requests a disable through the same approval.
 */
export const updateMaterialRequestSchema = z.object({
  ...materialWriteFields,
  materialName: z.string().trim().min(1).max(200).optional(),
  baseUnit: z.string().trim().min(1).max(16).optional(),
  // The create-side defaults must not leak into updates: an omitted field
  // means "leave unchanged", never "reset to the default".
  sourceType: materialSourceTypeSchema.optional(),
  specialFlags: z.array(z.string().trim().max(64)).optional(),
  attributes: z.record(z.string(), z.unknown()).optional(),
  purchaseCategory: purchaseCategorySchema.optional(),
  materialGroupId: z.string().uuid().optional(),
  disable: z.boolean().default(false),
  changeNote: z.string().trim().max(500).optional(),
});
export type UpdateMaterialRequest = z.infer<typeof updateMaterialRequestSchema>;

export const approveMaterialRequestSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  comment: z.string().trim().max(500).optional(),
});
export type ApproveMaterialRequest = z.infer<typeof approveMaterialRequestSchema>;

/** Duplicate-check result: normalized name+spec+manufacturer matches. */
export const materialDuplicateCheckResultSchema = z.object({
  exact: z.array(materialSchema),
  similar: z.array(materialSchema),
});
export type MaterialDuplicateCheckResult = z.infer<typeof materialDuplicateCheckResultSchema>;

/** Common selectable special marks (design §二: recycling requirements etc.). */
export const MATERIAL_SPECIAL_FLAG_OPTIONS = ['铁架回收', '塑料管回收', '包装回收', '危化品', '需冷藏'] as const;

/** Material-type (form) options offered by the maintenance form. */
export const MATERIAL_TYPE_OPTIONS = [
  '原料',
  '半成品原料',
  '成品',
  '耗材',
  '备件',
  '工具',
  '设备',
  '服务项',
] as const;
