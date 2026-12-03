import { ConflictException, Injectable } from '@nestjs/common';
import {
  createProductRequestSchema,
  paginationQuerySchema,
  paginated,
  PERMISSIONS,
  type CreateProductRequest,
  type Paginated,
  type PaginationQuery,
  type Product,
} from '@nexora/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';

interface ProductRow {
  id: string;
  sku: string;
  name: string;
  spec: string | null;
  unit: string;
  barcode: string | null;
  category_id: string | null;
  default_purchase_price: string | null;
  default_sale_price: string | null;
  status: 'enabled' | 'disabled';
  [key: string]: unknown;
}

const PRODUCT_COLUMNS = `id, sku, name, spec, unit, barcode, category_id,
  default_purchase_price, default_sale_price, status`;

function toProduct(row: ProductRow): Product {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    spec: row.spec,
    unit: row.unit,
    barcode: row.barcode,
    categoryId: row.category_id,
    defaultPurchasePrice: row.default_purchase_price,
    defaultSalePrice: row.default_sale_price,
    status: row.status,
  };
}

/**
 * Products service (design §4). In module 1 this is intentionally the
 * minimal write/read path that proves the database layer end to end
 * (acceptance §6); the full master-data module lands later.
 *
 * This service method is the only entry point for creating a product
 * (design §8 "actions are tools"): the web UI calls it, and a future AI
 * tool call will call the exact same method with the same zod-validated
 * input, the caller's `product:create` permission checked by the guard,
 * the idempotency key honoured here, and an audit_logs entry written.
 */
@Injectable()
export class ProductsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async list(query: PaginationQuery): Promise<Paginated<Product>> {
    const parsed = paginationQuerySchema.parse(query);
    const where: string[] = ['deleted_at IS NULL'];
    const params: unknown[] = [];
    if (parsed.keyword) {
      params.push(`%${parsed.keyword}%`);
      where.push(`(sku ILIKE $${params.length} OR name ILIKE $${params.length})`);
    }
    if (parsed.status) {
      params.push(parsed.status);
      where.push(`status = $${params.length}`);
    }
    const whereSql = where.join(' AND ');
    const totalRow = await this.db.queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM products WHERE ${whereSql}`,
      params,
    );
    const offset = (parsed.page - 1) * parsed.pageSize;
    const rows = await this.db.query<ProductRow>(
      `SELECT ${PRODUCT_COLUMNS} FROM products WHERE ${whereSql}
       ORDER BY created_at LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, offset],
    );
    return paginated(rows.map(toProduct), Number(totalRow?.count ?? 0), parsed.page, parsed.pageSize);
  }

  async create(
    input: CreateProductRequest,
    actorId: string,
    idempotencyKey?: string,
  ): Promise<Product> {
    const parsed = createProductRequestSchema.parse(input);
    if (idempotencyKey) {
      const existing = await this.db.queryOne<ProductRow>(
        `SELECT ${PRODUCT_COLUMNS} FROM products WHERE idempotency_key = $1`,
        [idempotencyKey],
      );
      if (existing) return toProduct(existing);
    }
    const duplicate = await this.db.queryOne('SELECT id FROM products WHERE sku = $1', [parsed.sku]);
    if (duplicate) throw new ConflictException(`product sku already exists: ${parsed.sku}`);
    const row = await this.db.queryOne<ProductRow>(
      `INSERT INTO products (sku, name, spec, unit, barcode, category_id,
         default_purchase_price, default_sale_price, idempotency_key, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING ${PRODUCT_COLUMNS}`,
      [
        parsed.sku,
        parsed.name,
        parsed.spec ?? null,
        parsed.unit,
        parsed.barcode ?? null,
        parsed.categoryId ?? null,
        parsed.defaultPurchasePrice ?? null,
        parsed.defaultSalePrice ?? null,
        idempotencyKey ?? null,
        actorId,
      ],
    );
    if (!row) throw new ConflictException('product creation failed');
    const product = toProduct(row);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: PERMISSIONS.PRODUCT_CREATE,
      entity: 'product',
      entityId: product.id,
      before: null,
      after: product,
    });
    return product;
  }
}
