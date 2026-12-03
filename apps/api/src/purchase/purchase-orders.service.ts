import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  amountInWords,
  BUYER_DEFAULT,
  createPurchaseOrderRequestSchema,
  multiplyQuantityPrice,
  paginated,
  paginationQuerySchema,
  PERMISSIONS,
  sumMoney,
  type CreatePurchaseOrderRequest,
  type Paginated,
  type PaginationQuery,
  type PurchaseOrder,
  type PurchaseOrderItem,
  type PurchaseOrderListItem,
} from '@nexora/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';

interface PurchaseOrderRow {
  id: string;
  po_no: string;
  order_date: string;
  currency: string;
  incoterms: string | null;
  payment_terms: string | null;
  expected_delivery_date: string | null;
  tax_rate: string;
  total_amount: string;
  total_amount_in_words: string;
  status: PurchaseOrder['status'];
  supplier_id: string | null;
  seller_company_name: string | null;
  seller_address: string | null;
  seller_contact_name: string | null;
  seller_contact_phone: string | null;
  seller_contact_email: string | null;
  buyer_company_name: string;
  buyer_address: string | null;
  buyer_contact_name: string | null;
  buyer_contact_phone: string | null;
  buyer_contact_email: string | null;
  delivery_warehouse_id: string | null;
  delivery_warehouse_name: string | null;
  delivery_warehouse_address: string | null;
  delivery_consignee_company: string | null;
  delivery_consignee_name: string | null;
  delivery_consignee_phone: string | null;
  remarks_custom: string | null;
  quality_docs_required: string[];
  created_by: string | null;
  created_at: Date | string;
  [key: string]: unknown;
}

interface PurchaseOrderItemRow {
  id: string;
  line_no: number;
  product_id: string | null;
  product_name: string;
  spec_grade: string | null;
  cas_no: string | null;
  packaging: string | null;
  quantity: string;
  unit: string;
  unit_price_tax_included: string;
  amount_tax_included: string;
  line_delivery_date: string | null;
  [key: string]: unknown;
}

interface SupplierRow {
  id: string;
  name: string;
  address: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  [key: string]: unknown;
}

interface WarehouseRow {
  id: string;
  name: string;
  address: string;
  consignee_company: string | null;
  consignee_name: string | null;
  consignee_phone: string | null;
  [key: string]: unknown;
}

const ORDER_COLUMNS = `id, po_no, order_date::text AS order_date, currency, incoterms,
  payment_terms, expected_delivery_date::text AS expected_delivery_date, tax_rate::text AS tax_rate,
  total_amount::text AS total_amount, total_amount_in_words, status, supplier_id,
  seller_company_name, seller_address, seller_contact_name, seller_contact_phone,
  seller_contact_email, buyer_company_name, buyer_address, buyer_contact_name,
  buyer_contact_phone, buyer_contact_email, delivery_warehouse_id, delivery_warehouse_name,
  delivery_warehouse_address, delivery_consignee_company, delivery_consignee_name,
  delivery_consignee_phone, remarks_custom, quality_docs_required, created_by, created_at`;

const ITEM_COLUMNS = `id, line_no, product_id, product_name, spec_grade, cas_no, packaging,
  quantity::text AS quantity, unit, unit_price_tax_included::text AS unit_price_tax_included,
  amount_tax_included::text AS amount_tax_included,
  line_delivery_date::text AS line_delivery_date`;

function toOrder(row: PurchaseOrderRow, items: PurchaseOrderItem[]): PurchaseOrder {
  return {
    id: row.id,
    poNo: row.po_no,
    orderDate: row.order_date,
    currency: row.currency,
    incoterms: row.incoterms,
    paymentTerms: row.payment_terms,
    expectedDeliveryDate: row.expected_delivery_date,
    taxRate: row.tax_rate,
    totalAmount: row.total_amount,
    totalAmountInWords: row.total_amount_in_words,
    status: row.status,
    supplierId: row.supplier_id,
    sellerCompanyName: row.seller_company_name,
    sellerAddress: row.seller_address,
    sellerContactName: row.seller_contact_name,
    sellerContactPhone: row.seller_contact_phone,
    sellerContactEmail: row.seller_contact_email,
    buyerCompanyName: row.buyer_company_name,
    buyerAddress: row.buyer_address,
    buyerContactName: row.buyer_contact_name,
    buyerContactPhone: row.buyer_contact_phone,
    buyerContactEmail: row.buyer_contact_email,
    deliveryWarehouseId: row.delivery_warehouse_id,
    deliveryWarehouseName: row.delivery_warehouse_name,
    deliveryWarehouseAddress: row.delivery_warehouse_address,
    deliveryConsigneeCompany: row.delivery_consignee_company,
    deliveryConsigneeName: row.delivery_consignee_name,
    deliveryConsigneePhone: row.delivery_consignee_phone,
    remarksCustom: row.remarks_custom,
    qualityDocsRequired: row.quality_docs_required ?? [],
    createdBy: row.created_by,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    items,
  };
}

function toItem(row: PurchaseOrderItemRow): PurchaseOrderItem {
  return {
    id: row.id,
    lineNo: row.line_no,
    productId: row.product_id,
    productName: row.product_name,
    specGrade: row.spec_grade,
    casNo: row.cas_no,
    packaging: row.packaging,
    quantity: row.quantity,
    unit: row.unit,
    unitPriceTaxIncluded: row.unit_price_tax_included,
    amountTaxIncluded: row.amount_tax_included,
    lineDeliveryDate: row.line_delivery_date,
  };
}

function todayInShanghai(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
}

/**
 * Purchase orders (PO design 2026-12-04). Like products, the create method
 * is the single entry point (design §8): zod-validated input, the caller's
 * `purchase:create` permission checked by the guard, idempotency honoured,
 * audit written. Line amounts and the total are always recomputed here
 * with decimal-string math — client-sent amounts are never trusted.
 */
@Injectable()
export class PurchaseOrdersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async list(query: PaginationQuery): Promise<Paginated<PurchaseOrderListItem>> {
    const parsed = paginationQuerySchema.parse(query);
    const where: string[] = ['deleted_at IS NULL'];
    const params: unknown[] = [];
    if (parsed.keyword) {
      params.push(`%${parsed.keyword}%`);
      where.push(`(po_no ILIKE $${params.length} OR seller_company_name ILIKE $${params.length})`);
    }
    if (parsed.status) {
      params.push(parsed.status);
      where.push(`status = $${params.length}`);
    }
    const whereSql = where.join(' AND ');
    const totalRow = await this.db.queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM purchase_orders WHERE ${whereSql}`,
      params,
    );
    const offset = (parsed.page - 1) * parsed.pageSize;
    const rows = await this.db.query<PurchaseOrderRow>(
      `SELECT ${ORDER_COLUMNS} FROM purchase_orders WHERE ${whereSql}
       ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, offset],
    );
    return paginated(
      rows.map((row) => toOrder(row, [])),
      Number(totalRow?.count ?? 0),
      parsed.page,
      parsed.pageSize,
    );
  }

  async getById(id: string): Promise<PurchaseOrder> {
    const row = await this.db.queryOne<PurchaseOrderRow>(
      `SELECT ${ORDER_COLUMNS} FROM purchase_orders WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    if (!row) throw new NotFoundException(`purchase order not found: ${id}`);
    const itemRows = await this.db.query<PurchaseOrderItemRow>(
      `SELECT ${ITEM_COLUMNS} FROM purchase_order_items
       WHERE purchase_order_id = $1 AND deleted_at IS NULL ORDER BY line_no`,
      [id],
    );
    return toOrder(row, itemRows.map(toItem));
  }

  async create(
    input: CreatePurchaseOrderRequest,
    actorId: string,
    idempotencyKey?: string,
  ): Promise<PurchaseOrder> {
    const parsed = createPurchaseOrderRequestSchema.parse(input);
    if (idempotencyKey) {
      const existing = await this.db.queryOne<PurchaseOrderRow>(
        `SELECT ${ORDER_COLUMNS} FROM purchase_orders WHERE idempotency_key = $1`,
        [idempotencyKey],
      );
      if (existing) return this.getById(existing.id);
    }

    const submitted = parsed.status === 'submitted';
    const orderDate = parsed.orderDate ?? todayInShanghai();

    // Snapshot the seller from the supplier record; per-order overrides win
    // and never write back to the supplier master data.
    let supplier: SupplierRow | null = null;
    if (parsed.supplierId) {
      supplier = await this.db.queryOne<SupplierRow>(
        `SELECT id, name, address, contact_name, contact_phone, contact_email
         FROM suppliers WHERE id = $1 AND deleted_at IS NULL`,
        [parsed.supplierId],
      );
      if (!supplier) throw new BadRequestException(`supplier not found: ${parsed.supplierId}`);
    }
    let warehouse: WarehouseRow | null = null;
    if (parsed.deliveryWarehouseId) {
      warehouse = await this.db.queryOne<WarehouseRow>(
        `SELECT id, name, address, consignee_company, consignee_name, consignee_phone
         FROM delivery_warehouses WHERE id = $1 AND deleted_at IS NULL`,
        [parsed.deliveryWarehouseId],
      );
      if (!warehouse) {
        throw new BadRequestException(`delivery warehouse not found: ${parsed.deliveryWarehouseId}`);
      }
    }

    const sellerCompanyName = parsed.sellerCompanyName ?? supplier?.name ?? null;
    const deliveryAddress = parsed.deliveryWarehouseAddress ?? warehouse?.address ?? null;

    // Line amounts are recomputed server-side from quantity × price.
    const items = parsed.items.map((item) => ({
      ...item,
      amountTaxIncluded: multiplyQuantityPrice(item.quantity, item.unitPriceTaxIncluded),
    }));

    if (submitted) {
      const problems: string[] = [];
      if (!parsed.supplierId && !sellerCompanyName) problems.push('supplier is required');
      if (!parsed.deliveryWarehouseId && !deliveryAddress) {
        problems.push('delivery warehouse is required');
      }
      if (items.length === 0) problems.push('at least one order line is required');
      items.forEach((item, index) => {
        if (!item.productName.trim()) problems.push(`line ${index + 1}: product name is required`);
        if (!(Number(item.quantity) > 0)) problems.push(`line ${index + 1}: quantity must be > 0`);
        if (!(Number(item.unitPriceTaxIncluded) > 0)) {
          problems.push(`line ${index + 1}: unit price must be > 0`);
        }
      });
      if (problems.length > 0) throw new BadRequestException(problems.join('; '));
    }

    const totalAmount = sumMoney(items.map((item) => item.amountTaxIncluded));
    const totalAmountInWords = amountInWords(totalAmount);
    const datePart = orderDate.replace(/-/g, '');

    const order = await this.db.transaction(async (client) => {
      // Serialize po_no allocation per order date so concurrent creates
      // cannot take the same daily sequence.
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`po_no_${datePart}`]);
      const seqRow = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM purchase_orders WHERE po_no LIKE $1`,
        [`FG-${datePart}-%`],
      );
      const poNo = `FG-${datePart}-${Number(seqRow.rows[0]?.count ?? 0) + 1}`;
      const header = await client.query<PurchaseOrderRow>(
        `INSERT INTO purchase_orders (
           po_no, order_date, currency, incoterms, payment_terms, expected_delivery_date,
           tax_rate, total_amount, total_amount_in_words, status,
           supplier_id, seller_company_name, seller_address, seller_contact_name,
           seller_contact_phone, seller_contact_email,
           buyer_company_name, buyer_address, buyer_contact_name, buyer_contact_phone,
           buyer_contact_email,
           delivery_warehouse_id, delivery_warehouse_name, delivery_warehouse_address,
           delivery_consignee_company, delivery_consignee_name, delivery_consignee_phone,
           remarks_custom, quality_docs_required, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
                 $22,$23,$24,$25,$26,$27,$28,$29::jsonb,$30,$31)
         RETURNING ${ORDER_COLUMNS}`,
        [
          poNo,
          orderDate,
          parsed.currency,
          parsed.incoterms ?? null,
          parsed.paymentTerms ?? null,
          parsed.expectedDeliveryDate ?? null,
          parsed.taxRate,
          totalAmount,
          totalAmountInWords,
          parsed.status,
          parsed.supplierId ?? null,
          sellerCompanyName,
          parsed.sellerAddress ?? supplier?.address ?? null,
          parsed.sellerContactName ?? supplier?.contact_name ?? null,
          parsed.sellerContactPhone ?? supplier?.contact_phone ?? null,
          parsed.sellerContactEmail ?? supplier?.contact_email ?? null,
          parsed.buyerCompanyName ?? BUYER_DEFAULT.buyerCompanyName,
          parsed.buyerAddress ?? BUYER_DEFAULT.buyerAddress,
          parsed.buyerContactName ?? BUYER_DEFAULT.buyerContactName,
          parsed.buyerContactPhone ?? BUYER_DEFAULT.buyerContactPhone,
          parsed.buyerContactEmail ?? BUYER_DEFAULT.buyerContactEmail,
          parsed.deliveryWarehouseId ?? null,
          warehouse?.name ?? null,
          deliveryAddress,
          parsed.deliveryConsigneeCompany ?? warehouse?.consignee_company ?? null,
          parsed.deliveryConsigneeName ?? warehouse?.consignee_name ?? null,
          parsed.deliveryConsigneePhone ?? warehouse?.consignee_phone ?? null,
          parsed.remarksCustom ?? null,
          JSON.stringify(parsed.qualityDocsRequired),
          idempotencyKey ?? null,
          actorId,
        ],
      );
      const headerRow = header.rows[0];
      if (!headerRow) throw new BadRequestException('purchase order creation failed');
      const itemRows: PurchaseOrderItemRow[] = [];
      for (const [index, item] of items.entries()) {
        const inserted = await client.query<PurchaseOrderItemRow>(
          `INSERT INTO purchase_order_items (
             purchase_order_id, line_no, product_id, product_name, spec_grade, cas_no,
             packaging, quantity, unit, unit_price_tax_included, amount_tax_included,
             line_delivery_date, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
           RETURNING ${ITEM_COLUMNS}`,
          [
            headerRow.id,
            index + 1,
            item.productId ?? null,
            item.productName,
            item.specGrade ?? null,
            item.casNo ?? null,
            item.packaging ?? null,
            item.quantity,
            item.unit,
            item.unitPriceTaxIncluded,
            item.amountTaxIncluded,
            item.lineDeliveryDate ?? parsed.expectedDeliveryDate ?? null,
            actorId,
          ],
        );
        const insertedRow = inserted.rows[0];
        if (insertedRow) itemRows.push(insertedRow);
      }
      return toOrder(headerRow, itemRows.map(toItem));
    });

    await this.audit.record({
      actorId,
      actorType: 'user',
      action: PERMISSIONS.PURCHASE_CREATE,
      entity: 'purchase_order',
      entityId: order.id,
      before: null,
      after: order,
    });
    return order;
  }
}
