import { Injectable } from '@nestjs/common';
import {
  paginated,
  paginationQuerySchema,
  type DeliveryWarehouse,
  type Paginated,
  type PaginationQuery,
  type Supplier,
} from '@nexora/shared';
import { DatabaseService } from '../db/database.service';

interface SupplierRow {
  id: string;
  name: string;
  address: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  manufacturer_name: string | null;
  status: 'enabled' | 'disabled';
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
  [key: string]: unknown;
}

/**
 * Read-only lookups for the purchase-order form: the supplier dropdown
 * (seller snapshot source) and the common delivery-warehouse dropdown.
 * Creation/editing of these master records belongs to the master-data
 * module; here they are seeded and read.
 */
@Injectable()
export class PurchaseMasterDataService {
  constructor(private readonly db: DatabaseService) {}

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
      `SELECT id, name, address, contact_name, contact_phone, contact_email,
         manufacturer_name, status
       FROM suppliers WHERE ${whereSql}
       ORDER BY created_at LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, offset],
    );
    return paginated(
      rows.map((row) => ({
        id: row.id,
        name: row.name,
        address: row.address,
        contactName: row.contact_name,
        contactPhone: row.contact_phone,
        contactEmail: row.contact_email,
        manufacturerName: row.manufacturer_name,
        status: row.status,
      })),
      Number(totalRow?.count ?? 0),
      parsed.page,
      parsed.pageSize,
    );
  }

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
      `SELECT id, name, address, consignee_company, consignee_name, consignee_phone, status
       FROM delivery_warehouses WHERE ${whereSql}
       ORDER BY created_at LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, offset],
    );
    return paginated(
      rows.map((row) => ({
        id: row.id,
        name: row.name,
        address: row.address,
        consigneeCompany: row.consignee_company,
        consigneeName: row.consignee_name,
        consigneePhone: row.consignee_phone,
        status: row.status,
      })),
      Number(totalRow?.count ?? 0),
      parsed.page,
      parsed.pageSize,
    );
  }
}
