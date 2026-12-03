import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  createDeliveryWarehouseRequestSchema,
  createManufacturerRequestSchema,
  createSupplierRequestSchema,
  normalizeOptionName,
  paginated,
  paginationQuerySchema,
  PERMISSIONS,
  updateDeliveryWarehouseRequestSchema,
  updateManufacturerRequestSchema,
  updateSupplierRequestSchema,
  type CreateArchiveResult,
  type CreateDeliveryWarehouseRequest,
  type CreateManufacturerRequest,
  type CreateSupplierRequest,
  type DeliveryWarehouse,
  type Manufacturer,
  type Paginated,
  type PaginationQuery,
  type Supplier,
  type UpdateDeliveryWarehouseRequest,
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

const SUPPLIER_COLUMNS = `id, name, address, contact_name, contact_phone, contact_email,
  manufacturer_name, status, incomplete, created_from`;
const WAREHOUSE_COLUMNS = `id, name, address, consignee_company, consignee_name,
  consignee_phone, status, incomplete, created_from`;
const MANUFACTURER_COLUMNS = `id, name, address, contact_name, contact_phone, contact_email,
  status, incomplete, created_from`;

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
    table: 'suppliers' | 'manufacturers' | 'delivery_warehouses',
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
}
