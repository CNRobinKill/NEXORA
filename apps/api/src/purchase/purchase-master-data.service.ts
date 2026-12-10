import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  activateEnterpriseEntityRequestSchema,
  createBillingProfileRequestSchema,
  createDeliveryWarehouseRequestSchema,
  createEnterpriseEntityRequestSchema,
  createManufacturerRequestSchema,
  createSupplierRequestSchema,
  normalizeOptionName,
  paginated,
  paginationQuerySchema,
  PERMISSIONS,
  updateBillingProfileRequestSchema,
  updateDeliveryWarehouseRequestSchema,
  updateEnterpriseEntityRequestSchema,
  updateManufacturerRequestSchema,
  updateSupplierRequestSchema,
  type ActivateEnterpriseEntityRequest,
  type BillingProfile,
  type CreateArchiveResult,
  type CreateBillingProfileRequest,
  type CreateDeliveryWarehouseRequest,
  type CreateEnterpriseEntityRequest,
  type CreateManufacturerRequest,
  type CreateSupplierRequest,
  type DeliveryWarehouse,
  type EnterpriseEntity,
  type Manufacturer,
  type Paginated,
  type PaginationQuery,
  type Supplier,
  type UpdateBillingProfileRequest,
  type UpdateDeliveryWarehouseRequest,
  type UpdateEnterpriseEntityRequest,
  type UpdateManufacturerRequest,
  type UpdateSupplierRequest,
} from '@nexora/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';

interface SupplierRow {
  id: string;
  name: string;
  address: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  manufacturer_name: string | null;
  status: 'enabled' | 'disabled';
  incomplete: boolean;
  created_from: string;
  [key: string]: unknown;
}

interface WarehouseRow {
  id: string;
  name: string;
  address: string;
  consignee_company: string | null;
  consignee_name: string | null;
  consignee_phone: string | null;
  status: 'enabled' | 'disabled';
  incomplete: boolean;
  created_from: string;
  [key: string]: unknown;
}

interface ManufacturerRow {
  id: string;
  name: string;
  address: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  status: 'enabled' | 'disabled';
  incomplete: boolean;
  created_from: string;
  [key: string]: unknown;
}

interface EnterpriseEntityRow {
  id: string;
  name: string;
  address: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  tax_no: string | null;
  is_active: boolean;
  status: 'enabled' | 'disabled';
  incomplete: boolean;
  created_from: string;
  [key: string]: unknown;
}

interface BillingProfileRow {
  id: string;
  owner_kind: 'enterprise' | 'supplier';
  owner_id: string;
  owner_name: string;
  title: string;
  tax_no: string;
  address: string | null;
  phone: string | null;
  bank_name: string | null;
  bank_account: string | null;
  invoice_type: 'special' | 'general';
  recipient_email: string | null;
  remarks: string | null;
  status: 'enabled' | 'disabled';
  incomplete: boolean;
  created_from: string;
  [key: string]: unknown;
}

const SUPPLIER_COLUMNS = `id, name, address, contact_name, contact_phone, contact_email,
  manufacturer_name, status, incomplete, created_from`;
const WAREHOUSE_COLUMNS = `id, name, address, consignee_company, consignee_name,
  consignee_phone, status, incomplete, created_from`;
const MANUFACTURER_COLUMNS = `id, name, address, contact_name, contact_phone, contact_email,
  status, incomplete, created_from`;
const ENTERPRISE_COLUMNS = `id, name, address, contact_name, contact_phone, contact_email,
  tax_no, is_active, status, incomplete, created_from`;
const BILLING_COLUMNS = `id, owner_kind, owner_id, owner_name, title, tax_no, address, phone,
  bank_name, bank_account, invoice_type, recipient_email, remarks, status, incomplete, created_from`;

function toSupplier(row: SupplierRow): Supplier {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    contactName: row.contact_name,
    contactPhone: row.contact_phone,
    contactEmail: row.contact_email,
    manufacturerName: row.manufacturer_name,
    status: row.status,
    incomplete: row.incomplete,
    createdFrom: row.created_from,
  };
}

function toWarehouse(row: WarehouseRow): DeliveryWarehouse {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    consigneeCompany: row.consignee_company,
    consigneeName: row.consignee_name,
    consigneePhone: row.consignee_phone,
    status: row.status,
    incomplete: row.incomplete,
    createdFrom: row.created_from,
  };
}

function toEnterpriseEntity(row: EnterpriseEntityRow): EnterpriseEntity {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    contactName: row.contact_name,
    contactPhone: row.contact_phone,
    contactEmail: row.contact_email,
    taxNo: row.tax_no,
    isActive: row.is_active,
    status: row.status,
    incomplete: row.incomplete,
    createdFrom: row.created_from,
  };
}

function toBillingProfile(row: BillingProfileRow): BillingProfile {
  return {
    id: row.id,
    ownerKind: row.owner_kind,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    title: row.title,
    taxNo: row.tax_no,
    address: row.address,
    phone: row.phone,
    bankName: row.bank_name,
    bankAccount: row.bank_account,
    invoiceType: row.invoice_type,
    recipientEmail: row.recipient_email,
    remarks: row.remarks,
    status: row.status,
    incomplete: row.incomplete,
    createdFrom: row.created_from,
  };
}

function toManufacturer(row: ManufacturerRow): Manufacturer {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    contactName: row.contact_name,
    contactPhone: row.contact_phone,
    contactEmail: row.contact_email,
    status: row.status,
    incomplete: row.incomplete,
    createdFrom: row.created_from,
  };
}

/**
 * Archive master data (design 2026-12-04 §2): suppliers, manufacturers and
 * delivery warehouses, each with its own maintenance surface. Records are
 * never deleted once they exist — the only removal path is disabling
 * (referenced records are snapshots on documents anyway, and disabling
 * keeps history readable). Dropdown quick-create inserts a minimal record
 * flagged `incomplete` （待补全）; the maintenance UI completes it later.
 * A normalized-name duplicate returns the existing record instead of
 * creating a second one.
 */
@Injectable()
export class PurchaseMasterDataService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  private async findByNormalizedName<T extends { name: string }>(
    table: 'suppliers' | 'manufacturers' | 'delivery_warehouses' | 'enterprise_entities',
    columns: string,
    name: string,
  ): Promise<T | null> {
    // NOTE: archive tables have no normalized_name column (unlike
    // dictionary_options), so the duplicate check pulls live rows and
    // compares normalized names in JS. Fine at current archive sizes;
    // add a normalized_name column + SQL-side match if these tables grow
    // large.
    const rows = await this.db.query<T & { name: string }>(
      `SELECT ${columns} FROM ${table} WHERE deleted_at IS NULL`,
    );
    const target = normalizeOptionName(name);
    return rows.find((row) => normalizeOptionName(row.name) === target) ?? null;
  }

  // ------------------------------------------------------------- suppliers
  async listSuppliers(query: PaginationQuery): Promise<Paginated<Supplier>> {
    const parsed = paginationQuerySchema.parse(query);
    const where: string[] = ['deleted_at IS NULL'];
    const params: unknown[] = [];
    if (parsed.keyword) {
      params.push(`%${parsed.keyword}%`);
      where.push(`name ILIKE $${params.length}`);
    }
    if (parsed.status) {
      params.push(parsed.status);
      where.push(`status = $${params.length}`);
    }
    const whereSql = where.join(' AND ');
    const totalRow = await this.db.queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM suppliers WHERE ${whereSql}`,
      params,
    );
    const offset = (parsed.page - 1) * parsed.pageSize;
    const rows = await this.db.query<SupplierRow>(
      `SELECT ${SUPPLIER_COLUMNS} FROM suppliers WHERE ${whereSql}
       ORDER BY created_at LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, offset],
    );
    return paginated(rows.map(toSupplier), Number(totalRow?.count ?? 0), parsed.page, parsed.pageSize);
  }

  async createSupplier(
    input: CreateSupplierRequest,
    actorId: string,
  ): Promise<CreateArchiveResult<Supplier>> {
    const parsed = createSupplierRequestSchema.parse(input);
    const existing = await this.findByNormalizedName<SupplierRow>('suppliers', SUPPLIER_COLUMNS, parsed.name);
    if (existing) {
      if (existing.status === 'disabled') {
        throw new BadRequestException(`供应商「${existing.name}」已存在但已停用，请在维护界面启用或换个名称`);
      }
      return { record: toSupplier(existing), alreadyExists: true };
    }
    const row = await this.db.queryOne<SupplierRow>(
      `INSERT INTO suppliers (name, address, contact_name, contact_phone, contact_email,
         manufacturer_name, incomplete, created_from, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${SUPPLIER_COLUMNS}`,
      [
        parsed.name,
        parsed.address ?? null,
        parsed.contactName ?? null,
        parsed.contactPhone ?? null,
        parsed.contactEmail ?? null,
        parsed.manufacturerName ?? null,
        parsed.quickCreate,
        parsed.createdFrom,
        actorId,
      ],
    );
    if (!row) throw new BadRequestException('supplier creation failed');
    const record = toSupplier(row);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: PERMISSIONS.SUPPLIER_CREATE,
      entity: 'supplier',
      entityId: record.id,
      before: null,
      after: { ...record, via: parsed.createdFrom },
    });
    return { record, alreadyExists: false };
  }

  async updateSupplier(
    id: string,
    input: UpdateSupplierRequest,
    actorId: string,
  ): Promise<Supplier> {
    const parsed = updateSupplierRequestSchema.parse(input);
    const before = await this.db.queryOne<SupplierRow>(
      `SELECT ${SUPPLIER_COLUMNS} FROM suppliers WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    if (!before) throw new NotFoundException(`supplier not found: ${id}`);
    if (parsed.name && normalizeOptionName(parsed.name) !== normalizeOptionName(before.name)) {
      const clash = await this.findByNormalizedName<SupplierRow>('suppliers', SUPPLIER_COLUMNS, parsed.name);
      if (clash && clash.id !== id) throw new BadRequestException(`供应商「${parsed.name}」已存在`);
    }
    const row = await this.db.queryOne<SupplierRow>(
      `UPDATE suppliers SET
         name = COALESCE($2, name),
         address = CASE WHEN $3 THEN $4 ELSE address END,
         contact_name = CASE WHEN $5 THEN $6 ELSE contact_name END,
         contact_phone = CASE WHEN $7 THEN $8 ELSE contact_phone END,
         contact_email = CASE WHEN $9 THEN $10 ELSE contact_email END,
         manufacturer_name = CASE WHEN $11 THEN $12 ELSE manufacturer_name END,
         status = COALESCE($13, status),
         incomplete = COALESCE($14, incomplete),
         updated_at = now()
       WHERE id = $1 RETURNING ${SUPPLIER_COLUMNS}`,
      [
        id,
        parsed.name ?? null,
        parsed.address !== undefined, parsed.address ?? null,
        parsed.contactName !== undefined, parsed.contactName ?? null,
        parsed.contactPhone !== undefined, parsed.contactPhone ?? null,
        parsed.contactEmail !== undefined, parsed.contactEmail ?? null,
        parsed.manufacturerName !== undefined, parsed.manufacturerName ?? null,
        parsed.status ?? null,
        parsed.incomplete ?? null,
      ],
    );
    if (!row) throw new NotFoundException(`supplier not found: ${id}`);
    const record = toSupplier(row);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action:
        parsed.status === 'disabled' ? PERMISSIONS.SUPPLIER_DISABLE : PERMISSIONS.SUPPLIER_UPDATE,
      entity: 'supplier',
      entityId: record.id,
      before: toSupplier(before),
      after: record,
    });
    return record;
  }

  // ---------------------------------------------------------- manufacturers
  async listManufacturers(query: PaginationQuery): Promise<Paginated<Manufacturer>> {
    const parsed = paginationQuerySchema.parse(query);
    const where: string[] = ['deleted_at IS NULL'];
    const params: unknown[] = [];
    if (parsed.keyword) {
      params.push(`%${parsed.keyword}%`);
      where.push(`name ILIKE $${params.length}`);
    }
    if (parsed.status) {
      params.push(parsed.status);
      where.push(`status = $${params.length}`);
    }
    const whereSql = where.join(' AND ');
    const totalRow = await this.db.queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM manufacturers WHERE ${whereSql}`,
      params,
    );
    const offset = (parsed.page - 1) * parsed.pageSize;
    const rows = await this.db.query<ManufacturerRow>(
      `SELECT ${MANUFACTURER_COLUMNS} FROM manufacturers WHERE ${whereSql}
       ORDER BY created_at LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, offset],
    );
    return paginated(rows.map(toManufacturer), Number(totalRow?.count ?? 0), parsed.page, parsed.pageSize);
  }

  async createManufacturer(
    input: CreateManufacturerRequest,
    actorId: string,
  ): Promise<CreateArchiveResult<Manufacturer>> {
    const parsed = createManufacturerRequestSchema.parse(input);
    const existing = await this.findByNormalizedName<ManufacturerRow>(
      'manufacturers',
      MANUFACTURER_COLUMNS,
      parsed.name,
    );
    if (existing) {
      if (existing.status === 'disabled') {
        throw new BadRequestException(`制造工厂「${existing.name}」已存在但已停用，请在维护界面启用或换个名称`);
      }
      return { record: toManufacturer(existing), alreadyExists: true };
    }
    const row = await this.db.queryOne<ManufacturerRow>(
      `INSERT INTO manufacturers (name, address, contact_name, contact_phone, contact_email,
         incomplete, created_from, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${MANUFACTURER_COLUMNS}`,
      [
        parsed.name,
        parsed.address ?? null,
        parsed.contactName ?? null,
        parsed.contactPhone ?? null,
        parsed.contactEmail ?? null,
        parsed.quickCreate,
        parsed.createdFrom,
        actorId,
      ],
    );
    if (!row) throw new BadRequestException('manufacturer creation failed');
    const record = toManufacturer(row);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: PERMISSIONS.MANUFACTURER_CREATE,
      entity: 'manufacturer',
      entityId: record.id,
      before: null,
      after: { ...record, via: parsed.createdFrom },
    });
    return { record, alreadyExists: false };
  }

  async updateManufacturer(
    id: string,
    input: UpdateManufacturerRequest,
    actorId: string,
  ): Promise<Manufacturer> {
    const parsed = updateManufacturerRequestSchema.parse(input);
    const before = await this.db.queryOne<ManufacturerRow>(
      `SELECT ${MANUFACTURER_COLUMNS} FROM manufacturers WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    if (!before) throw new NotFoundException(`manufacturer not found: ${id}`);
    if (parsed.name && normalizeOptionName(parsed.name) !== normalizeOptionName(before.name)) {
      const clash = await this.findByNormalizedName<ManufacturerRow>(
        'manufacturers',
        MANUFACTURER_COLUMNS,
        parsed.name,
      );
      if (clash && clash.id !== id) throw new BadRequestException(`制造工厂「${parsed.name}」已存在`);
    }
    const row = await this.db.queryOne<ManufacturerRow>(
      `UPDATE manufacturers SET
         name = COALESCE($2, name),
         address = CASE WHEN $3 THEN $4 ELSE address END,
         contact_name = CASE WHEN $5 THEN $6 ELSE contact_name END,
         contact_phone = CASE WHEN $7 THEN $8 ELSE contact_phone END,
         contact_email = CASE WHEN $9 THEN $10 ELSE contact_email END,
         status = COALESCE($11, status),
         incomplete = COALESCE($12, incomplete),
         updated_at = now()
       WHERE id = $1 RETURNING ${MANUFACTURER_COLUMNS}`,
      [
        id,
        parsed.name ?? null,
        parsed.address !== undefined, parsed.address ?? null,
        parsed.contactName !== undefined, parsed.contactName ?? null,
        parsed.contactPhone !== undefined, parsed.contactPhone ?? null,
        parsed.contactEmail !== undefined, parsed.contactEmail ?? null,
        parsed.status ?? null,
        parsed.incomplete ?? null,
      ],
    );
    if (!row) throw new NotFoundException(`manufacturer not found: ${id}`);
    const record = toManufacturer(row);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action:
        parsed.status === 'disabled'
          ? PERMISSIONS.MANUFACTURER_DISABLE
          : PERMISSIONS.MANUFACTURER_UPDATE,
      entity: 'manufacturer',
      entityId: record.id,
      before: toManufacturer(before),
      after: record,
    });
    return record;
  }

  // ---------------------------------------------------- delivery warehouses
  async listDeliveryWarehouses(query: PaginationQuery): Promise<Paginated<DeliveryWarehouse>> {
    const parsed = paginationQuerySchema.parse(query);
    const where: string[] = ['deleted_at IS NULL'];
    const params: unknown[] = [];
    if (parsed.keyword) {
      params.push(`%${parsed.keyword}%`);
      where.push(`name ILIKE $${params.length}`);
    }
    if (parsed.status) {
      params.push(parsed.status);
      where.push(`status = $${params.length}`);
    }
    const whereSql = where.join(' AND ');
    const totalRow = await this.db.queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM delivery_warehouses WHERE ${whereSql}`,
      params,
    );
    const offset = (parsed.page - 1) * parsed.pageSize;
    const rows = await this.db.query<WarehouseRow>(
      `SELECT ${WAREHOUSE_COLUMNS} FROM delivery_warehouses WHERE ${whereSql}
       ORDER BY created_at LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, offset],
    );
    return paginated(rows.map(toWarehouse), Number(totalRow?.count ?? 0), parsed.page, parsed.pageSize);
  }

  async createDeliveryWarehouse(
    input: CreateDeliveryWarehouseRequest,
    actorId: string,
  ): Promise<CreateArchiveResult<DeliveryWarehouse>> {
    const parsed = createDeliveryWarehouseRequestSchema.parse(input);
    if (!parsed.quickCreate && !parsed.address) {
      throw new BadRequestException('warehouse address is required');
    }
    const existing = await this.findByNormalizedName<WarehouseRow>(
      'delivery_warehouses',
      WAREHOUSE_COLUMNS,
      parsed.name,
    );
    if (existing) {
      if (existing.status === 'disabled') {
        throw new BadRequestException(`仓库「${existing.name}」已存在但已停用，请在维护界面启用或换个名称`);
      }
      return { record: toWarehouse(existing), alreadyExists: true };
    }
    const row = await this.db.queryOne<WarehouseRow>(
      `INSERT INTO delivery_warehouses (name, address, consignee_company, consignee_name,
         consignee_phone, incomplete, created_from, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${WAREHOUSE_COLUMNS}`,
      [
        parsed.name,
        parsed.address ?? '',
        parsed.consigneeCompany ?? null,
        parsed.consigneeName ?? null,
        parsed.consigneePhone ?? null,
        parsed.quickCreate,
        parsed.createdFrom,
        actorId,
      ],
    );
    if (!row) throw new BadRequestException('delivery warehouse creation failed');
    const record = toWarehouse(row);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: PERMISSIONS.WAREHOUSE_CREATE,
      entity: 'delivery_warehouse',
      entityId: record.id,
      before: null,
      after: { ...record, via: parsed.createdFrom },
    });
    return { record, alreadyExists: false };
  }

  async updateDeliveryWarehouse(
    id: string,
    input: UpdateDeliveryWarehouseRequest,
    actorId: string,
  ): Promise<DeliveryWarehouse> {
    const parsed = updateDeliveryWarehouseRequestSchema.parse(input);
    const before = await this.db.queryOne<WarehouseRow>(
      `SELECT ${WAREHOUSE_COLUMNS} FROM delivery_warehouses WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    if (!before) throw new NotFoundException(`delivery warehouse not found: ${id}`);
    if (parsed.name && normalizeOptionName(parsed.name) !== normalizeOptionName(before.name)) {
      const clash = await this.findByNormalizedName<WarehouseRow>(
        'delivery_warehouses',
        WAREHOUSE_COLUMNS,
        parsed.name,
      );
      if (clash && clash.id !== id) throw new BadRequestException(`仓库「${parsed.name}」已存在`);
    }
    const row = await this.db.queryOne<WarehouseRow>(
      `UPDATE delivery_warehouses SET
         name = COALESCE($2, name),
         address = COALESCE($3, address),
         consignee_company = CASE WHEN $4 THEN $5 ELSE consignee_company END,
         consignee_name = CASE WHEN $6 THEN $7 ELSE consignee_name END,
         consignee_phone = CASE WHEN $8 THEN $9 ELSE consignee_phone END,
         status = COALESCE($10, status),
         incomplete = COALESCE($11, incomplete),
         updated_at = now()
       WHERE id = $1 RETURNING ${WAREHOUSE_COLUMNS}`,
      [
        id,
        parsed.name ?? null,
        parsed.address ?? null,
        parsed.consigneeCompany !== undefined, parsed.consigneeCompany ?? null,
        parsed.consigneeName !== undefined, parsed.consigneeName ?? null,
        parsed.consigneePhone !== undefined, parsed.consigneePhone ?? null,
        parsed.status ?? null,
        parsed.incomplete ?? null,
      ],
    );
    if (!row) throw new NotFoundException(`delivery warehouse not found: ${id}`);
    const record = toWarehouse(row);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action:
        parsed.status === 'disabled' ? PERMISSIONS.WAREHOUSE_DISABLE : PERMISSIONS.WAREHOUSE_UPDATE,
      entity: 'delivery_warehouse',
      entityId: record.id,
      before: toWarehouse(before),
      after: record,
    });
    return record;
  }

  // ------------------------------------------------------ enterprise entities
  async listEnterpriseEntities(query: PaginationQuery): Promise<Paginated<EnterpriseEntity>> {
    const parsed = paginationQuerySchema.parse(query);
    const where: string[] = ['deleted_at IS NULL'];
    const params: unknown[] = [];
    if (parsed.keyword) {
      params.push(`%${parsed.keyword}%`);
      where.push(`name ILIKE $${params.length}`);
    }
    if (parsed.status) {
      params.push(parsed.status);
      where.push(`status = $${params.length}`);
    }
    const whereSql = where.join(' AND ');
    const totalRow = await this.db.queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM enterprise_entities WHERE ${whereSql}`,
      params,
    );
    const offset = (parsed.page - 1) * parsed.pageSize;
    const rows = await this.db.query<EnterpriseEntityRow>(
      `SELECT ${ENTERPRISE_COLUMNS} FROM enterprise_entities WHERE ${whereSql}
       ORDER BY is_active DESC, created_at LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, offset],
    );
    return paginated(rows.map(toEnterpriseEntity), Number(totalRow?.count ?? 0), parsed.page, parsed.pageSize);
  }

  async createEnterpriseEntity(
    input: CreateEnterpriseEntityRequest,
    actorId: string,
  ): Promise<CreateArchiveResult<EnterpriseEntity>> {
    const parsed = createEnterpriseEntityRequestSchema.parse(input);
    const existing = await this.findByNormalizedName<EnterpriseEntityRow>(
      'enterprise_entities',
      ENTERPRISE_COLUMNS,
      parsed.name,
    );
    if (existing) {
      if (existing.status === 'disabled') {
        throw new BadRequestException(`企业主体「${existing.name}」已存在但已停用，请在维护界面启用或换个名称`);
      }
      return { record: toEnterpriseEntity(existing), alreadyExists: true };
    }
    // New entities are never active at creation (design 2026-12-11):
    // becoming the可用主体 goes through the activate endpoint only.
    const row = await this.db.queryOne<EnterpriseEntityRow>(
      `INSERT INTO enterprise_entities (name, address, contact_name, contact_phone, contact_email,
         tax_no, incomplete, created_from, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${ENTERPRISE_COLUMNS}`,
      [
        parsed.name,
        parsed.address ?? null,
        parsed.contactName ?? null,
        parsed.contactPhone ?? null,
        parsed.contactEmail ?? null,
        parsed.taxNo ?? null,
        parsed.quickCreate,
        parsed.createdFrom,
        actorId,
      ],
    );
    if (!row) throw new BadRequestException('enterprise entity creation failed');
    const record = toEnterpriseEntity(row);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: PERMISSIONS.ENTERPRISE_CREATE,
      entity: 'enterprise_entity',
      entityId: record.id,
      before: null,
      after: { ...record, via: parsed.createdFrom },
    });
    return { record, alreadyExists: false };
  }

  async updateEnterpriseEntity(
    id: string,
    input: UpdateEnterpriseEntityRequest,
    actorId: string,
  ): Promise<EnterpriseEntity> {
    const parsed = updateEnterpriseEntityRequestSchema.parse(input);
    const before = await this.db.queryOne<EnterpriseEntityRow>(
      `SELECT ${ENTERPRISE_COLUMNS} FROM enterprise_entities WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    if (!before) throw new NotFoundException(`enterprise entity not found: ${id}`);
    if (parsed.name && normalizeOptionName(parsed.name) !== normalizeOptionName(before.name)) {
      const clash = await this.findByNormalizedName<EnterpriseEntityRow>(
        'enterprise_entities',
        ENTERPRISE_COLUMNS,
        parsed.name,
      );
      if (clash && clash.id !== id) throw new BadRequestException(`企业主体「${parsed.name}」已存在`);
    }
    // is_active is deliberately absent here (design 2026-12-11): a plain
    // update can never switch the可用主体 — only activateEnterpriseEntity can.
    const row = await this.db.queryOne<EnterpriseEntityRow>(
      `UPDATE enterprise_entities SET
         name = COALESCE($2, name),
         address = CASE WHEN $3 THEN $4 ELSE address END,
         contact_name = CASE WHEN $5 THEN $6 ELSE contact_name END,
         contact_phone = CASE WHEN $7 THEN $8 ELSE contact_phone END,
         contact_email = CASE WHEN $9 THEN $10 ELSE contact_email END,
         tax_no = CASE WHEN $11 THEN $12 ELSE tax_no END,
         status = COALESCE($13, status),
         incomplete = COALESCE($14, incomplete),
         updated_at = now()
       WHERE id = $1 RETURNING ${ENTERPRISE_COLUMNS}`,
      [
        id,
        parsed.name ?? null,
        parsed.address !== undefined, parsed.address ?? null,
        parsed.contactName !== undefined, parsed.contactName ?? null,
        parsed.contactPhone !== undefined, parsed.contactPhone ?? null,
        parsed.contactEmail !== undefined, parsed.contactEmail ?? null,
        parsed.taxNo !== undefined, parsed.taxNo ?? null,
        parsed.status ?? null,
        parsed.incomplete ?? null,
      ],
    );
    if (!row) throw new NotFoundException(`enterprise entity not found: ${id}`);
    const record = toEnterpriseEntity(row);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action:
        parsed.status === 'disabled' ? PERMISSIONS.ENTERPRISE_DISABLE : PERMISSIONS.ENTERPRISE_UPDATE,
      entity: 'enterprise_entity',
      entityId: record.id,
      before: toEnterpriseEntity(before),
      after: record,
    });
    return record;
  }

  /**
   * Make one entity the single active （可用） subject (design 2026-12-11).
   * The caller must retype the entity's full name (`confirmName`, compared
   * trimmed against the stored name) — a mismatch is a 400 and nothing
   * changes. The switch itself is one transaction: every other entity is
   * deactivated, the target is activated and forced to status 'enabled'
   * (the partial unique index on is_active is the backstop).
   */
  async activateEnterpriseEntity(
    id: string,
    input: ActivateEnterpriseEntityRequest,
    actorId: string,
  ): Promise<EnterpriseEntity> {
    const parsed = activateEnterpriseEntityRequestSchema.parse(input);
    const before = await this.db.queryOne<EnterpriseEntityRow>(
      `SELECT ${ENTERPRISE_COLUMNS} FROM enterprise_entities WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    if (!before) throw new NotFoundException(`enterprise entity not found: ${id}`);
    if (parsed.confirmName.trim() !== before.name) {
      throw new BadRequestException(
        `输入的主体名称与「${before.name}」不一致，启用未执行`,
      );
    }
    const previousActive = await this.db.queryOne<EnterpriseEntityRow>(
      `SELECT ${ENTERPRISE_COLUMNS} FROM enterprise_entities
       WHERE is_active AND deleted_at IS NULL AND id <> $1`,
      [id],
    );
    const row = await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE enterprise_entities SET is_active = false, updated_at = now()
         WHERE is_active AND deleted_at IS NULL AND id <> $1`,
        [id],
      );
      const result = await client.query<EnterpriseEntityRow>(
        `UPDATE enterprise_entities SET is_active = true, status = 'enabled', updated_at = now()
         WHERE id = $1 AND deleted_at IS NULL RETURNING ${ENTERPRISE_COLUMNS}`,
        [id],
      );
      return result.rows[0] ?? null;
    });
    if (!row) throw new NotFoundException(`enterprise entity not found: ${id}`);
    const record = toEnterpriseEntity(row);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: 'enterprise.activate',
      entity: 'enterprise_entity',
      entityId: record.id,
      before: {
        ...toEnterpriseEntity(before),
        previouslyActive: previousActive
          ? { id: previousActive.id, name: previousActive.name }
          : null,
      },
      after: record,
    });
    return record;
  }

  // --------------------------------------------------------- billing profiles
  /** Resolve the display name snapshot for a billing profile's owner. */
  private async resolveBillingOwnerName(
    ownerKind: 'enterprise' | 'supplier',
    ownerId: string,
  ): Promise<string> {
    const table = ownerKind === 'enterprise' ? 'enterprise_entities' : 'suppliers';
    const row = await this.db.queryOne<{ name: string }>(
      `SELECT name FROM ${table} WHERE id = $1 AND deleted_at IS NULL`,
      [ownerId],
    );
    if (!row) {
      throw new BadRequestException(
        ownerKind === 'enterprise' ? `企业主体不存在：${ownerId}` : `供应商不存在：${ownerId}`,
      );
    }
    return row.name;
  }

  async listBillingProfiles(query: PaginationQuery): Promise<Paginated<BillingProfile>> {
    const parsed = paginationQuerySchema.parse(query);
    const where: string[] = ['deleted_at IS NULL'];
    const params: unknown[] = [];
    if (parsed.keyword) {
      params.push(`%${parsed.keyword}%`);
      where.push(`(title ILIKE $${params.length} OR owner_name ILIKE $${params.length})`);
    }
    if (parsed.status) {
      params.push(parsed.status);
      where.push(`status = $${params.length}`);
    }
    const whereSql = where.join(' AND ');
    const totalRow = await this.db.queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM billing_profiles WHERE ${whereSql}`,
      params,
    );
    const offset = (parsed.page - 1) * parsed.pageSize;
    const rows = await this.db.query<BillingProfileRow>(
      `SELECT ${BILLING_COLUMNS} FROM billing_profiles WHERE ${whereSql}
       ORDER BY created_at LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, offset],
    );
    return paginated(rows.map(toBillingProfile), Number(totalRow?.count ?? 0), parsed.page, parsed.pageSize);
  }

  async createBillingProfile(
    input: CreateBillingProfileRequest,
    actorId: string,
  ): Promise<CreateArchiveResult<BillingProfile>> {
    const parsed = createBillingProfileRequestSchema.parse(input);
    const ownerName = await this.resolveBillingOwnerName(parsed.ownerKind, parsed.ownerId);
    // One owner may hold several profiles (different invoice types), but an
    // exact owner + title + invoice-type duplicate is returned, not copied.
    const duplicates = await this.db.query<BillingProfileRow>(
      `SELECT ${BILLING_COLUMNS} FROM billing_profiles
       WHERE owner_kind = $1 AND owner_id = $2 AND invoice_type = $3 AND deleted_at IS NULL`,
      [parsed.ownerKind, parsed.ownerId, parsed.invoiceType],
    );
    const existing = duplicates.find(
      (row) => normalizeOptionName(row.title) === normalizeOptionName(parsed.title),
    );
    if (existing) {
      if (existing.status === 'disabled') {
        throw new BadRequestException(`开票信息「${existing.title}」已存在但已停用，请在维护界面启用或换个抬头`);
      }
      return { record: toBillingProfile(existing), alreadyExists: true };
    }
    const row = await this.db.queryOne<BillingProfileRow>(
      `INSERT INTO billing_profiles (owner_kind, owner_id, owner_name, title, tax_no, address,
         phone, bank_name, bank_account, invoice_type, recipient_email, remarks,
         incomplete, created_from, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING ${BILLING_COLUMNS}`,
      [
        parsed.ownerKind,
        parsed.ownerId,
        ownerName,
        parsed.title,
        parsed.taxNo,
        parsed.address ?? null,
        parsed.phone ?? null,
        parsed.bankName ?? null,
        parsed.bankAccount ?? null,
        parsed.invoiceType,
        parsed.recipientEmail ?? null,
        parsed.remarks ?? null,
        parsed.quickCreate,
        parsed.createdFrom,
        actorId,
      ],
    );
    if (!row) throw new BadRequestException('billing profile creation failed');
    const record = toBillingProfile(row);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: PERMISSIONS.BILLING_CREATE,
      entity: 'billing_profile',
      entityId: record.id,
      before: null,
      after: { ...record, via: parsed.createdFrom },
    });
    return { record, alreadyExists: false };
  }

  async updateBillingProfile(
    id: string,
    input: UpdateBillingProfileRequest,
    actorId: string,
  ): Promise<BillingProfile> {
    const parsed = updateBillingProfileRequestSchema.parse(input);
    const before = await this.db.queryOne<BillingProfileRow>(
      `SELECT ${BILLING_COLUMNS} FROM billing_profiles WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    if (!before) throw new NotFoundException(`billing profile not found: ${id}`);
    const ownerKind = parsed.ownerKind ?? before.owner_kind;
    const ownerId = parsed.ownerId ?? before.owner_id;
    const ownerName =
      parsed.ownerKind !== undefined || parsed.ownerId !== undefined
        ? await this.resolveBillingOwnerName(ownerKind, ownerId)
        : before.owner_name;
    const row = await this.db.queryOne<BillingProfileRow>(
      `UPDATE billing_profiles SET
         owner_kind = $2,
         owner_id = $3,
         owner_name = $4,
         title = COALESCE($5, title),
         tax_no = CASE WHEN $6 THEN $7 ELSE tax_no END,
         address = CASE WHEN $8 THEN $9 ELSE address END,
         phone = CASE WHEN $10 THEN $11 ELSE phone END,
         bank_name = CASE WHEN $12 THEN $13 ELSE bank_name END,
         bank_account = CASE WHEN $14 THEN $15 ELSE bank_account END,
         invoice_type = COALESCE($16, invoice_type),
         recipient_email = CASE WHEN $17 THEN $18 ELSE recipient_email END,
         remarks = CASE WHEN $19 THEN $20 ELSE remarks END,
         status = COALESCE($21, status),
         incomplete = COALESCE($22, incomplete),
         updated_at = now()
       WHERE id = $1 RETURNING ${BILLING_COLUMNS}`,
      [
        id,
        ownerKind,
        ownerId,
        ownerName,
        parsed.title ?? null,
        parsed.taxNo !== undefined, parsed.taxNo ?? null,
        parsed.address !== undefined, parsed.address ?? null,
        parsed.phone !== undefined, parsed.phone ?? null,
        parsed.bankName !== undefined, parsed.bankName ?? null,
        parsed.bankAccount !== undefined, parsed.bankAccount ?? null,
        parsed.invoiceType ?? null,
        parsed.recipientEmail !== undefined, parsed.recipientEmail ?? null,
        parsed.remarks !== undefined, parsed.remarks ?? null,
        parsed.status ?? null,
        parsed.incomplete ?? null,
      ],
    );
    if (!row) throw new NotFoundException(`billing profile not found: ${id}`);
    const record = toBillingProfile(row);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action:
        parsed.status === 'disabled' ? PERMISSIONS.BILLING_DISABLE : PERMISSIONS.BILLING_UPDATE,
      entity: 'billing_profile',
      entityId: record.id,
      before: toBillingProfile(before),
      after: record,
    });
    return record;
  }
}
