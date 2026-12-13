import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  CreateCustomerMaterialRequest,
  CreateCustomerRequest,
  CreateDeliveryNoteRequest,
  CreatePriceListRequest,
  CreateSalesOrderRequest,
  CreateSalesReturnRequest,
  Customer,
  DeliveryNote,
  PriceList,
  SalesOrder,
  SalesReturn,
  WorkOrderCost,
} from '@nexora/shared';
import { DatabaseService } from '../db/database.service';
import { InventoryService } from '../inventory/inventory.service';
import { NumberingService } from '../foundation/numbering.service';

const num = (v: string | number | null | undefined): number =>
  v === null || v === undefined ? 0 : Number(v);
const money = (n: number): string => n.toFixed(2);

/**
 * Batch 6: customers, price lists, sales orders, delivery notes (lot
 * selection mandatory, COA linkable, sales_out transactions), sales
 * returns, material price history reads, and work-order material cost
 * calculation (labor / overhead are placeholders — no finance module).
 */
@Injectable()
export class SalesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly numbering: NumberingService,
    private readonly inventory: InventoryService,
  ) {}

  // ---------- customers ----------

  async createCustomer(
    input: CreateCustomerRequest,
    userId: string | null,
    idempotencyKey?: string,
  ): Promise<Customer> {
    const customerNo = await this.numbering.next('customer');
    const id = randomUUID();
    await this.db.transaction(async (client) => {
      await client.query(
        `INSERT INTO customers (id, customer_no, name, short_name,
           unified_credit_code, region, industry, level, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          id,
          customerNo,
          input.name,
          input.shortName ?? null,
          input.unifiedCreditCode ?? null,
          input.region ?? null,
          input.industry ?? null,
          input.level ?? null,
          idempotencyKey ?? null,
          userId,
        ],
      );
      for (const c of input.contacts) {
        await client.query(
          `INSERT INTO customer_contacts (customer_id, name, title, phone, email, is_primary)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [id, c.name, c.title ?? null, c.phone ?? null, c.email ?? null, c.isPrimary],
        );
      }
      for (const a of input.addresses) {
        await client.query(
          `INSERT INTO customer_addresses (customer_id, address_type, address, contact_name, contact_phone)
           VALUES ($1,$2,$3,$4,$5)`,
          [id, a.addressType, a.address, a.contactName ?? null, a.contactPhone ?? null],
        );
      }
    });
    return this.getCustomer(id);
  }

  async listCustomers(): Promise<Customer[]> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM customers WHERE deleted_at IS NULL ORDER BY created_at DESC`,
    );
    return Promise.all(rows.map((r) => this.getCustomer(r.id)));
  }

  async getCustomer(id: string): Promise<Customer> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM customers WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('customer not found');
    const c = rows[0];
    const contacts = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM customer_contacts WHERE customer_id = $1 ORDER BY is_primary DESC`,
      [id],
    );
    const addresses = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM customer_addresses WHERE customer_id = $1`,
      [id],
    );
    return {
      id: c.id as string,
      customerNo: c.customer_no as string,
      name: c.name as string,
      shortName: (c.short_name as string) ?? null,
      unifiedCreditCode: (c.unified_credit_code as string) ?? null,
      region: (c.region as string) ?? null,
      industry: (c.industry as string) ?? null,
      level: (c.level as string) ?? null,
      status: c.status as string,
      contacts: contacts.map((x) => ({
        id: x.id as string,
        name: x.name as string,
        title: (x.title as string) ?? null,
        phone: (x.phone as string) ?? null,
        email: (x.email as string) ?? null,
        isPrimary: x.is_primary as boolean,
      })),
      addresses: addresses.map((x) => ({
        id: x.id as string,
        addressType: x.address_type as string,
        address: x.address as string,
        contactName: (x.contact_name as string) ?? null,
        contactPhone: (x.contact_phone as string) ?? null,
      })),
    };
  }

  async createCustomerMaterial(
    input: CreateCustomerMaterialRequest,
    userId: string | null,
  ): Promise<{ id: string }> {
    const id = randomUUID();
    await this.db.query(
      `INSERT INTO customer_materials (id, customer_id, material_id,
         customer_material_code, customer_material_name, created_by)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        id,
        input.customerId,
        input.materialId,
        input.customerMaterialCode ?? null,
        input.customerMaterialName ?? null,
        userId,
      ],
    );
    return { id };
  }

  async listCustomerMaterials(customerId: string) {
    return this.db.query(
      `SELECT cm.*, m.material_code, m.material_name
       FROM customer_materials cm JOIN materials m ON m.id = cm.material_id
       WHERE cm.customer_id = $1 ORDER BY cm.created_at`,
      [customerId],
    );
  }

  // ---------- price lists ----------

  async createPriceList(
    input: CreatePriceListRequest,
    userId: string | null,
    idempotencyKey?: string,
  ): Promise<PriceList> {
    const priceNo = await this.numbering.next('price_list');
    const id = randomUUID();
    await this.db.transaction(async (client) => {
      await client.query(
        `INSERT INTO price_lists (id, price_no, customer_id, valid_from, valid_to,
           idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          id,
          priceNo,
          input.customerId ?? null,
          input.validFrom ?? null,
          input.validTo ?? null,
          idempotencyKey ?? null,
          userId,
        ],
      );
      for (const item of input.items) {
        const mat = await client.query(
          `SELECT material_code FROM materials WHERE id = $1`,
          [item.materialId],
        );
        await client.query(
          `INSERT INTO price_list_items (price_list_id, material_id, material_code,
             unit_price, currency, tax_rate)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            id,
            item.materialId,
            (mat.rows[0]?.material_code as string) ?? null,
            item.unitPrice,
            item.currency,
            item.taxRate,
          ],
        );
      }
    });
    return this.getPriceList(id);
  }

  async listPriceLists(): Promise<PriceList[]> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM price_lists ORDER BY created_at DESC`,
    );
    return Promise.all(rows.map((r) => this.getPriceList(r.id)));
  }

  async getPriceList(id: string): Promise<PriceList> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT p.*, c.name AS customer_name FROM price_lists p
       LEFT JOIN customers c ON c.id = p.customer_id WHERE p.id = $1`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('price list not found');
    const p = rows[0];
    const items = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM price_list_items WHERE price_list_id = $1 ORDER BY created_at`,
      [id],
    );
    return {
      id: p.id as string,
      priceNo: p.price_no as string,
      customerId: (p.customer_id as string) ?? null,
      customerName: (p.customer_name as string) ?? null,
      validFrom: (p.valid_from as string) ?? null,
      validTo: (p.valid_to as string) ?? null,
      status: p.status as string,
      items: items.map((i) => ({
        id: i.id as string,
        materialId: i.material_id as string,
        materialCode: (i.material_code as string) ?? null,
        unitPrice: String(i.unit_price),
        currency: i.currency as string,
        taxRate: String(i.tax_rate),
      })),
    };
  }

  private async priceFor(
    customerId: string,
    materialId: string,
    priceListId?: string | null,
  ): Promise<string | null> {
    if (priceListId) {
      const rows = await this.db.query<{ unit_price: string }>(
        `SELECT unit_price::text AS unit_price FROM price_list_items
         WHERE price_list_id = $1 AND material_id = $2`,
        [priceListId, materialId],
      );
      if (rows[0]) return rows[0].unit_price;
    }
    const rows = await this.db.query<{ unit_price: string }>(
      `SELECT pli.unit_price::text AS unit_price
       FROM price_list_items pli JOIN price_lists pl ON pl.id = pli.price_list_id
       WHERE pli.material_id = $1 AND pl.status = 'active'
         AND (pl.customer_id = $2 OR pl.customer_id IS NULL)
         AND (pl.valid_from IS NULL OR pl.valid_from <= CURRENT_DATE)
         AND (pl.valid_to IS NULL OR pl.valid_to >= CURRENT_DATE)
       ORDER BY pl.customer_id NULLS LAST, pl.created_at DESC LIMIT 1`,
      [materialId, customerId],
    );
    return rows[0]?.unit_price ?? null;
  }

  // ---------- sales orders ----------

  async createSalesOrder(
    input: CreateSalesOrderRequest,
    userId: string | null,
    idempotencyKey?: string,
  ): Promise<SalesOrder> {
    await this.getCustomer(input.customerId);
    const soNo = await this.numbering.next('sales_order');
    const id = randomUUID();
    let total = 0;
    await this.db.transaction(async (client) => {
      await client.query(
        `INSERT INTO sales_orders (id, so_no, customer_id, order_date,
           delivery_date, currency, tax_rate, price_list_id, idempotency_key, created_by)
         VALUES ($1,$2,$3,COALESCE($4, CURRENT_DATE),$5,$6,$7,$8,$9,$10)`,
        [
          id,
          soNo,
          input.customerId,
          input.orderDate ?? null,
          input.deliveryDate ?? null,
          input.currency,
          input.taxRate,
          input.priceListId ?? null,
          idempotencyKey ?? null,
          userId,
        ],
      );
      let line = 0;
      for (const item of input.items) {
        line += 1;
        const price =
          item.unitPrice ??
          (await this.priceFor(input.customerId, item.materialId, input.priceListId));
        if (price === null || price === undefined) {
          throw new BadRequestException('销售行缺少单价且价格表中无此物料价格');
        }
        const amount = num(item.qty) * num(price);
        total += amount;
        const mat = await client.query(
          `SELECT material_code FROM materials WHERE id = $1`,
          [item.materialId],
        );
        await client.query(
          `INSERT INTO sales_order_items (sales_order_id, line_no, material_id,
             material_code, qty, uom, unit_price, amount)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            id,
            line,
            item.materialId,
            (mat.rows[0]?.material_code as string) ?? null,
            item.qty,
            item.uom,
            price,
            money(amount),
          ],
        );
      }
      await client.query(
        `UPDATE sales_orders SET total_amount = $2 WHERE id = $1`,
        [id, money(total)],
      );
    });
    return this.getSalesOrder(id);
  }

  async listSalesOrders(): Promise<SalesOrder[]> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM sales_orders WHERE deleted_at IS NULL ORDER BY created_at DESC`,
    );
    return Promise.all(rows.map((r) => this.getSalesOrder(r.id)));
  }

  async getSalesOrder(id: string): Promise<SalesOrder> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT o.*, c.name AS customer_name FROM sales_orders o
       JOIN customers c ON c.id = o.customer_id
       WHERE o.id = $1 AND o.deleted_at IS NULL`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('sales order not found');
    const o = rows[0];
    const items = await this.db.query<Record<string, unknown>>(
      `SELECT i.*, m.material_name FROM sales_order_items i
       JOIN materials m ON m.id = i.material_id
       WHERE i.sales_order_id = $1 ORDER BY i.line_no`,
      [id],
    );
    return {
      id: o.id as string,
      soNo: o.so_no as string,
      customerId: o.customer_id as string,
      customerName: (o.customer_name as string) ?? null,
      orderDate: String(o.order_date),
      deliveryDate: (o.delivery_date as string) ?? null,
      currency: o.currency as string,
      taxRate: String(o.tax_rate),
      totalAmount: String(o.total_amount),
      status: o.status as string,
      items: items.map((i) => ({
        id: i.id as string,
        materialId: i.material_id as string,
        materialCode: (i.material_code as string) ?? null,
        materialName: (i.material_name as string) ?? null,
        qty: String(i.qty),
        uom: i.uom as string,
        unitPrice: String(i.unit_price),
        amount: String(i.amount),
        deliveredQty: String(i.delivered_qty),
      })),
    };
  }

  async submitSalesOrder(id: string): Promise<SalesOrder> {
    const order = await this.getSalesOrder(id);
    if (order.status !== 'draft') throw new ConflictException('仅草稿可提交');
    await this.db.query(
      `UPDATE sales_orders SET status = 'submitted', updated_at = now() WHERE id = $1`,
      [id],
    );
    return this.getSalesOrder(id);
  }

  async confirmSalesOrder(id: string): Promise<SalesOrder> {
    const order = await this.getSalesOrder(id);
    if (order.status !== 'submitted') throw new ConflictException('仅已提交可确认');
    await this.db.query(
      `UPDATE sales_orders SET status = 'confirmed', updated_at = now() WHERE id = $1`,
      [id],
    );
    return this.getSalesOrder(id);
  }

  // ---------- delivery notes ----------

  async createDeliveryNote(
    input: CreateDeliveryNoteRequest,
    userId: string | null,
    idempotencyKey?: string,
  ): Promise<DeliveryNote> {
    const order = await this.getSalesOrder(input.salesOrderId);
    if (!['confirmed', 'partially_delivered'].includes(order.status)) {
      throw new ConflictException('销售订单未确认，不可发货');
    }
    for (const item of input.items) {
      const soItem = order.items.find((i) => i.id === item.salesOrderItemId);
      if (soItem && num(soItem.deliveredQty) + num(item.qty) > num(soItem.qty)) {
        throw new BadRequestException('发货量超过订单未发量');
      }
    }
    const dnNo = await this.numbering.next('delivery_note');
    const id = randomUUID();
    await this.db.transaction(async (client) => {
      await client.query(
        `INSERT INTO delivery_notes (id, dn_no, sales_order_id, customer_id,
           warehouse_id, delivery_date, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,COALESCE($6, CURRENT_DATE),$7,$8)`,
        [
          id,
          dnNo,
          input.salesOrderId,
          order.customerId,
          input.warehouseId,
          input.deliveryDate ?? null,
          idempotencyKey ?? null,
          userId,
        ],
      );
      for (const item of input.items) {
        await client.query(
          `INSERT INTO delivery_note_items (delivery_note_id, sales_order_item_id,
             material_id, lot_id, qty, coa_record_id)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            id,
            item.salesOrderItemId ?? null,
            item.materialId,
            item.lotId,
            item.qty,
            item.coaRecordId ?? null,
          ],
        );
      }
    });
    return this.getDeliveryNote(id);
  }

  async listDeliveryNotes(): Promise<DeliveryNote[]> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM delivery_notes ORDER BY created_at DESC`,
    );
    return Promise.all(rows.map((r) => this.getDeliveryNote(r.id)));
  }

  async getDeliveryNote(id: string): Promise<DeliveryNote> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT d.*, o.so_no FROM delivery_notes d
       JOIN sales_orders o ON o.id = d.sales_order_id WHERE d.id = $1`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('delivery note not found');
    const d = rows[0];
    const items = await this.db.query<Record<string, unknown>>(
      `SELECT i.*, m.material_code, l.lot_no FROM delivery_note_items i
       JOIN materials m ON m.id = i.material_id
       JOIN lots l ON l.id = i.lot_id
       WHERE i.delivery_note_id = $1 ORDER BY i.created_at`,
      [id],
    );
    return {
      id: d.id as string,
      dnNo: d.dn_no as string,
      salesOrderId: d.sales_order_id as string,
      soNo: (d.so_no as string) ?? null,
      customerId: d.customer_id as string,
      warehouseId: d.warehouse_id as string,
      deliveryDate: String(d.delivery_date),
      status: d.status as string,
      items: items.map((i) => ({
        id: i.id as string,
        salesOrderItemId: (i.sales_order_item_id as string) ?? null,
        materialId: i.material_id as string,
        materialCode: (i.material_code as string) ?? null,
        lotId: i.lot_id as string,
        lotNo: (i.lot_no as string) ?? null,
        qty: String(i.qty),
        coaRecordId: (i.coa_record_id as string) ?? null,
      })),
    };
  }

  async confirmDeliveryNote(
    id: string,
    userId: string | null,
  ): Promise<DeliveryNote> {
    const note = await this.getDeliveryNote(id);
    if (note.status !== 'draft') throw new ConflictException('发货单已确认');
    const order = await this.getSalesOrder(note.salesOrderId);
    await this.db.transaction(async (client) => {
      for (const item of note.items) {
        const lots = await client.query(`SELECT * FROM lots WHERE id = $1`, [
          item.lotId,
        ]);
        if (!lots.rows[0]) throw new NotFoundException('lot not found');
        if ((lots.rows[0].qc_status as string) === 'frozen' ||
            (lots.rows[0].qc_status as string) === 'rejected') {
          throw new BadRequestException(`批次 ${item.lotNo ?? ''} 已冻结/不合格，不可发货`);
        }
        await this.inventory.applyTxn(client, {
          txnType: 'sales_out',
          warehouseId: note.warehouseId,
          materialId: item.materialId,
          lotId: item.lotId,
          qty: String(-num(item.qty)),
          uom:
            order.items.find((i) => i.id === item.salesOrderItemId)?.uom ?? 'pcs',
          sourceDocType: 'delivery_note',
          sourceDocNo: note.dnNo,
          sourceLineId: item.id,
          actorId: userId ?? '',
        });
        if (item.salesOrderItemId) {
          await client.query(
            `UPDATE sales_order_items SET delivered_qty = delivered_qty + $2 WHERE id = $1`,
            [item.salesOrderItemId, item.qty],
          );
        }
      }
      await client.query(
        `UPDATE delivery_notes SET status = 'confirmed' WHERE id = $1`,
        [id],
      );
      const open = await client.query(
        `SELECT COUNT(*)::int AS c FROM sales_order_items
         WHERE sales_order_id = $1 AND delivered_qty < qty`,
        [note.salesOrderId],
      );
      await client.query(
        `UPDATE sales_orders SET status = $2, updated_at = now() WHERE id = $1`,
        [note.salesOrderId, open.rows[0].c > 0 ? 'partially_delivered' : 'completed'],
      );
    });
    return this.getDeliveryNote(id);
  }

  // ---------- sales returns ----------

  async createSalesReturn(
    input: CreateSalesReturnRequest,
    userId: string | null,
    idempotencyKey?: string,
  ): Promise<SalesReturn> {
    const srNo = await this.numbering.next('sales_return');
    const id = randomUUID();
    await this.db.transaction(async (client) => {
      await client.query(
        `INSERT INTO sales_returns (id, sr_no, delivery_note_id, customer_id,
           warehouse_id, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          id,
          srNo,
          input.deliveryNoteId ?? null,
          input.customerId,
          input.warehouseId,
          idempotencyKey ?? null,
          userId,
        ],
      );
      for (const item of input.items) {
        await client.query(
          `INSERT INTO sales_return_items (sales_return_id, material_id, lot_id, qty, reason)
           VALUES ($1,$2,$3,$4,$5)`,
          [id, item.materialId, item.lotId ?? null, item.qty, item.reason ?? null],
        );
      }
    });
    return this.getSalesReturn(id);
  }

  async getSalesReturn(id: string): Promise<SalesReturn> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM sales_returns WHERE id = $1`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('sales return not found');
    const r = rows[0];
    const items = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM sales_return_items WHERE sales_return_id = $1`,
      [id],
    );
    return {
      id: r.id as string,
      srNo: r.sr_no as string,
      deliveryNoteId: (r.delivery_note_id as string) ?? null,
      customerId: r.customer_id as string,
      warehouseId: r.warehouse_id as string,
      status: r.status as string,
      items: items.map((i) => ({
        id: i.id as string,
        materialId: i.material_id as string,
        lotId: (i.lot_id as string) ?? null,
        qty: String(i.qty),
        reason: (i.reason as string) ?? null,
      })),
    };
  }

  async listSalesReturns(): Promise<SalesReturn[]> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM sales_returns ORDER BY created_at DESC`,
    );
    return Promise.all(rows.map((r) => this.getSalesReturn(r.id)));
  }

  async confirmSalesReturn(
    id: string,
    userId: string | null,
  ): Promise<SalesReturn> {
    const ret = await this.getSalesReturn(id);
    if (ret.status !== 'draft') throw new ConflictException('退货单已确认');
    await this.db.transaction(async (client) => {
      for (const item of ret.items) {
        await this.inventory.applyTxn(client, {
          txnType: 'sales_return_in',
          warehouseId: ret.warehouseId,
          materialId: item.materialId,
          lotId: item.lotId,
          qty: item.qty,
          uom: 'pcs',
          sourceDocType: 'sales_return',
          sourceDocNo: ret.srNo,
          sourceLineId: item.id,
          actorId: userId ?? '',
        });
      }
      await client.query(`UPDATE sales_returns SET status = 'confirmed' WHERE id = $1`, [
        id,
      ]);
    });
    return this.getSalesReturn(id);
  }

  // ---------- price history + work order cost ----------

  async listPriceHistory(materialId?: string) {
    const rows = materialId
      ? await this.db.query(
          `SELECT * FROM material_price_history WHERE material_id = $1 ORDER BY effective_at DESC LIMIT 100`,
          [materialId],
        )
      : await this.db.query(
          `SELECT * FROM material_price_history ORDER BY effective_at DESC LIMIT 100`,
        );
    return rows.map((r) => ({
      id: r.id as string,
      materialId: r.material_id as string,
      supplierId: (r.supplier_id as string) ?? null,
      purchaseOrderId: (r.purchase_order_id as string) ?? null,
      goodsReceiptId: (r.goods_receipt_id as string) ?? null,
      unitPrice: String(r.unit_price),
      currency: r.currency as string,
      uom: (r.uom as string) ?? null,
      effectiveAt: String(r.effective_at),
    }));
  }

  private async latestPurchasePrice(
    materialId: string,
  ): Promise<{ price: string; source: string }> {
    const hist = await this.db.query<{ unit_price: string }>(
      `SELECT unit_price::text AS unit_price FROM material_price_history
       WHERE material_id = $1 ORDER BY effective_at DESC LIMIT 1`,
      [materialId],
    );
    if (hist[0]) return { price: hist[0].unit_price, source: 'price_history' };
    const po = await this.db.query<{ unit_price: string }>(
      `SELECT unit_price_tax_included::text AS unit_price
       FROM purchase_order_items WHERE material_id = $1
       ORDER BY created_at DESC LIMIT 1`,
      [materialId],
    );
    if (po[0]) return { price: po[0].unit_price, source: 'purchase_order' };
    return { price: '0', source: 'none' };
  }

  /**
   * Material cost of a work order = picked (issued - returned) quantities
   * valued at the latest settled purchase price. Labor and overhead stay
   * at placeholder 0 until a finance/costing phase defines them.
   */
  async calculateWorkOrderCost(workOrderId: string): Promise<WorkOrderCost> {
    const woRows = await this.db.query<Record<string, unknown>>(
      `SELECT w.*, m.material_code FROM work_orders w
       JOIN materials m ON m.id = w.material_id WHERE w.id = $1`,
      [workOrderId],
    );
    if (!woRows[0]) throw new NotFoundException('work order not found');
    const wo = woRows[0];
    const picking = await this.db.query<Record<string, unknown>>(
      `SELECT i.* FROM work_order_picking p
       JOIN work_order_picking_items i ON i.picking_id = p.id
       WHERE p.work_order_id = $1`,
      [workOrderId],
    );
    const lines: WorkOrderCost['lines'] = [];
    let materialCost = 0;
    await this.db.transaction(async (client) => {
      await client.query(
        `DELETE FROM work_order_material_costs WHERE work_order_id = $1`,
        [workOrderId],
      );
      for (const item of picking) {
        const consumed = num(item.qty_issued as string) - num(item.return_qty as string);
        if (consumed <= 0) continue;
        const { price, source } = await this.latestPurchasePrice(
          item.material_id as string,
        );
        const amount = consumed * num(price);
        materialCost += amount;
        const lotId =
          (item.lot_actual_id as string) ?? (item.lot_recommended_id as string) ?? null;
        await client.query(
          `INSERT INTO work_order_material_costs (work_order_id, material_id,
             lot_id, qty_consumed, unit_price, amount, price_source)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (work_order_id, material_id, lot_id) DO UPDATE SET
             qty_consumed = EXCLUDED.qty_consumed, unit_price = EXCLUDED.unit_price,
             amount = EXCLUDED.amount, price_source = EXCLUDED.price_source`,
          [workOrderId, item.material_id, lotId, String(consumed), price, money(amount), source],
        );
        lines.push({
          materialId: item.material_id as string,
          materialCode: (item.material_code as string) ?? null,
          lotId,
          qtyConsumed: String(consumed),
          unitPrice: price,
          amount: money(amount),
          priceSource: source,
        });
      }
      await client.query(
        `INSERT INTO work_order_cost_summary (work_order_id, material_cost,
           labor_cost, overhead_cost, total_cost, calculated_at)
         VALUES ($1,$2,0,0,$2,now())
         ON CONFLICT (work_order_id) DO UPDATE SET
           material_cost = EXCLUDED.material_cost,
           total_cost = EXCLUDED.total_cost, calculated_at = now()`,
        [workOrderId, money(materialCost)],
      );
    });
    const completed = num(wo.completed_qty as string);
    return {
      workOrderId,
      moNo: (wo.mo_no as string) ?? null,
      materialCost: money(materialCost),
      laborCost: '0.00',
      overheadCost: '0.00',
      totalCost: money(materialCost),
      unitCost: completed > 0 ? money(materialCost / completed) : null,
      lines,
    };
  }

  async getWorkOrderCost(workOrderId: string): Promise<WorkOrderCost> {
    const summary = await this.db.query<Record<string, unknown>>(
      `SELECT s.*, w.mo_no, w.completed_qty FROM work_order_cost_summary s
       JOIN work_orders w ON w.id = s.work_order_id WHERE s.work_order_id = $1`,
      [workOrderId],
    );
    if (!summary[0]) {
      return this.calculateWorkOrderCost(workOrderId);
    }
    const s = summary[0];
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT c.*, m.material_code FROM work_order_material_costs c
       JOIN materials m ON m.id = c.material_id WHERE c.work_order_id = $1`,
      [workOrderId],
    );
    const completed = num(s.completed_qty as string);
    const total = num(s.total_cost as string);
    return {
      workOrderId,
      moNo: (s.mo_no as string) ?? null,
      materialCost: String(s.material_cost),
      laborCost: String(s.labor_cost),
      overheadCost: String(s.overhead_cost),
      totalCost: String(s.total_cost),
      unitCost: completed > 0 ? money(total / completed) : null,
      lines: rows.map((r) => ({
        materialId: r.material_id as string,
        materialCode: (r.material_code as string) ?? null,
        lotId: (r.lot_id as string) ?? null,
        qtyConsumed: String(r.qty_consumed),
        unitPrice: String(r.unit_price),
        amount: String(r.amount),
        priceSource: r.price_source as string,
      })),
    };
  }
}
