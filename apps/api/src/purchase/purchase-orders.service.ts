import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  addQuantities,
  amountInWords,
  BUYER_DEFAULT,
  compareQuantities,
  createPurchaseOrderRequestSchema,
  multiplyQuantityPrice,
  paginated,
  paginationQuerySchema,
  PERMISSIONS,
  subtractQuantities,
  sumMoney,
  type CreatePurchaseOrderRequest,
  type Paginated,
  type PaginationQuery,
  type PurchaseOrder,
  type PurchaseOrderItem,
  type PurchaseHistoryCombo,
  type PurchaseOrderListItem,
} from '@nexora/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';
import { MaterialsService } from './materials.service';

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
  source_type: 'pr' | 'none';
  no_pr_reason: string | null;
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
  source_pr_id: string | null;
  source_pr_item_id: string | null;
  source_pr_no: string | null;
  material_id: string | null;
  material_code: string | null;
  material_status?: string | null;
  manufacturer_id: string | null;
  manufacturer_name: string | null;
  [key: string]: unknown;
}

interface PrLineLockRow {
  id: string;
  pr_id: string;
  pr_no: string;
  pr_status: string;
  quantity_requested: string;
  quantity_ordered: string;
  line_closed: boolean;
  [key: string]: unknown;
}

/** One requisition occupation/release performed alongside a PO transition. */
interface PrOccupation {
  prItemId: string;
  prId: string;
  prNo: string;
  quantity: string;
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
  delivery_consignee_phone, remarks_custom, quality_docs_required, source_type,
  no_pr_reason, created_by, created_at`;

const ITEM_COLUMNS = `id, line_no, product_id, product_name, spec_grade, cas_no, packaging,
  quantity::text AS quantity, unit, unit_price_tax_included::text AS unit_price_tax_included,
  amount_tax_included::text AS amount_tax_included,
  line_delivery_date::text AS line_delivery_date,
  source_pr_id, source_pr_item_id, source_pr_no, material_id, material_code,
  manufacturer_id, manufacturer_name,
  received_qty::text AS received_qty, accepted_qty::text AS accepted_qty,
  stocked_qty::text AS stocked_qty`;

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
    sourceType: row.source_type ?? 'none',
    noPrReason: row.no_pr_reason,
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
    sourcePrId: row.source_pr_id,
    sourcePrItemId: row.source_pr_item_id,
    sourcePrNo: row.source_pr_no,
    materialId: row.material_id,
    materialCode: row.material_code,
    materialStatus: row.material_status ?? null,
    manufacturerId: row.manufacturer_id ?? null,
    manufacturerName: row.manufacturer_name ?? null,
    receivedQty: (row.received_qty as string) ?? '0.0000',
    acceptedQty: (row.accepted_qty as string) ?? '0.0000',
    stockedQty: (row.stocked_qty as string) ?? '0.0000',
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
    private readonly materials: MaterialsService,
  ) {}

  /**
   * Trial version (2026-12-15): distinct supplier × material × manufacturer
   * combinations from purchase-order history. Filter by any one dimension;
   * the form uses the result to offer the other two from real history.
   * Cancelled orders are excluded.
   */
  async historyCombos(filter: {
    supplierId?: string;
    materialId?: string;
    manufacturerId?: string;
  }): Promise<PurchaseHistoryCombo[]> {
    const where: string[] = [`po.deleted_at IS NULL`, `po.status <> 'cancelled'`];
    const params: unknown[] = [];
    if (filter.supplierId) {
      params.push(filter.supplierId);
      where.push(`po.supplier_id = $${params.length}`);
    }
    if (filter.materialId) {
      params.push(filter.materialId);
      where.push(`i.material_id = $${params.length}`);
    }
    if (filter.manufacturerId) {
      params.push(filter.manufacturerId);
      where.push(`i.manufacturer_id = $${params.length}`);
    }
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT po.supplier_id, s.name AS supplier_name,
              i.material_id, i.material_code, i.product_name AS material_name,
              i.manufacturer_id, i.manufacturer_name,
              MAX(po.order_date)::text AS last_order_date,
              COUNT(*)::int AS order_count
       FROM purchase_order_items i
       JOIN purchase_orders po ON po.id = i.purchase_order_id
       LEFT JOIN suppliers s ON s.id = po.supplier_id
       WHERE ${where.join(' AND ')} AND i.deleted_at IS NULL
       GROUP BY po.supplier_id, s.name, i.material_id, i.material_code,
                i.product_name, i.manufacturer_id, i.manufacturer_name
       ORDER BY MAX(po.order_date) DESC, i.product_name
       LIMIT 200`,
      params,
    );
    return rows.map((r) => ({
      supplierId: (r.supplier_id as string) ?? null,
      supplierName: (r.supplier_name as string) ?? null,
      materialId: (r.material_id as string) ?? null,
      materialCode: (r.material_code as string) ?? null,
      materialName: String(r.material_name),
      manufacturerId: (r.manufacturer_id as string) ?? null,
      manufacturerName: (r.manufacturer_name as string) ?? null,
      lastOrderDate: (r.last_order_date as string) ?? null,
      orderCount: Number(r.order_count ?? 0),
    }));
  }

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
    // Live material status (design 2026-12-14): the code is a snapshot on
    // the line; the status is read from the material record so a draft
    // material line stays visibly flagged 未启用 until it is approved.
    const materialIds = [...new Set(itemRows.map((r) => r.material_id).filter(Boolean))];
    if (materialIds.length > 0) {
      const statuses = await this.db.query<{ id: string; status: string }>(
        `SELECT id, status FROM materials WHERE id = ANY($1::uuid[])`,
        [materialIds],
      );
      const byId = new Map(statuses.map((s) => [s.id, s.status]));
      for (const itemRow of itemRows) {
        itemRow.material_status = itemRow.material_id ? (byId.get(itemRow.material_id) ?? null) : null;
      }
    }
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

    // Buyer letterhead (design 2026-12-10, activation model 2026-12-11):
    // the single active （可用） enterprise entity wins over the hardcoded
    // BUYER_DEFAULT constant, which remains the fallback when no entity
    // has been activated yet.
    const activeEntity = await this.db.queryOne<{
      name: string;
      address: string | null;
      contact_name: string | null;
      contact_phone: string | null;
      contact_email: string | null;
    }>(
      `SELECT name, address, contact_name, contact_phone, contact_email
       FROM enterprise_entities
       WHERE is_active AND deleted_at IS NULL
       ORDER BY created_at LIMIT 1`,
    );
    const buyerFallback = {
      companyName: activeEntity?.name ?? BUYER_DEFAULT.buyerCompanyName,
      address: activeEntity?.address ?? BUYER_DEFAULT.buyerAddress,
      contactName: activeEntity?.contact_name ?? BUYER_DEFAULT.buyerContactName,
      contactPhone: activeEntity?.contact_phone ?? BUYER_DEFAULT.buyerContactPhone,
      contactEmail: activeEntity?.contact_email ?? BUYER_DEFAULT.buyerContactEmail,
    };

    // Line amounts are recomputed server-side from quantity × price.
    const items = parsed.items.map((item) => ({
      ...item,
      amountTaxIncluded: multiplyQuantityPrice(item.quantity, item.unitPriceTaxIncluded),
    }));

    // Material links (design 2026-12-14): each referenced material must be
    // active (or a draft from quick-create); the code is snapshotted here.
    const materialCodes: (string | null)[] = [];
    for (const item of parsed.items) {
      if (item.materialId) {
        const usable = await this.materials.assertUsableForDocument(item.materialId);
        materialCodes.push(usable.code);
      } else {
        materialCodes.push(null);
      }
    }

    const hasPrSource = parsed.items.some((item) => item.sourcePrItemId);
    const sourceType: 'pr' | 'none' = hasPrSource ? 'pr' : 'none';

    if (submitted) {
      const problems: string[] = [];
      if (!parsed.supplierId && !sellerCompanyName) problems.push('supplier is required');
      if (!parsed.deliveryWarehouseId && !deliveryAddress) {
        problems.push('delivery warehouse is required');
      }
      if (!hasPrSource && !parsed.noPrReason?.trim()) {
        problems.push('无请购单来源的采购订单，提交时必须填写直接采购原因');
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
    const occupations: PrOccupation[] = [];

    const order = await this.db.transaction(async (client) => {
      // PR-sourced lines: lock each requisition line inside the transaction
      // so two POs submitted concurrently cannot both take the same
      // remaining quantity (design §1.3). Drafts validate the reference but
      // occupy nothing; only a submitted PO occupies.
      const prLines = new Map<string, PrLineLockRow>();
      for (const item of items) {
        if (!item.sourcePrItemId || prLines.has(item.sourcePrItemId)) continue;
        const locked = await client.query<PrLineLockRow>(
          `SELECT i.id, i.purchase_requisition_id AS pr_id, pr.pr_no,
             pr.status AS pr_status,
             i.quantity_requested::text AS quantity_requested,
             i.quantity_ordered::text AS quantity_ordered, i.line_closed
           FROM purchase_requisition_items i
           JOIN purchase_requisitions pr ON pr.id = i.purchase_requisition_id
           WHERE i.id = $1 AND i.deleted_at IS NULL AND pr.deleted_at IS NULL
           FOR UPDATE OF i`,
          [item.sourcePrItemId],
        );
        const line = locked.rows[0];
        if (!line) {
          throw new BadRequestException(`requisition line not found: ${item.sourcePrItemId}`);
        }
        if (line.pr_status !== 'approved') {
          throw new BadRequestException(
            `请购单 ${line.pr_no} 未审核通过（当前状态 ${line.pr_status}），不能选用`,
          );
        }
        if (line.line_closed) {
          throw new BadRequestException(`请购单 ${line.pr_no} 的该行已关闭剩余量，不能选用`);
        }
        prLines.set(item.sourcePrItemId, line);
      }
      if (submitted) {
        // Aggregate per requisition line first: the same line may appear
        // on several PO lines, and the total must fit the remaining qty.
        const wanted = new Map<string, string>();
        for (const item of items) {
          if (!item.sourcePrItemId) continue;
          const prev = wanted.get(item.sourcePrItemId) ?? '0.0000';
          wanted.set(item.sourcePrItemId, addQuantities(prev, item.quantity));
        }
        for (const [prItemId, quantity] of wanted) {
          const line = prLines.get(prItemId)!;
          const remaining = subtractQuantities(line.quantity_requested, line.quantity_ordered);
          if (compareQuantities(quantity, remaining) > 0) {
            throw new BadRequestException(
              `请购单 ${line.pr_no} 该行剩余可订量为 ${remaining}，本次下单 ${quantity} 超量，已拦截`,
            );
          }
        }
      }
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
           remarks_custom, quality_docs_required, source_type, no_pr_reason,
           idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
                 $22,$23,$24,$25,$26,$27,$28,$29::jsonb,$30,$31,$32,$33)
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
          parsed.buyerCompanyName ?? buyerFallback.companyName,
          parsed.buyerAddress ?? buyerFallback.address,
          parsed.buyerContactName ?? buyerFallback.contactName,
          parsed.buyerContactPhone ?? buyerFallback.contactPhone,
          parsed.buyerContactEmail ?? buyerFallback.contactEmail,
          parsed.deliveryWarehouseId ?? null,
          warehouse?.name ?? null,
          deliveryAddress,
          parsed.deliveryConsigneeCompany ?? warehouse?.consignee_company ?? null,
          parsed.deliveryConsigneeName ?? warehouse?.consignee_name ?? null,
          parsed.deliveryConsigneePhone ?? warehouse?.consignee_phone ?? null,
          parsed.remarksCustom ?? null,
          JSON.stringify(parsed.qualityDocsRequired),
          sourceType,
          hasPrSource ? null : (parsed.noPrReason ?? null),
          idempotencyKey ?? null,
          actorId,
        ],
      );
      const headerRow = header.rows[0];
      if (!headerRow) throw new BadRequestException('purchase order creation failed');
      const itemRows: PurchaseOrderItemRow[] = [];
      for (const [index, item] of items.entries()) {
        const prLine = item.sourcePrItemId ? prLines.get(item.sourcePrItemId) : undefined;
        let manufacturerName: string | null = item.manufacturerName ?? null;
        if (item.manufacturerId) {
          const mfr = await client.query<{ name: string }>(
            `SELECT name FROM manufacturers WHERE id = $1 AND deleted_at IS NULL`,
            [item.manufacturerId],
          );
          manufacturerName = mfr.rows[0]?.name ?? manufacturerName;
        }
        const inserted = await client.query<PurchaseOrderItemRow>(
          `INSERT INTO purchase_order_items (
             purchase_order_id, line_no, product_id, product_name, spec_grade, cas_no,
             packaging, quantity, unit, unit_price_tax_included, amount_tax_included,
             line_delivery_date, source_pr_id, source_pr_item_id, source_pr_no,
             material_id, material_code, manufacturer_id, manufacturer_name, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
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
            prLine?.pr_id ?? null,
            item.sourcePrItemId ?? null,
            prLine?.pr_no ?? null,
            item.materialId ?? null,
            materialCodes[index] ?? null,
            item.manufacturerId ?? null,
            manufacturerName,
            actorId,
          ],
        );
        const insertedRow = inserted.rows[0];
        if (insertedRow) itemRows.push(insertedRow);
      }
      if (submitted) {
        // Occupy the requisition quantities now — and only now.
        const wanted = new Map<string, string>();
        for (const item of items) {
          if (!item.sourcePrItemId) continue;
          const prev = wanted.get(item.sourcePrItemId) ?? '0.0000';
          wanted.set(item.sourcePrItemId, addQuantities(prev, item.quantity));
        }
        for (const [prItemId, quantity] of wanted) {
          await client.query(
            `UPDATE purchase_requisition_items
             SET quantity_ordered = quantity_ordered + $2::numeric, updated_at = now()
             WHERE id = $1`,
            [prItemId, quantity],
          );
          const line = prLines.get(prItemId)!;
          occupations.push({ prItemId, prId: line.pr_id, prNo: line.pr_no, quantity });
        }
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
    for (const occupation of occupations) {
      await this.audit.record({
        actorId,
        actorType: 'user',
        action: 'purchase_requisition:occupy',
        entity: 'purchase_requisition_item',
        entityId: occupation.prItemId,
        before: null,
        after: { poNo: order.poNo, prNo: occupation.prNo, quantity: occupation.quantity },
      });
    }
    return order;
  }

  /**
   * Submit an existing draft PO. This is the moment requisition quantities
   * are occupied: the same remaining-quantity hard block as create-with-
   * submit applies, with the requisition lines locked in the transaction.
   */
  async submitDraft(id: string, actorId: string): Promise<PurchaseOrder> {
    const current = await this.getById(id);
    if (current.status !== 'draft') {
      throw new BadRequestException(
        `only a draft purchase order can be submitted (current: ${current.status})`,
      );
    }
    const problems: string[] = [];
    if (!current.supplierId && !current.sellerCompanyName) problems.push('supplier is required');
    if (!current.deliveryWarehouseId && !current.deliveryWarehouseAddress) {
      problems.push('delivery warehouse is required');
    }
    if (current.items.length === 0) problems.push('at least one order line is required');
    const hasPrSource = current.items.some((item) => item.sourcePrItemId);
    if (!hasPrSource && !current.noPrReason?.trim()) {
      problems.push('无请购单来源的采购订单，提交时必须填写直接采购原因');
    }
    if (problems.length > 0) throw new BadRequestException(problems.join('; '));

    const occupations: PrOccupation[] = [];
    await this.db.transaction(async (client) => {
      const wanted = new Map<string, { quantity: string; prId: string; prNo: string }>();
      for (const item of current.items) {
        if (!item.sourcePrItemId) continue;
        const locked = await client.query<PrLineLockRow>(
          `SELECT i.id, i.purchase_requisition_id AS pr_id, pr.pr_no,
             pr.status AS pr_status,
             i.quantity_requested::text AS quantity_requested,
             i.quantity_ordered::text AS quantity_ordered, i.line_closed
           FROM purchase_requisition_items i
           JOIN purchase_requisitions pr ON pr.id = i.purchase_requisition_id
           WHERE i.id = $1 AND i.deleted_at IS NULL AND pr.deleted_at IS NULL
           FOR UPDATE OF i`,
          [item.sourcePrItemId],
        );
        const line = locked.rows[0];
        if (!line) throw new BadRequestException(`requisition line not found: ${item.sourcePrItemId}`);
        if (line.pr_status !== 'approved') {
          throw new BadRequestException(`请购单 ${line.pr_no} 未审核通过，不能提交占用`);
        }
        if (line.line_closed) {
          throw new BadRequestException(`请购单 ${line.pr_no} 的该行已关闭剩余量，不能提交占用`);
        }
        const prev = wanted.get(item.sourcePrItemId);
        const quantity = prev
          ? addQuantities(prev.quantity, item.quantity)
          : item.quantity;
        const remaining = subtractQuantities(line.quantity_requested, line.quantity_ordered);
        if (compareQuantities(quantity, remaining) > 0) {
          throw new BadRequestException(
            `请购单 ${line.pr_no} 该行剩余可订量为 ${remaining}，本次下单 ${quantity} 超量，已拦截`,
          );
        }
        wanted.set(item.sourcePrItemId, { quantity, prId: line.pr_id, prNo: line.pr_no });
      }
      for (const [prItemId, entry] of wanted) {
        await client.query(
          `UPDATE purchase_requisition_items
           SET quantity_ordered = quantity_ordered + $2::numeric, updated_at = now()
           WHERE id = $1`,
          [prItemId, entry.quantity],
        );
        occupations.push({
          prItemId,
          prId: entry.prId,
          prNo: entry.prNo,
          quantity: entry.quantity,
        });
      }
      await client.query(
        `UPDATE purchase_orders SET status = 'submitted', updated_at = now()
         WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
    });

    const updated = await this.getById(id);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: PERMISSIONS.PURCHASE_CREATE,
      entity: 'purchase_order',
      entityId: id,
      before: { status: 'draft' },
      after: { status: 'submitted', poNo: updated.poNo },
    });
    for (const occupation of occupations) {
      await this.audit.record({
        actorId,
        actorType: 'user',
        action: 'purchase_requisition:occupy',
        entity: 'purchase_requisition_item',
        entityId: occupation.prItemId,
        before: null,
        after: { poNo: updated.poNo, prNo: occupation.prNo, quantity: occupation.quantity },
      });
    }
    return updated;
  }

  /**
   * Cancel a PO. If it had been submitted (i.e. it occupies requisition
   * quantities), the occupation is released in the same transaction.
   * Drafts never occupied anything, so cancelling one touches no PR line.
   */
  async cancel(id: string, actorId: string): Promise<PurchaseOrder> {
    const current = await this.getById(id);
    if (current.status === 'cancelled') {
      throw new BadRequestException('purchase order is already cancelled');
    }
    if (current.status === 'completed') {
      throw new BadRequestException('a completed purchase order cannot be cancelled');
    }
    const releases: PrOccupation[] = [];
    await this.db.transaction(async (client) => {
      if (current.status !== 'draft') {
        const wanted = new Map<string, { quantity: string; prId: string; prNo: string }>();
        for (const item of current.items) {
          if (!item.sourcePrItemId) continue;
          const prev = wanted.get(item.sourcePrItemId);
          wanted.set(item.sourcePrItemId, {
            quantity: prev ? addQuantities(prev.quantity, item.quantity) : item.quantity,
            prId: item.sourcePrId ?? '',
            prNo: item.sourcePrNo ?? '',
          });
        }
        for (const [prItemId, entry] of wanted) {
          await client.query(
            `UPDATE purchase_requisition_items
             SET quantity_ordered = GREATEST(quantity_ordered - $2::numeric, 0), updated_at = now()
             WHERE id = $1`,
            [prItemId, entry.quantity],
          );
          releases.push({
            prItemId,
            prId: entry.prId,
            prNo: entry.prNo,
            quantity: entry.quantity,
          });
        }
      }
      await client.query(
        `UPDATE purchase_orders SET status = 'cancelled', updated_at = now()
         WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
    });

    const updated = await this.getById(id);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: PERMISSIONS.PURCHASE_CANCEL,
      entity: 'purchase_order',
      entityId: id,
      before: { status: current.status },
      after: { status: 'cancelled', poNo: updated.poNo },
    });
    for (const release of releases) {
      await this.audit.record({
        actorId,
        actorType: 'user',
        action: 'purchase_requisition:release',
        entity: 'purchase_requisition_item',
        entityId: release.prItemId,
        before: null,
        after: { poNo: updated.poNo, prNo: release.prNo, quantity: release.quantity },
      });
    }
    return updated;
  }
}
