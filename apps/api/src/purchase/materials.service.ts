import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  approveMaterialRequestSchema,
  createMaterialGroupRequestSchema,
  createMaterialRequestSchema,
  normalizeOptionName,
  paginated,
  paginationQuerySchema,
  PERMISSIONS,
  updateCategoryProfileRequestSchema,
  updateMaterialGroupRequestSchema,
  updateMaterialRequestSchema,
  type ApproveMaterialRequest,
  type CreateMaterialGroupRequest,
  type CreateMaterialRequest,
  type Material,
  type MaterialAttributeField,
  type MaterialDuplicateCheckResult,
  type MaterialGroup,
  type Paginated,
  type PaginationQuery,
  type PurchaseCategoryProfile,
  type UpdateCategoryProfileRequest,
  type UpdateMaterialGroupRequest,
  type UpdateMaterialRequest,
} from '@nexora/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

interface MaterialRow {
  id: string;
  material_code: string;
  material_name: string;
  spec_model: string | null;
  manufacturer_model: string | null;
  manufacturer_id: string | null;
  manufacturer_name: string | null;
  purchase_category: Material['purchaseCategory'];
  material_group_id: string;
  group_code: string;
  group_name: string;
  material_type: string | null;
  source_type: Material['sourceType'];
  status: Material['status'];
  incomplete: boolean;
  special_flags: string[];
  remarks: string | null;
  base_unit: string;
  procurement_unit: string | null;
  production_unit: string | null;
  procurement_conversion_factor: string | null;
  production_conversion_factor: string | null;
  package_spec: string | null;
  min_package_qty: string | null;
  is_stock_managed: boolean;
  is_mrp: boolean;
  is_bom_allowed: boolean;
  is_batch_managed: boolean;
  is_serial_managed: boolean;
  is_quality_inspection: boolean;
  is_asset: boolean;
  default_warehouse_id: string | null;
  warehouse_name: string | null;
  safety_stock: string | null;
  min_stock: string | null;
  max_stock: string | null;
  shelf_life_days: number | null;
  storage_condition: string | null;
  default_supplier_id: string | null;
  supplier_name: string | null;
  lead_time_days: number | null;
  moq: string | null;
  order_multiple: string | null;
  valuation_method: Material['valuationMethod'];
  tax_rate: string;
  default_gl_account: string | null;
  default_cost_center: string | null;
  pricing_unit: string | null;
  asset_category: string | null;
  useful_life_years: number | null;
  attributes: Record<string, unknown>;
  pending_change: Material['pendingChange'];
  version: number;
  created_by: string | null;
  created_at: Date | string;
  [key: string]: unknown;
}

interface ProfileRow {
  category: Material['purchaseCategory'];
  category_name: string;
  code_prefix: string;
  default_is_stock_managed: boolean;
  default_is_mrp: boolean;
  default_is_bom_allowed: boolean;
  default_is_batch_managed: boolean;
  default_is_serial_managed: boolean;
  default_is_quality_inspection: boolean;
  default_is_asset: boolean;
  default_valuation_method: Material['valuationMethod'];
  default_tax_rate: string;
  processes: PurchaseCategoryProfile['processes'];
  sort_order: number;
  [key: string]: unknown;
}

interface GroupRow {
  id: string;
  category: MaterialGroup['category'];
  code: string;
  name: string;
  is_active: boolean;
  sort_order: number;
  remarks: string | null;
  [key: string]: unknown;
}

const MAT_FROM = `materials m
  JOIN material_groups g ON g.id = m.material_group_id
  LEFT JOIN delivery_warehouses w ON w.id = m.default_warehouse_id
  LEFT JOIN suppliers s ON s.id = m.default_supplier_id`;

const MAT_COLUMNS = `m.id, m.material_code, m.material_name, m.spec_model, m.manufacturer_model,
  m.manufacturer_id, m.manufacturer_name, m.purchase_category, m.material_group_id,
  g.code AS group_code, g.name AS group_name, m.material_type, m.source_type, m.status,
  m.incomplete, m.special_flags, m.remarks, m.base_unit, m.procurement_unit, m.production_unit,
  m.procurement_conversion_factor::text AS procurement_conversion_factor,
  m.production_conversion_factor::text AS production_conversion_factor, m.package_spec,
  m.min_package_qty::text AS min_package_qty,
  m.is_stock_managed, m.is_mrp, m.is_bom_allowed, m.is_batch_managed, m.is_serial_managed,
  m.is_quality_inspection, m.is_asset, m.default_warehouse_id, w.name AS warehouse_name,
  m.safety_stock::text AS safety_stock, m.min_stock::text AS min_stock,
  m.max_stock::text AS max_stock, m.shelf_life_days, m.storage_condition,
  m.default_supplier_id, s.name AS supplier_name, m.lead_time_days, m.moq::text AS moq,
  m.order_multiple::text AS order_multiple, m.valuation_method, m.tax_rate::text AS tax_rate,
  m.default_gl_account, m.default_cost_center, m.pricing_unit, m.asset_category,
  m.useful_life_years, m.attributes, m.pending_change, m.version, m.created_by, m.created_at`;

function toMaterial(row: MaterialRow, warnings: string[] = []): Material {
  return {
    id: row.id,
    materialCode: row.material_code,
    materialName: row.material_name,
    specModel: row.spec_model,
    manufacturerModel: row.manufacturer_model,
    manufacturerId: row.manufacturer_id,
    manufacturerName: row.manufacturer_name,
    purchaseCategory: row.purchase_category,
    materialGroupId: row.material_group_id,
    materialGroupCode: row.group_code,
    materialGroupName: row.group_name,
    materialType: row.material_type,
    sourceType: row.source_type,
    status: row.status,
    incomplete: row.incomplete,
    specialFlags: row.special_flags ?? [],
    remarks: row.remarks,
    baseUnit: row.base_unit,
    procurementUnit: row.procurement_unit,
    productionUnit: row.production_unit,
    procurementConversionFactor: row.procurement_conversion_factor,
    productionConversionFactor: row.production_conversion_factor,
    packageSpec: row.package_spec,
    minPackageQty: row.min_package_qty,
    isStockManaged: row.is_stock_managed,
    isMrp: row.is_mrp,
    isBomAllowed: row.is_bom_allowed,
    isBatchManaged: row.is_batch_managed,
    isSerialManaged: row.is_serial_managed,
    isQualityInspection: row.is_quality_inspection,
    isAsset: row.is_asset,
    defaultWarehouseId: row.default_warehouse_id,
    defaultWarehouseName: row.warehouse_name,
    safetyStock: row.safety_stock,
    minStock: row.min_stock,
    maxStock: row.max_stock,
    shelfLifeDays: row.shelf_life_days,
    storageCondition: row.storage_condition,
    defaultSupplierId: row.default_supplier_id,
    defaultSupplierName: row.supplier_name,
    leadTimeDays: row.lead_time_days,
    moq: row.moq,
    orderMultiple: row.order_multiple,
    valuationMethod: row.valuation_method,
    taxRate: row.tax_rate,
    defaultGlAccount: row.default_gl_account,
    defaultCostCenter: row.default_cost_center,
    pricingUnit: row.pricing_unit,
    assetCategory: row.asset_category,
    usefulLifeYears: row.useful_life_years,
    attributes: row.attributes ?? {},
    version: row.version,
    hasPendingChange: row.pending_change != null,
    pendingChange: row.pending_change ?? null,
    createdBy: row.created_by,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    warnings,
  };
}

function toProfile(row: ProfileRow): PurchaseCategoryProfile {
  return {
    category: row.category,
    categoryName: row.category_name,
    codePrefix: row.code_prefix,
    defaults: {
      isStockManaged: row.default_is_stock_managed,
      isMrp: row.default_is_mrp,
      isBomAllowed: row.default_is_bom_allowed,
      isBatchManaged: row.default_is_batch_managed,
      isSerialManaged: row.default_is_serial_managed,
      isQualityInspection: row.default_is_quality_inspection,
      isAsset: row.default_is_asset,
    },
    defaultValuationMethod: row.default_valuation_method,
    defaultTaxRate: row.default_tax_rate,
    processes: row.processes,
    sortOrder: row.sort_order,
  };
}

function toGroup(row: GroupRow): MaterialGroup {
  return {
    id: row.id,
    category: row.category,
    code: row.code,
    name: row.name,
    isActive: row.is_active,
    sortOrder: row.sort_order,
    remarks: row.remarks,
  };
}

/** All writable material fields in API (camelCase) form. */
type MaterialValues = Record<string, any>;

const VALUE_FIELDS = [
  'materialName', 'specModel', 'manufacturerModel', 'manufacturerId', 'purchaseCategory',
  'materialGroupId', 'materialType', 'sourceType', 'specialFlags', 'remarks',
  'baseUnit', 'procurementUnit', 'productionUnit', 'procurementConversionFactor',
  'productionConversionFactor', 'packageSpec', 'minPackageQty', 'isStockManaged', 'isMrp', 'isBomAllowed',
  'isBatchManaged', 'isSerialManaged', 'isQualityInspection', 'isAsset',
  'defaultWarehouseId', 'safetyStock', 'minStock', 'maxStock', 'shelfLifeDays',
  'storageCondition', 'defaultSupplierId', 'leadTimeDays', 'moq', 'orderMultiple',
  'valuationMethod', 'taxRate', 'defaultGlAccount', 'defaultCostCenter', 'pricingUnit',
  'assetCategory', 'usefulLifeYears', 'attributes',
] as const;

/**
 * Major fields (design §五): changing any of these on an ACTIVE material —
 * or disabling it — goes through the pending-change approval. Everything
 * else writable is minor and applies directly (still audit-logged).
 */
const MAJOR_FIELDS = new Set<string>([
  'purchaseCategory', 'materialGroupId', 'materialName', 'specModel', 'manufacturerModel',
  'manufacturerId', 'materialType', 'sourceType', 'baseUnit', 'procurementUnit',
  'productionUnit', 'procurementConversionFactor', 'productionConversionFactor',
  'isStockManaged', 'isMrp', 'isBomAllowed', 'isBatchManaged', 'isSerialManaged',
  'isQualityInspection', 'isAsset', 'defaultWarehouseId', 'safetyStock', 'minStock',
  'maxStock', 'shelfLifeDays', 'valuationMethod', 'taxRate', 'defaultGlAccount',
  'defaultCostCenter', 'pricingUnit', 'assetCategory', 'usefulLifeYears',
]);

const FIELD_TO_COLUMN: Record<string, string> = {
  materialName: 'material_name',
  specModel: 'spec_model',
  manufacturerModel: 'manufacturer_model',
  manufacturerId: 'manufacturer_id',
  purchaseCategory: 'purchase_category',
  materialGroupId: 'material_group_id',
  materialType: 'material_type',
  sourceType: 'source_type',
  specialFlags: 'special_flags',
  remarks: 'remarks',
  baseUnit: 'base_unit',
  procurementUnit: 'procurement_unit',
  productionUnit: 'production_unit',
  procurementConversionFactor: 'procurement_conversion_factor',
  productionConversionFactor: 'production_conversion_factor',
  packageSpec: 'package_spec',
  minPackageQty: 'min_package_qty',
  isStockManaged: 'is_stock_managed',
  isMrp: 'is_mrp',
  isBomAllowed: 'is_bom_allowed',
  isBatchManaged: 'is_batch_managed',
  isSerialManaged: 'is_serial_managed',
  isQualityInspection: 'is_quality_inspection',
  isAsset: 'is_asset',
  defaultWarehouseId: 'default_warehouse_id',
  safetyStock: 'safety_stock',
  minStock: 'min_stock',
  maxStock: 'max_stock',
  shelfLifeDays: 'shelf_life_days',
  storageCondition: 'storage_condition',
  defaultSupplierId: 'default_supplier_id',
  leadTimeDays: 'lead_time_days',
  moq: 'moq',
  orderMultiple: 'order_multiple',
  valuationMethod: 'valuation_method',
  taxRate: 'tax_rate',
  defaultGlAccount: 'default_gl_account',
  defaultCostCenter: 'default_cost_center',
  pricingUnit: 'pricing_unit',
  assetCategory: 'asset_category',
  usefulLifeYears: 'useful_life_years',
  attributes: 'attributes',
};

function valuesFromMaterial(material: Material): MaterialValues {
  const values: MaterialValues = {};
  for (const field of VALUE_FIELDS) values[field] = (material as any)[field] ?? null;
  return values;
}

function fieldDiff(
  before: MaterialValues,
  after: MaterialValues,
  fields: string[],
): Record<string, { from: unknown; to: unknown }> {
  const diff: Record<string, { from: unknown; to: unknown }> = {};
  for (const field of fields) {
    const a = before[field] ?? null;
    const b = after[field] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) diff[field] = { from: a, to: b };
  }
  return diff;
}

/**
 * Material master data (design 2026-12-14). Lifecycle:
 * draft → (submit) pending → (approve) active; rejected → back to draft.
 * Change-approval mechanism (chosen): a pending-change SNAPSHOT stored on
 * the material row itself (`pending_change` JSONB). Major edits to an
 * active material never touch the live columns; approving applies the
 * snapshot and bumps `version`, rejecting discards it. Only active
 * materials are selectable in PR/PO/BOM contexts; a draft material may sit
 * on the document line it was quick-created from, flagged 未启用.
 */
@Injectable()
export class MaterialsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------- profiles
  async listProfiles(): Promise<PurchaseCategoryProfile[]> {
    const rows = await this.db.query<ProfileRow>(
      `SELECT * FROM purchase_category_profiles WHERE deleted_at IS NULL ORDER BY sort_order`,
    );
    return rows.map(toProfile);
  }

  async getProfile(category: string): Promise<ProfileRow> {
    const row = await this.db.queryOne<ProfileRow>(
      `SELECT * FROM purchase_category_profiles WHERE category = $1 AND deleted_at IS NULL`,
      [category],
    );
    if (!row) throw new NotFoundException(`purchase category not found: ${category}`);
    return row;
  }

  async updateProfile(
    category: string,
    input: UpdateCategoryProfileRequest,
    actorId: string,
  ): Promise<PurchaseCategoryProfile> {
    const parsed = updateCategoryProfileRequestSchema.parse(input);
    const before = toProfile(await this.getProfile(category));
    const d = parsed.defaults;
    const row = await this.db.queryOne<ProfileRow>(
      `UPDATE purchase_category_profiles SET
         default_is_stock_managed = COALESCE($2, default_is_stock_managed),
         default_is_mrp = COALESCE($3, default_is_mrp),
         default_is_bom_allowed = COALESCE($4, default_is_bom_allowed),
         default_is_batch_managed = COALESCE($5, default_is_batch_managed),
         default_is_serial_managed = COALESCE($6, default_is_serial_managed),
         default_is_quality_inspection = COALESCE($7, default_is_quality_inspection),
         default_is_asset = COALESCE($8, default_is_asset),
         default_valuation_method = COALESCE($9, default_valuation_method),
         default_tax_rate = COALESCE($10, default_tax_rate),
         processes = COALESCE($11::jsonb, processes),
         updated_at = now()
       WHERE category = $1 AND deleted_at IS NULL RETURNING *`,
      [
        category,
        d?.isStockManaged ?? null,
        d?.isMrp ?? null,
        d?.isBomAllowed ?? null,
        d?.isBatchManaged ?? null,
        d?.isSerialManaged ?? null,
        d?.isQualityInspection ?? null,
        d?.isAsset ?? null,
        parsed.defaultValuationMethod ?? null,
        parsed.defaultTaxRate ?? null,
        parsed.processes ? JSON.stringify(parsed.processes) : null,
      ],
    );
    if (!row) throw new NotFoundException(`purchase category not found: ${category}`);
    const profile = toProfile(row);
    await this.audit.record({
      actorId, actorType: 'user', action: PERMISSIONS.DICTIONARY_UPDATE,
      entity: 'purchase_category_profile', entityId: category, before, after: profile,
    });
    return profile;
  }

  // --------------------------------------------------------------- groups
  async listGroups(category?: string): Promise<MaterialGroup[]> {
    const rows = category
      ? await this.db.query<GroupRow>(
          `SELECT * FROM material_groups WHERE category = $1 AND deleted_at IS NULL
           ORDER BY sort_order, code`,
          [category],
        )
      : await this.db.query<GroupRow>(
          `SELECT * FROM material_groups WHERE deleted_at IS NULL ORDER BY category, sort_order, code`,
        );
    return rows.map(toGroup);
  }

  async createGroup(input: CreateMaterialGroupRequest, actorId: string): Promise<MaterialGroup> {
    const parsed = createMaterialGroupRequestSchema.parse(input);
    await this.getProfile(parsed.category);
    const code = parsed.code.toUpperCase();
    const existing = await this.db.queryOne(
      `SELECT id FROM material_groups WHERE category = $1 AND code = $2 AND deleted_at IS NULL`,
      [parsed.category, code],
    );
    if (existing) {
      throw new ConflictException(`物料组代码 ${code} 在该类别下已存在`);
    }
    const row = await this.db.queryOne<GroupRow>(
      `INSERT INTO material_groups (category, code, name, sort_order, remarks, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [parsed.category, code, parsed.name, parsed.sortOrder, parsed.remarks ?? null, actorId],
    );
    if (!row) throw new BadRequestException('material group creation failed');
    const group = toGroup(row);
    await this.audit.record({
      actorId, actorType: 'user', action: PERMISSIONS.MATERIAL_EDIT,
      entity: 'material_group', entityId: group.id, before: null, after: group,
    });
    return group;
  }

  async updateGroup(
    id: string,
    input: UpdateMaterialGroupRequest,
    actorId: string,
  ): Promise<MaterialGroup> {
    const parsed = updateMaterialGroupRequestSchema.parse(input);
    const beforeRow = await this.db.queryOne<GroupRow>(
      `SELECT * FROM material_groups WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    if (!beforeRow) throw new NotFoundException(`material group not found: ${id}`);
    const row = await this.db.queryOne<GroupRow>(
      `UPDATE material_groups SET
         name = COALESCE($2, name),
         is_active = COALESCE($3, is_active),
         sort_order = COALESCE($4, sort_order),
         remarks = CASE WHEN $5 THEN $6 ELSE remarks END,
         updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, parsed.name ?? null, parsed.isActive ?? null, parsed.sortOrder ?? null,
        parsed.remarks !== undefined, parsed.remarks ?? null],
    );
    if (!row) throw new NotFoundException(`material group not found: ${id}`);
    const group = toGroup(row);
    await this.audit.record({
      actorId, actorType: 'user', action: PERMISSIONS.MATERIAL_EDIT,
      entity: 'material_group', entityId: id, before: toGroup(beforeRow), after: group,
    });
    return group;
  }

  // ------------------------------------------------------------ materials
  async list(query: PaginationQuery & { category?: string }): Promise<Paginated<Material>> {
    const parsed = paginationQuerySchema.parse(query);
    const where: string[] = ['m.deleted_at IS NULL'];
    const params: unknown[] = [];
    if (parsed.keyword) {
      params.push(`%${parsed.keyword}%`);
      where.push(
        `(m.material_code ILIKE $${params.length} OR m.material_name ILIKE $${params.length} OR m.spec_model ILIKE $${params.length})`,
      );
    }
    if (parsed.status) {
      params.push(parsed.status);
      where.push(`m.status = $${params.length}`);
    }
    if (query.category) {
      params.push(query.category);
      where.push(`m.purchase_category = $${params.length}`);
    }
    const whereSql = where.join(' AND ');
    const totalRow = await this.db.queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM materials m WHERE ${whereSql}`,
      params,
    );
    const offset = (parsed.page - 1) * parsed.pageSize;
    const rows = await this.db.query<MaterialRow>(
      `SELECT ${MAT_COLUMNS} FROM ${MAT_FROM} WHERE ${whereSql}
       ORDER BY m.material_code LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, offset],
    );
    return paginated(rows.map((r) => toMaterial(r)), Number(totalRow?.count ?? 0), parsed.page, parsed.pageSize);
  }

  /** Selector source for PR/PO line editors: ACTIVE materials only. */
  async listActive(): Promise<Material[]> {
    const rows = await this.db.query<MaterialRow>(
      `SELECT ${MAT_COLUMNS} FROM ${MAT_FROM}
       WHERE m.deleted_at IS NULL AND m.status = 'active' ORDER BY m.material_code LIMIT 200`,
    );
    return rows.map((r) => toMaterial(r));
  }

  async getById(id: string): Promise<Material> {
    const row = await this.db.queryOne<MaterialRow>(
      `SELECT ${MAT_COLUMNS} FROM ${MAT_FROM} WHERE m.id = $1 AND m.deleted_at IS NULL`,
      [id],
    );
    if (!row) throw new NotFoundException(`material not found: ${id}`);
    return toMaterial(row);
  }

  /**
   * Trial version: attribute field set for a material group — drives both
   * the material form (which fields appear) and create/update validation.
   */
  async listAttributeFields(groupId?: string): Promise<MaterialAttributeField[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      groupId
        ? `SELECT * FROM material_attribute_fields WHERE material_group_id = $1 ORDER BY sort_order, label`
        : `SELECT * FROM material_attribute_fields ORDER BY category, sort_order, label`,
      groupId ? [groupId] : [],
    );
    return rows.map((r) => ({
      id: String(r.id),
      materialGroupId: (r.material_group_id as string) ?? null,
      category: String(r.category),
      fieldKey: String(r.field_key),
      label: String(r.label),
      fieldType: String(r.field_type),
      required: Boolean(r.required),
      sortOrder: Number(r.sort_order),
    }));
  }

  /**
   * The original factory material number is a secret (Robin 2026-12-15):
   * it is stored on the material but ONLY reachable through this method,
   * behind the dedicated material:view-original-no permission (enforced in
   * the controller). Normal material reads never select the column.
   */
  async getOriginalFactoryNo(
    id: string,
    actorId: string,
  ): Promise<{ materialId: string; materialCode: string; originalFactoryNo: string | null }> {
    const row = await this.db.queryOne<{
      material_code: string;
      original_factory_no: string | null;
    }>(
      `SELECT material_code, original_factory_no FROM materials
       WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    if (!row) throw new NotFoundException(`material not found: ${id}`);
    await this.audit.record({
      actorId, actorType: 'user', action: PERMISSIONS.MATERIAL_VIEW_ORIGINAL_NO,
      entity: 'material', entityId: id, before: null,
      after: { viewed: true },
    });
    return { materialId: id, materialCode: row.material_code, originalFactoryNo: row.original_factory_no };
  }

  /**
   * Gate used by PR/PO creation: a document line may reference an ACTIVE
   * material, or a DRAFT one (the quick-create carve-out of design §五 —
   * the line is then flagged 未启用 via the live status). Any other status
   * is a hard block.
   */
  async assertUsableForDocument(
    materialId: string,
  ): Promise<{ id: string; code: string; status: string }> {
    const row = await this.db.queryOne<{ id: string; material_code: string; status: string }>(
      `SELECT id, material_code, status FROM materials WHERE id = $1 AND deleted_at IS NULL`,
      [materialId],
    );
    if (!row) throw new BadRequestException(`物料不存在：${materialId}`);
    if (row.status !== 'active' && row.status !== 'draft') {
      throw new BadRequestException(
        `物料 ${row.material_code} 当前状态为「${row.status}」，未启用，不能用于单据`,
      );
    }
    return { id: row.id, code: row.material_code, status: row.status };
  }

  async checkDuplicate(
    name: string,
    specModel?: string,
    manufacturerId?: string,
    excludeId?: string,
  ): Promise<MaterialDuplicateCheckResult> {
    const normalizedName = normalizeOptionName(name ?? '');
    if (!normalizedName) return { exact: [], similar: [] };
    const normalizedSpec = normalizeOptionName(specModel ?? '');
    const exactRows = await this.db.query<MaterialRow>(
      `SELECT ${MAT_COLUMNS} FROM ${MAT_FROM}
       WHERE m.deleted_at IS NULL AND m.normalized_name = $1 AND m.normalized_spec = $2
         AND m.manufacturer_id IS NOT DISTINCT FROM $3::uuid
         AND ($4::uuid IS NULL OR m.id <> $4::uuid)
       ORDER BY m.material_code LIMIT 5`,
      [normalizedName, normalizedSpec, manufacturerId ?? null, excludeId ?? null],
    );
    const similarRows = await this.db.query<MaterialRow>(
      `SELECT ${MAT_COLUMNS} FROM ${MAT_FROM}
       WHERE m.deleted_at IS NULL AND m.normalized_name = $1
         AND NOT (m.normalized_spec = $2 AND m.manufacturer_id IS NOT DISTINCT FROM $3::uuid)
         AND ($4::uuid IS NULL OR m.id <> $4::uuid)
       ORDER BY m.material_code LIMIT 5`,
      [normalizedName, normalizedSpec, manufacturerId ?? null, excludeId ?? null],
    );
    return {
      exact: exactRows.map((r) => toMaterial(r)),
      similar: similarRows.map((r) => toMaterial(r)),
    };
  }

  // ------------------------------------------------------------ validation
  private async dictionaryLabels(typeCode: string): Promise<Set<string>> {
    const rows = await this.db.query<{ label: string }>(
      `SELECT label FROM dictionary_options
       WHERE type_code = $1 AND status = 'enabled' AND deleted_at IS NULL`,
      [typeCode],
    );
    return new Set(rows.map((r) => r.label));
  }

  /**
   * Full rule set of design §五. `quickCreate` skips the conditional
   * required checks (an incomplete draft is the point of quick-create);
   * conflict rules always apply. Submit always runs the full set.
   */
  private async validate(values: MaterialValues, quickCreate: boolean): Promise<string[]> {
    const problems: string[] = [];
    if (!String(values.materialName ?? '').trim()) problems.push('物料名称必填');
    if (!values.purchaseCategory) problems.push('采购类别必填');
    if (!values.materialGroupId) problems.push('物料组必填');
    if (!String(values.baseUnit ?? '').trim()) problems.push('基本计量单位必填');

    const group = values.materialGroupId
      ? await this.db.queryOne<GroupRow>(
          `SELECT * FROM material_groups WHERE id = $1 AND deleted_at IS NULL`,
          [values.materialGroupId],
        )
      : null;
    if (values.materialGroupId && !group) problems.push('物料组不存在');
    if (group) {
      if (!group.is_active) problems.push(`物料组「${group.name}」已停用`);
      if (values.purchaseCategory && group.category !== values.purchaseCategory) {
        problems.push(`物料组「${group.name}」不属于所选采购类别`);
      }
    }

    // Units must come from the unit dictionary (design §五).
    const units = await this.dictionaryLabels('unit');
    for (const [field, label] of [
      ['baseUnit', '基本单位'],
      ['procurementUnit', '采购单位'],
      ['productionUnit', '生产单位'],
      ['pricingUnit', '计价单位'],
    ] as const) {
      const unit = values[field];
      if (unit && !units.has(unit)) problems.push(`${label}「${unit}」不在单位字典中，请先在字典维护中新增`);
    }

    // Tax rate must be one of the enabled tax-rate dictionary values.
    if (values.taxRate != null && values.taxRate !== '') {
      const taxLabels = await this.dictionaryLabels('tax_rate');
      const allowed = new Set([...taxLabels].map((l) => Number(l.replace('%', ''))));
      if (!allowed.has(Number(values.taxRate))) {
        problems.push(`税率 ${values.taxRate}% 不在税率字典启用值中`);
      }
    } else if (!quickCreate) {
      problems.push('税率必填');
    }

    // Referential integrity for archive links.
    if (values.manufacturerId) {
      const found = await this.db.queryOne(
        `SELECT id FROM manufacturers WHERE id = $1 AND deleted_at IS NULL`,
        [values.manufacturerId],
      );
      if (!found) problems.push('制造工厂不存在');
    }
    if (values.defaultSupplierId) {
      const found = await this.db.queryOne(
        `SELECT id FROM suppliers WHERE id = $1 AND deleted_at IS NULL`,
        [values.defaultSupplierId],
      );
      if (!found) problems.push('默认供应商不存在');
    }
    if (values.defaultWarehouseId) {
      const found = await this.db.queryOne(
        `SELECT id FROM delivery_warehouses WHERE id = $1 AND deleted_at IS NULL`,
        [values.defaultWarehouseId],
      );
      if (!found) problems.push('默认仓库不存在');
    }

    // Category/group attribute field set (trial version 2026-12-15): the
    // fields a category shows on the material form live in
    // material_attribute_fields; required ones are enforced here so the
    // rule holds for API callers too, not just the form. Quick-create
    // drafts skip them like the other conditional-required checks.
    if (!quickCreate && values.materialGroupId) {
      const fields = await this.db.query<{
        field_key: string;
        label: string;
        required: boolean;
      }>(
        `SELECT field_key, label, required FROM material_attribute_fields
         WHERE material_group_id = $1 ORDER BY sort_order`,
        [values.materialGroupId],
      );
      const attrs = (values.attributes ?? {}) as Record<string, unknown>;
      for (const f of fields) {
        if (!f.required) continue;
        const v = attrs[f.field_key];
        if (v === undefined || v === null || String(v).trim() === '') {
          problems.push(`属性「${f.label}」必填（该类别建档要求）`);
        }
      }
    }

    // Conflict rules — always hard blocks (design §五).
    const category = values.purchaseCategory;
    if (category === 'service' && (values.isStockManaged || values.isBomAllowed || values.isBatchManaged)) {
      problems.push('服务类物料不能启用库存管理 / 进入BOM / 批次管理');
    }
    if (category === 'fixed_asset' && (values.isBomAllowed || values.isMrp)) {
      problems.push('固定资产类物料不能进入BOM，也不能启用MRP');
    }
    if (values.isSerialManaged && values.isBatchManaged) {
      problems.push('序列号管理与批次管理不能同时启用（如确需同时启用，请走特批流程）');
    }
    if (!values.isStockManaged && values.safetyStock != null && values.safetyStock !== '') {
      problems.push('未启用库存管理时不能设置安全库存');
    }

    if (!quickCreate) {
      // Conditional required fields (design §五).
      if (values.isStockManaged && !values.defaultWarehouseId) {
        problems.push('启用库存管理时默认仓库必填');
      }
      if (values.isBatchManaged && !(Number(values.shelfLifeDays) > 0)) {
        problems.push('启用批次管理时保质期天数必填');
      }
      if (
        values.procurementUnit &&
        values.baseUnit &&
        values.procurementUnit !== values.baseUnit &&
        !(Number(values.procurementConversionFactor) > 0)
      ) {
        problems.push('采购单位与基本单位不同时，采购换算系数必填');
      }
      if (values.isBomAllowed) {
        if (!values.productionUnit) problems.push('进入BOM的物料生产单位必填');
        if (!(Number(values.productionConversionFactor) > 0)) {
          problems.push('进入BOM的物料生产换算系数必填');
        }
      }
      if (category === 'service') {
        if (!values.pricingUnit) problems.push('服务类物料计价单位必填');
        if (!values.defaultCostCenter) problems.push('服务类物料默认成本中心必填');
      }
      if (category === 'fixed_asset' && !values.assetCategory) {
        problems.push('固定资产类物料资产类别必填');
      }
    }
    return problems;
  }

  /** Non-blocking finance warnings (design §五: 科目清单未提供前只警告）. */
  private financeWarnings(values: MaterialValues): string[] {
    const warnings: string[] = [];
    if (
      ['service', 'fixed_asset', 'office_supplies'].includes(String(values.purchaseCategory)) &&
      !values.defaultGlAccount
    ) {
      warnings.push('默认会计科目未填：财务模块未启用，当前仅警告；科目可在字典维护中维护');
    }
    return warnings;
  }

  // --------------------------------------------------------------- create
  async create(
    input: CreateMaterialRequest,
    actorId: string,
    idempotencyKey?: string,
  ): Promise<Material> {
    const parsed = createMaterialRequestSchema.parse(input);
    if (idempotencyKey) {
      const existing = await this.db.queryOne<{ id: string }>(
        `SELECT id FROM materials WHERE idempotency_key = $1`,
        [idempotencyKey],
      );
      if (existing) return this.getById(existing.id);
    }
    const profile = await this.getProfile(parsed.purchaseCategory);
    const values: MaterialValues = {
      materialName: parsed.materialName,
      specModel: parsed.specModel ?? null,
      manufacturerModel: parsed.manufacturerModel ?? null,
      manufacturerId: parsed.manufacturerId ?? null,
      purchaseCategory: parsed.purchaseCategory,
      materialGroupId: parsed.materialGroupId,
      materialType: parsed.materialType ?? null,
      sourceType: parsed.sourceType,
      specialFlags: parsed.specialFlags,
      remarks: parsed.remarks ?? null,
      baseUnit: parsed.baseUnit,
      procurementUnit: parsed.procurementUnit ?? null,
      productionUnit: parsed.productionUnit ?? null,
      procurementConversionFactor: parsed.procurementConversionFactor ?? null,
      productionConversionFactor: parsed.productionConversionFactor ?? null,
      packageSpec: parsed.packageSpec ?? null,
      minPackageQty: parsed.minPackageQty ?? null,
      isStockManaged: parsed.isStockManaged ?? profile.default_is_stock_managed,
      isMrp: parsed.isMrp ?? profile.default_is_mrp,
      isBomAllowed: parsed.isBomAllowed ?? profile.default_is_bom_allowed,
      isBatchManaged: parsed.isBatchManaged ?? profile.default_is_batch_managed,
      isSerialManaged: parsed.isSerialManaged ?? profile.default_is_serial_managed,
      isQualityInspection: parsed.isQualityInspection ?? profile.default_is_quality_inspection,
      isAsset: parsed.isAsset ?? profile.default_is_asset,
      defaultWarehouseId: parsed.defaultWarehouseId ?? null,
      safetyStock: parsed.safetyStock ?? null,
      minStock: parsed.minStock ?? null,
      maxStock: parsed.maxStock ?? null,
      shelfLifeDays: parsed.shelfLifeDays ?? null,
      storageCondition: parsed.storageCondition ?? null,
      defaultSupplierId: parsed.defaultSupplierId ?? null,
      leadTimeDays: parsed.leadTimeDays ?? null,
      moq: parsed.moq ?? null,
      orderMultiple: parsed.orderMultiple ?? null,
      valuationMethod: parsed.valuationMethod ?? profile.default_valuation_method,
      taxRate: parsed.taxRate ?? profile.default_tax_rate,
      defaultGlAccount: parsed.defaultGlAccount ?? null,
      defaultCostCenter: parsed.defaultCostCenter ?? null,
      pricingUnit: parsed.pricingUnit ?? null,
      assetCategory: parsed.assetCategory ?? null,
      usefulLifeYears: parsed.usefulLifeYears ?? null,
      attributes: parsed.attributes ?? {},
    };
    const problems = await this.validate(values, parsed.quickCreate);
    if (problems.length > 0) throw new BadRequestException(problems.join('；'));

    const group = await this.db.queryOne<GroupRow>(
      `SELECT * FROM material_groups WHERE id = $1`,
      [parsed.materialGroupId],
    );
    if (!group) throw new BadRequestException('物料组不存在');
    let manufacturerName: string | null = null;
    if (values.manufacturerId) {
      const manufacturer = await this.db.queryOne<{ name: string }>(
        `SELECT name FROM manufacturers WHERE id = $1`,
        [values.manufacturerId],
      );
      manufacturerName = manufacturer?.name ?? null;
    }

    const materialId = await this.db.transaction(async (client) => {
      const lockKey = `${profile.code_prefix}-${group.code}`;
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`material_code_${lockKey}`]);
      const seqRow = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM materials WHERE material_code LIKE $1`,
        [`${lockKey}-%`],
      );
      const seq = Number(seqRow.rows[0]?.count ?? 0) + 1;
      const code = `${lockKey}-${String(seq).padStart(4, '0')}`;
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO materials (
           material_code, material_name, spec_model, manufacturer_model, manufacturer_id,
           manufacturer_name, purchase_category, material_group_id, material_type, source_type,
           status, incomplete, created_from, special_flags, remarks, base_unit,
           procurement_unit, production_unit, procurement_conversion_factor,
           production_conversion_factor, package_spec, is_stock_managed, is_mrp,
           is_bom_allowed, is_batch_managed, is_serial_managed, is_quality_inspection,
           is_asset, default_warehouse_id, safety_stock, min_stock, max_stock,
           shelf_life_days, storage_condition, default_supplier_id, lead_time_days, moq,
           order_multiple, valuation_method, tax_rate, default_gl_account,
           default_cost_center, pricing_unit, asset_category, useful_life_years,
           attributes, normalized_name, normalized_spec, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'draft',$11,$12,$13::jsonb,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45::jsonb,$46,$47,$48,$49)
         RETURNING id`,
        [
          code, values.materialName, values.specModel, values.manufacturerModel,
          values.manufacturerId, manufacturerName, values.purchaseCategory,
          values.materialGroupId, values.materialType, values.sourceType,
          parsed.quickCreate, parsed.createdFrom, JSON.stringify(values.specialFlags),
          values.remarks, values.baseUnit, values.procurementUnit, values.productionUnit,
          values.procurementConversionFactor, values.productionConversionFactor,
          values.packageSpec, values.isStockManaged, values.isMrp, values.isBomAllowed,
          values.isBatchManaged, values.isSerialManaged, values.isQualityInspection,
          values.isAsset, values.defaultWarehouseId, values.safetyStock, values.minStock,
          values.maxStock, values.shelfLifeDays, values.storageCondition,
          values.defaultSupplierId, values.leadTimeDays, values.moq, values.orderMultiple,
          values.valuationMethod, values.taxRate, values.defaultGlAccount,
          values.defaultCostCenter, values.pricingUnit, values.assetCategory,
          values.usefulLifeYears, JSON.stringify(values.attributes),
          normalizeOptionName(values.materialName),
          normalizeOptionName(values.specModel ?? ''),
          idempotencyKey ?? null, actorId,
        ],
      );
      const id = inserted.rows[0]?.id;
      if (!id) throw new BadRequestException('material creation failed');
      // Trial-version columns kept out of the big INSERT above: minimum
      // package unit + the restricted original factory number (write-only).
      await client.query(
        `UPDATE materials SET min_package_qty = $2, original_factory_no = $3 WHERE id = $1`,
        [id, values.minPackageQty ?? null, parsed.originalFactoryNo ?? null],
      );
      return id;
    });

    const material = await this.getById(materialId);
    await this.audit.record({
      actorId, actorType: 'user', action: PERMISSIONS.MATERIAL_CREATE,
      entity: 'material', entityId: material.id, before: null,
      after: { ...material, via: parsed.createdFrom },
    });
    return { ...material, warnings: this.financeWarnings(values) };
  }

  // --------------------------------------------------------------- update
  private async writeValues(id: string, values: MaterialValues): Promise<void> {
    const sets: string[] = [];
    const params: unknown[] = [id];
    for (const field of VALUE_FIELDS) {
      const column = FIELD_TO_COLUMN[field];
      params.push(
        field === 'specialFlags' || field === 'attributes'
          ? JSON.stringify(values[field] ?? (field === 'specialFlags' ? [] : {}))
          : (values[field] ?? null),
      );
      sets.push(
        field === 'specialFlags' || field === 'attributes'
          ? `${column} = $${params.length}::jsonb`
          : `${column} = $${params.length}`,
      );
    }
    // Keep duplicate-check columns and the manufacturer name snapshot in sync.
    params.push(normalizeOptionName(String(values.materialName ?? '')));
    sets.push(`normalized_name = $${params.length}`);
    params.push(normalizeOptionName(String(values.specModel ?? '')));
    sets.push(`normalized_spec = $${params.length}`);
    let manufacturerName: string | null = null;
    if (values.manufacturerId) {
      const manufacturer = await this.db.queryOne<{ name: string }>(
        `SELECT name FROM manufacturers WHERE id = $1`,
        [values.manufacturerId],
      );
      manufacturerName = manufacturer?.name ?? null;
    }
    params.push(manufacturerName);
    sets.push(`manufacturer_name = $${params.length}`);
    await this.db.query(
      `UPDATE materials SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 AND deleted_at IS NULL`,
      params,
    );
  }

  async update(id: string, input: UpdateMaterialRequest, actorId: string): Promise<Material> {
    const parsed = updateMaterialRequestSchema.parse(input);
    const current = await this.getById(id);
    if (current.status === 'pending') {
      throw new BadRequestException('物料正在审批中，不能修改（请先驳回或等审批完成）');
    }
    if (current.status === 'disabled') {
      throw new BadRequestException('已停用的物料不能修改');
    }
    const before = valuesFromMaterial(current);
    const patch: MaterialValues = {};
    for (const field of VALUE_FIELDS) {
      if ((parsed as any)[field] !== undefined) patch[field] = (parsed as any)[field];
    }
    const merged: MaterialValues = { ...before, ...patch };

    // Restricted original factory number: write-only, applied directly and
    // never echoed back in the material DTO (see getOriginalFactoryNo).
    if (parsed.originalFactoryNo !== undefined) {
      await this.db.query(
        `UPDATE materials SET original_factory_no = $2, updated_at = now()
         WHERE id = $1 AND deleted_at IS NULL`,
        [id, parsed.originalFactoryNo ?? null],
      );
      await this.audit.record({
        actorId, actorType: 'user', action: PERMISSIONS.MATERIAL_EDIT,
        entity: 'material', entityId: id, before: null,
        after: { applied: 'original-factory-no-updated' },
      });
    }

    if (current.status === 'draft') {
      if (parsed.disable) throw new BadRequestException('草稿物料请直接删除，不需要停用审批');
      const problems = await this.validate(merged, current.incomplete);
      if (problems.length > 0) throw new BadRequestException(problems.join('；'));
      await this.writeValues(id, merged);
      const updated = await this.getById(id);
      const diff = fieldDiff(before, valuesFromMaterial(updated), VALUE_FIELDS as unknown as string[]);
      if (Object.keys(diff).length > 0) {
        await this.audit.record({
          actorId, actorType: 'user', action: PERMISSIONS.MATERIAL_EDIT,
          entity: 'material', entityId: id, before: diff, after: { applied: 'direct-draft' },
        });
      }
      return { ...updated, warnings: this.financeWarnings(merged) };
    }

    // Active / frozen: split minor (direct) from major (pending approval).
    const changedFields = Object.keys(fieldDiff(before, merged, Object.keys(patch)));
    const minorChanged = changedFields.filter((f) => !MAJOR_FIELDS.has(f));
    const majorChanged = changedFields.filter((f) => MAJOR_FIELDS.has(f));

    if (minorChanged.length > 0) {
      const minorValues = { ...before };
      for (const f of minorChanged) minorValues[f] = merged[f];
      const problems = await this.validate(minorValues, false);
      if (problems.length > 0) throw new BadRequestException(problems.join('；'));
      await this.writeValues(id, minorValues);
      const diff = fieldDiff(before, minorValues, minorChanged);
      await this.audit.record({
        actorId, actorType: 'user', action: PERMISSIONS.MATERIAL_EDIT,
        entity: 'material', entityId: id, before: diff, after: { applied: 'direct-minor' },
      });
    }

    if (majorChanged.length > 0 || parsed.disable) {
      if (current.hasPendingChange) {
        throw new BadRequestException('该物料已有一项待审批变更，请先处理（通过/驳回）后再提交新的重大变更');
      }
      const problems = await this.validate(merged, false);
      if (problems.length > 0) throw new BadRequestException(problems.join('；'));
      const pendingFields: MaterialValues = {};
      for (const f of majorChanged) pendingFields[f] = merged[f];
      const pending = {
        fields: pendingFields,
        disable: parsed.disable,
        requestedBy: actorId,
        note: parsed.changeNote ?? null,
      };
      await this.db.query(
        `UPDATE materials SET pending_change = $2::jsonb, updated_at = now()
         WHERE id = $1 AND deleted_at IS NULL`,
        [id, JSON.stringify(pending)],
      );
      await this.audit.record({
        actorId, actorType: 'user', action: PERMISSIONS.MATERIAL_EDIT,
        entity: 'material', entityId: id,
        before: fieldDiff(before, merged, majorChanged),
        after: { applied: 'pending-approval', disable: parsed.disable },
      });
    }

    const updated = await this.getById(id);
    return { ...updated, warnings: this.financeWarnings(merged) };
  }

  // -------------------------------------------------------------- approve
  async submit(id: string, actorId: string): Promise<Material> {
    const current = await this.getById(id);
    if (current.status !== 'draft') {
      throw new BadRequestException(`只有草稿物料可以提交审批（当前：${current.status}）`);
    }
    const problems = await this.validate(valuesFromMaterial(current), false);
    if (problems.length > 0) throw new BadRequestException(problems.join('；'));
    await this.db.query(
      `UPDATE materials SET status = 'pending', incomplete = false, updated_at = now()
       WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    const updated = await this.getById(id);
    await this.audit.record({
      actorId, actorType: 'user', action: PERMISSIONS.MATERIAL_SUBMIT,
      entity: 'material', entityId: id,
      before: { status: 'draft' }, after: { status: 'pending' },
    });
    return updated;
  }

  async approve(id: string, input: ApproveMaterialRequest, actorId: string): Promise<Material> {
    const parsed = approveMaterialRequestSchema.parse(input);
    const current = await this.getById(id);

    // Case 1: initial approval of a pending material.
    if (current.status === 'pending') {
      const next = parsed.decision === 'approved' ? 'active' : 'draft';
      await this.db.query(
        `UPDATE materials SET status = $2, updated_at = now() WHERE id = $1 AND deleted_at IS NULL`,
        [id, next],
      );
      const updated = await this.getById(id);
      await this.audit.record({
        actorId, actorType: 'user', action: PERMISSIONS.MATERIAL_APPROVE,
        entity: 'material', entityId: id,
        before: { status: 'pending' },
        after: { status: next, comment: parsed.comment ?? null },
      });
      return updated;
    }

    // Case 2: a pending major change (or disable) on an active/frozen material.
    if (current.hasPendingChange && current.pendingChange) {
      const pending = current.pendingChange;
      if (parsed.decision === 'rejected') {
        await this.db.query(
          `UPDATE materials SET pending_change = NULL, updated_at = now()
           WHERE id = $1 AND deleted_at IS NULL`,
          [id],
        );
        const updated = await this.getById(id);
        await this.audit.record({
          actorId, actorType: 'user', action: PERMISSIONS.MATERIAL_APPROVE,
          entity: 'material', entityId: id,
          before: { pendingChange: pending },
          after: { pendingChange: null, decision: 'rejected', comment: parsed.comment ?? null },
        });
        return updated;
      }
      const before = valuesFromMaterial(current);
      const merged: MaterialValues = { ...before, ...(pending.fields as MaterialValues) };
      const problems = await this.validate(merged, false);
      if (problems.length > 0) throw new BadRequestException(problems.join('；'));
      await this.writeValues(id, merged);
      await this.db.query(
        `UPDATE materials SET pending_change = NULL,
           status = CASE WHEN $2 THEN 'disabled' ELSE status END,
           version = version + 1, updated_at = now()
         WHERE id = $1 AND deleted_at IS NULL`,
        [id, pending.disable],
      );
      const updated = await this.getById(id);
      const diff = fieldDiff(before, valuesFromMaterial(updated), VALUE_FIELDS as unknown as string[]);
      await this.audit.record({
        actorId, actorType: 'user', action: PERMISSIONS.MATERIAL_APPROVE,
        entity: 'material', entityId: id,
        before: diff,
        after: {
          decision: 'approved', comment: parsed.comment ?? null,
          disable: pending.disable, version: updated.version,
        },
      });
      return updated;
    }

    throw new BadRequestException('该物料没有待审批的内容（既不是待审批状态，也没有待审批变更）');
  }

  // --------------------------------------------------------------- delete
  async remove(id: string, actorId: string): Promise<{ id: string; deleted: boolean }> {
    const current = await this.getById(id);
    if (current.status !== 'draft') {
      throw new BadRequestException(
        `物料 ${current.materialCode} 已进入审批/启用流程，不能删除；停用请通过修改提交「停用」走审批`,
      );
    }
    const referenced = await this.db.queryOne(
      `SELECT id FROM purchase_requisition_items WHERE material_id = $1 AND deleted_at IS NULL
       UNION ALL
       SELECT id FROM purchase_order_items WHERE material_id = $1 AND deleted_at IS NULL
       LIMIT 1`,
      [id],
    );
    if (referenced) {
      throw new BadRequestException(`物料 ${current.materialCode} 已被单据引用，不能删除，只能停用`);
    }
    await this.db.query(
      `UPDATE materials SET deleted_at = now(), updated_at = now() WHERE id = $1`,
      [id],
    );
    await this.audit.record({
      actorId, actorType: 'user', action: PERMISSIONS.MATERIAL_EDIT,
      entity: 'material', entityId: id, before: current, after: { deleted: true },
    });
    return { id, deleted: true };
  }
}
