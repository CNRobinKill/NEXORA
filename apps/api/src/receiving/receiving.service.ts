import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  acceptGoodsReceiptRequestSchema,
  createGoodsReceiptRequestSchema,
  createPurchaseReturnRequestSchema,
  createSupplierCertificateRequestSchema,
  createSupplierContactRequestSchema,
  createSupplierMaterialRequestSchema,
  paginated,
  paginationQuerySchema,
  type AcceptGoodsReceiptRequest,
  type CreateGoodsReceiptRequest,
  type CreatePurchaseReturnRequest,
  type CreateSupplierCertificateRequest,
  type CreateSupplierContactRequest,
  type CreateSupplierMaterialRequest,
  type GoodsReceipt,
  type Paginated,
  type PaginationQuery,
  type PurchaseReturn,
  type SupplierCertificate,
  type SupplierContact,
  type SupplierMaterial,
} from '@nexora/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';
import { NumberingService } from '../foundation/numbering.service';
import { InventoryService } from '../inventory/inventory.service';

@Injectable()
export class ReceivingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingService,
    private readonly inventory: InventoryService,
  ) {}

  // ------------------------------------------------------------- receipts

  async createReceipt(
    body: CreateGoodsReceiptRequest,
    actorId: string,
    idem?: string,
  ): Promise<GoodsReceipt> {
    const input = createGoodsReceiptRequestSchema.parse(body);
    const po = await this.db.queryOne<{ id: string; status: string; supplier_id: string | null }>(
      'SELECT id, status, supplier_id FROM purchase_orders WHERE id = $1 AND deleted_at IS NULL',
      [input.poId],
    );
    if (!po) throw new NotFoundException('采购订单不存在');
    if (!['submitted', 'confirmed', 'partially_received'].includes(po.status)) {
      throw new BadRequestException(`采购订单状态 ${po.status} 不可收货`);
    }
    const id = await this.db.transaction(async (client) => {
      const grNo = await this.numbering.next('goods_receipt', { client });
      const head = await client.query(
        `INSERT INTO goods_receipts (gr_no, po_id, supplier_id, delivery_note_no, warehouse_id, remarks, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [grNo, input.poId, po.supplier_id, input.deliveryNoteNo ?? null, input.warehouseId, input.remarks ?? null, idem ?? null, actorId],
      );
      const receiptId = head.rows[0].id as string;
      for (const item of input.items) {
        const poItem = await client.query(
          `SELECT * FROM purchase_order_items WHERE id = $1 AND purchase_order_id = $2 FOR UPDATE`,
          [item.poItemId, input.poId],
        );
        if (poItem.rows.length === 0) throw new BadRequestException('采购订单行不存在');
        const line = poItem.rows[0];
        const already = Number(line.received_qty ?? 0);
        const ordered = Number(line.quantity);
        if (already + Number(item.qtyReceived) > ordered + 0.0001) {
          throw new BadRequestException(
            `行 ${line.product_name} 累计收货量超过订购量（已收 ${already}，本次 ${item.qtyReceived}，订购 ${ordered}）`,
          );
        }
        // Convert purchase-unit quantity to base-unit stock quantity when the
        // line carries a linked material with a conversion factor.
        let baseQty = Number(item.qtyReceived);
        let materialId: string | null = line.material_id ?? null;
        if (materialId) {
          const mat = await client.query(
            'SELECT procurement_conversion_factor FROM materials WHERE id = $1',
            [materialId],
          );
          const factor = Number(mat.rows[0]?.procurement_conversion_factor ?? 0);
          if (factor > 0 && line.unit) {
            const m2 = await client.query('SELECT procurement_unit, base_unit FROM materials WHERE id = $1', [materialId]);
            if (m2.rows[0]?.procurement_unit === line.unit && m2.rows[0]?.base_unit !== line.unit) {
              baseQty = Number(item.qtyReceived) * factor;
            }
          }
        }
        let lotId: string | null = null;
        if (materialId) {
          const lot = await this.inventory.createLotInTxn(client, {
            materialId,
            sourceType: 'purchase_receipt',
            sourceDocNo: grNo,
            supplierId: po.supplier_id,
            supplierBatchNo: item.supplierBatchNo ?? null,
            manufacturerId: line.manufacturer_id ?? null,
            productionDate: item.productionDate ?? null,
            expiryDate: item.expiryDate ?? null,
            qcStatus: 'pending',
            actorId,
          });
          lotId = lot.id;
        }
        await client.query(
          `INSERT INTO goods_receipt_items
             (receipt_id, po_item_id, material_id, material_code, product_name, qty_received,
              supplier_batch_no, production_date, expiry_date, lot_id, uom)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            receiptId, item.poItemId, materialId, line.material_code ?? null, line.product_name,
            String(baseQty), item.supplierBatchNo ?? null, item.productionDate ?? null,
            item.expiryDate ?? null, lotId, line.unit,
          ],
        );
        await client.query(
          `UPDATE purchase_order_items SET received_qty = received_qty + $2, updated_at = now() WHERE id = $1`,
          [item.poItemId, item.qtyReceived],
        );
      }
      await client.query(
        `UPDATE purchase_orders SET status = 'partially_received', updated_at = now() WHERE id = $1`,
        [input.poId],
      );
      return receiptId;
    });
    await this.audit.record({
      actorId, actorType: 'user', action: 'goods_receipt.create', entity: 'goods_receipt',
      entityId: id, before: null, after: input,
    });
    return this.getReceipt(id);
  }

  /**
   * Trial version (Robin 2026-12-15): receiving registers and stocks in
   * directly — no inspection gate. Implemented as a full-acceptance pass
   * through the exact same posting path as acceptReceipt (lot flips to
   * passed, purchase_in transaction, PO received/accepted/stocked
   * write-back, price history), so balances and ledgers stay identical in
   * shape to the standard flow. The inspection path remains available for
   * the standard flow; trial receipts simply never walk it.
   */
  async directStockIn(id: string, actorId: string): Promise<GoodsReceipt> {
    const receipt = await this.getReceipt(id);
    if (receipt.status === 'stocked') {
      throw new BadRequestException('收货单已入库');
    }
    const result = await this.acceptReceipt(
      id,
      {
        items: receipt.items.map((i) => ({
          itemId: i.id,
          acceptedQty: i.qtyReceived,
          rejectedQty: '0',
          rejectReason: null,
        })),
      } as AcceptGoodsReceiptRequest,
      actorId,
    );
    await this.audit.record({
      actorId, actorType: 'user', action: 'goods_receipt.direct_stock_in',
      entity: 'goods_receipt', entityId: id, before: { status: receipt.status },
      after: { status: result.status, mode: 'trial_direct' },
    });
    return result;
  }

  async getReceipt(id: string): Promise<GoodsReceipt> {
    const head = await this.db.queryOne<Record<string, unknown>>(
      `SELECT r.*, po.po_no FROM goods_receipts r JOIN purchase_orders po ON po.id = r.po_id
       WHERE r.id = $1 AND r.deleted_at IS NULL`,
      [id],
    );
    if (!head) throw new NotFoundException('收货单不存在');
    const items = await this.db.query<Record<string, unknown>>(
      `SELECT i.*, l.lot_no FROM goods_receipt_items i LEFT JOIN lots l ON l.id = i.lot_id
       WHERE i.receipt_id = $1 ORDER BY i.created_at`,
      [id],
    );
    return {
      id: String(head.id),
      grNo: String(head.gr_no),
      poId: String(head.po_id),
      poNo: (head.po_no as string) ?? null,
      supplierId: (head.supplier_id as string) ?? null,
      receiptDate: String(head.receipt_date).slice(0, 10),
      deliveryNoteNo: (head.delivery_note_no as string) ?? null,
      warehouseId: String(head.warehouse_id),
      status: String(head.status),
      remarks: (head.remarks as string) ?? null,
      items: items.map((i) => ({
        id: String(i.id),
        poItemId: (i.po_item_id as string) ?? null,
        materialId: (i.material_id as string) ?? null,
        materialCode: (i.material_code as string) ?? null,
        productName: String(i.product_name),
        qtyReceived: String(i.qty_received),
        supplierBatchNo: (i.supplier_batch_no as string) ?? null,
        productionDate: i.production_date ? String(i.production_date).slice(0, 10) : null,
        expiryDate: i.expiry_date ? String(i.expiry_date).slice(0, 10) : null,
        lotId: (i.lot_id as string) ?? null,
        lotNo: (i.lot_no as string) ?? null,
        qcStatus: String(i.qc_status),
        acceptedQty: String(i.accepted_qty),
        rejectedQty: String(i.rejected_qty),
        rejectReason: (i.reject_reason as string) ?? null,
        uom: String(i.uom),
      })),
    };
  }

  async listReceipts(query: PaginationQuery): Promise<Paginated<GoodsReceipt>> {
    const parsed = paginationQuerySchema.parse(query);
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM goods_receipts WHERE deleted_at IS NULL ORDER BY created_at DESC
       LIMIT $1 OFFSET $2`,
      [parsed.pageSize, (parsed.page - 1) * parsed.pageSize],
    );
    const total = await this.db.queryOne<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM goods_receipts WHERE deleted_at IS NULL',
    );
    const list = await Promise.all(rows.map((r) => this.getReceipt(r.id)));
    return paginated(list, Number(total?.count ?? 0), parsed.page, parsed.pageSize);
  }

  /**
   * Acceptance: accepted quantities post purchase_in transactions (the lot
   * flips to passed first so stock lands in the available bucket), rejected
   * quantities flip the lot to rejected with no stock. PO line
   * accepted/stocked quantities are written back here.
   */
  async acceptReceipt(
    id: string,
    body: AcceptGoodsReceiptRequest,
    actorId: string,
  ): Promise<GoodsReceipt> {
    const input = acceptGoodsReceiptRequestSchema.parse(body);
    const receipt = await this.getReceipt(id);
    if (receipt.status === 'stocked' || receipt.status === 'rejected') {
      throw new BadRequestException('收货单已验收完毕');
    }
    await this.db.transaction(async (client) => {
      for (const entry of input.items) {
        const item = receipt.items.find((i) => i.id === entry.itemId);
        if (!item) throw new BadRequestException('收货行不存在');
        const accepted = Number(entry.acceptedQty);
        const rejected = Number(entry.rejectedQty);
        if (Math.abs(accepted + rejected - Number(item.qtyReceived)) > 0.0001) {
          throw new BadRequestException(
            `行 ${item.productName} 验收合格量+拒收量必须等于收货量 ${item.qtyReceived}`,
          );
        }
        if (item.lotId && accepted > 0) {
          await client.query(`UPDATE lots SET qc_status = 'passed', updated_at = now() WHERE id = $1`, [item.lotId]);
        }
        if (item.lotId && rejected > 0 && accepted === 0) {
          await client.query(`UPDATE lots SET qc_status = 'rejected', updated_at = now() WHERE id = $1`, [item.lotId]);
        }
        await client.query(
          `UPDATE goods_receipt_items SET accepted_qty = $2, rejected_qty = $3,
             reject_reason = $4, qc_status = $5 WHERE id = $1`,
          [entry.itemId, entry.acceptedQty, entry.rejectedQty, entry.rejectReason ?? null,
           rejected > 0 && accepted === 0 ? 'rejected' : 'passed'],
        );
        if (item.materialId && accepted > 0) {
          const mat = await client.query('SELECT base_unit FROM materials WHERE id = $1', [item.materialId]);
          await this.inventory.applyTxn(client, {
            txnType: 'purchase_in',
            materialId: item.materialId,
            lotId: item.lotId,
            warehouseId: receipt.warehouseId,
            qty: entry.acceptedQty,
            uom: (mat.rows[0]?.base_unit as string) ?? item.uom,
            sourceDocType: 'goods_receipt',
            sourceDocNo: receipt.grNo,
            sourceLineId: item.id,
            actorId,
          });
        }
        if (item.poItemId) {
          await client.query(
            `UPDATE purchase_order_items SET accepted_qty = accepted_qty + $2,
               stocked_qty = stocked_qty + $2, updated_at = now() WHERE id = $1`,
            [item.poItemId, entry.acceptedQty],
          );
          // Batch 6: settle the PO transaction price into price history at
          // acceptance time (per procurement unit, as ordered).
          if (item.materialId && accepted > 0) {
            await client.query(
              `INSERT INTO material_price_history (material_id, supplier_id,
                 purchase_order_id, goods_receipt_id, unit_price, currency, uom)
               SELECT $1, po.supplier_id, po.id, $3, poi.unit_price_tax_included,
                 po.currency, poi.unit
               FROM purchase_order_items poi
               JOIN purchase_orders po ON po.id = poi.purchase_order_id
               WHERE poi.id = $2`,
              [item.materialId, item.poItemId, id],
            );
          }
        }
      }
      // Receipt + PO status roll-up.
      const remaining = await client.query(
        `SELECT COUNT(*)::int AS c FROM goods_receipt_items
         WHERE receipt_id = $1 AND accepted_qty = 0 AND rejected_qty = 0`,
        [id],
      );
      const anyAccepted = await client.query(
        `SELECT COALESCE(SUM(accepted_qty),0)::text AS s FROM goods_receipt_items WHERE receipt_id = $1`,
        [id],
      );
      const status =
        remaining.rows[0].c > 0
          ? 'partially_accepted'
          : Number(anyAccepted.rows[0].s) > 0
            ? 'stocked'
            : 'rejected';
      await client.query(
        `UPDATE goods_receipts SET status = $2, updated_at = now() WHERE id = $1`,
        [id, status],
      );
      const poOpen = await client.query(
        `SELECT COUNT(*)::int AS c FROM purchase_order_items
         WHERE purchase_order_id = $1 AND stocked_qty < quantity`,
        [receipt.poId],
      );
      await client.query(
        `UPDATE purchase_orders SET status = $2, updated_at = now() WHERE id = $1`,
        [receipt.poId, poOpen.rows[0].c === 0 ? 'completed' : 'partially_received'],
      );
    });
    await this.audit.record({
      actorId, actorType: 'user', action: 'goods_receipt.accept', entity: 'goods_receipt',
      entityId: id, before: { status: receipt.status }, after: input,
    });
    return this.getReceipt(id);
  }

  // ------------------------------------------------------------- purchase returns

  async createReturn(
    body: CreatePurchaseReturnRequest,
    actorId: string,
    idem?: string,
  ): Promise<PurchaseReturn> {
    const input = createPurchaseReturnRequestSchema.parse(body);
    const id = await this.db.transaction(async (client) => {
      const no = await this.numbering.next('purchase_return', { client });
      const head = await client.query(
        `INSERT INTO purchase_returns (return_no, supplier_id, receipt_id, reason, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [no, input.supplierId, input.receiptId ?? null, input.reason ?? null, idem ?? null, actorId],
      );
      const hid = head.rows[0].id as string;
      for (const item of input.items) {
        const mat = await client.query('SELECT material_code FROM materials WHERE id = $1', [item.materialId]);
        const amount = (Number(item.qty) * Number(item.unitPrice)).toFixed(2);
        await client.query(
          `INSERT INTO purchase_return_items (return_id, material_id, material_code, lot_id, qty, unit_price, amount, uom)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [hid, item.materialId, mat.rows[0]?.material_code ?? null, item.lotId ?? null, item.qty, item.unitPrice, amount, item.uom],
        );
      }
      return hid;
    });
    await this.audit.record({
      actorId, actorType: 'user', action: 'purchase_return.create', entity: 'purchase_return',
      entityId: id, before: null, after: input,
    });
    return this.getReturn(id);
  }

  async getReturn(id: string): Promise<PurchaseReturn> {
    const head = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM purchase_returns WHERE id = $1 AND deleted_at IS NULL',
      [id],
    );
    if (!head) throw new NotFoundException('采购退货单不存在');
    const items = await this.db.query<Record<string, unknown>>(
      `SELECT i.*, l.lot_no FROM purchase_return_items i LEFT JOIN lots l ON l.id = i.lot_id
       WHERE i.return_id = $1`,
      [id],
    );
    return {
      id: String(head.id),
      returnNo: String(head.return_no),
      supplierId: String(head.supplier_id),
      receiptId: (head.receipt_id as string) ?? null,
      returnDate: String(head.return_date).slice(0, 10),
      reason: (head.reason as string) ?? null,
      status: String(head.status),
      items: items.map((i) => ({
        id: String(i.id),
        materialId: String(i.material_id),
        materialCode: (i.material_code as string) ?? null,
        lotId: (i.lot_id as string) ?? null,
        lotNo: (i.lot_no as string) ?? null,
        qty: String(i.qty),
        unitPrice: String(i.unit_price),
        amount: String(i.amount),
        uom: String(i.uom),
      })),
    };
  }

  async listReturns(query: PaginationQuery): Promise<Paginated<PurchaseReturn>> {
    const parsed = paginationQuerySchema.parse(query);
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM purchase_returns WHERE deleted_at IS NULL ORDER BY created_at DESC
       LIMIT $1 OFFSET $2`,
      [parsed.pageSize, (parsed.page - 1) * parsed.pageSize],
    );
    const total = await this.db.queryOne<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM purchase_returns WHERE deleted_at IS NULL',
    );
    const list = await Promise.all(rows.map((r) => this.getReturn(r.id)));
    return paginated(list, Number(total?.count ?? 0), parsed.page, parsed.pageSize);
  }

  async confirmReturn(id: string, actorId: string): Promise<PurchaseReturn> {
    const ret = await this.getReturn(id);
    if (ret.status !== 'draft') throw new BadRequestException('只有草稿退货单可确认');
    // Warehouse for the outbound move: the receipt's warehouse when linked,
    // else any warehouse holding the lot.
    await this.db.transaction(async (client) => {
      for (const item of ret.items) {
        let warehouseId: string | null = null;
        if (ret.receiptId) {
          const r = await client.query('SELECT warehouse_id FROM goods_receipts WHERE id = $1', [ret.receiptId]);
          warehouseId = (r.rows[0]?.warehouse_id as string) ?? null;
        }
        if (!warehouseId && item.lotId) {
          const b = await client.query(
            `SELECT warehouse_id FROM inventory_balances WHERE lot_id = $1 AND qty_on_hand > 0 ORDER BY qty_on_hand DESC LIMIT 1`,
            [item.lotId],
          );
          warehouseId = (b.rows[0]?.warehouse_id as string) ?? null;
        }
        if (!warehouseId) throw new BadRequestException(`行 ${item.materialCode ?? ''} 找不到出库仓库`);
        await this.inventory.applyTxn(client, {
          txnType: 'purchase_return_out',
          materialId: item.materialId,
          lotId: item.lotId,
          warehouseId,
          qty: `-${item.qty}`,
          uom: item.uom,
          sourceDocType: 'purchase_return',
          sourceDocNo: ret.returnNo,
          sourceLineId: item.id,
          actorId,
        });
      }
      await client.query(
        `UPDATE purchase_returns SET status = 'completed', updated_at = now() WHERE id = $1`,
        [id],
      );
    });
    await this.audit.record({
      actorId, actorType: 'user', action: 'purchase_return.confirm', entity: 'purchase_return',
      entityId: id, before: { status: 'draft' }, after: { status: 'completed' },
    });
    return this.getReturn(id);
  }

  // ------------------------------------------------------------- supplier extras

  async listContacts(supplierId: string): Promise<SupplierContact[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM supplier_contacts WHERE supplier_id = $1 AND deleted_at IS NULL
       ORDER BY is_primary DESC, created_at`,
      [supplierId],
    );
    return rows.map((r) => ({
      id: String(r.id),
      supplierId: String(r.supplier_id),
      name: String(r.name),
      role: (r.role as string) ?? null,
      phone: (r.phone as string) ?? null,
      email: (r.email as string) ?? null,
      isPrimary: Boolean(r.is_primary),
    }));
  }

  async createContact(
    supplierId: string,
    body: CreateSupplierContactRequest,
    actorId: string,
  ): Promise<SupplierContact> {
    const input = createSupplierContactRequestSchema.parse(body);
    const row = await this.db.queryOne<Record<string, unknown>>(
      `INSERT INTO supplier_contacts (supplier_id, name, role, phone, email, is_primary, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [supplierId, input.name, input.role ?? null, input.phone ?? null, input.email ?? null, input.isPrimary, actorId],
    );
    await this.audit.record({
      actorId, actorType: 'user', action: 'supplier_contact.create', entity: 'supplier_contact',
      entityId: String(row!.id), before: null, after: input,
    });
    return {
      id: String(row!.id),
      supplierId,
      name: input.name,
      role: input.role ?? null,
      phone: input.phone ?? null,
      email: input.email ?? null,
      isPrimary: input.isPrimary,
    };
  }

  async listCertificates(supplierId: string): Promise<SupplierCertificate[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT *, CASE WHEN expiry_date IS NULL THEN NULL
         ELSE (expiry_date - CURRENT_DATE) END AS days_left
       FROM supplier_certificates WHERE supplier_id = $1 AND deleted_at IS NULL
       ORDER BY expiry_date ASC NULLS LAST`,
      [supplierId],
    );
    return rows.map((r) => {
      const days = r.days_left == null ? null : Number(r.days_left);
      return {
        id: String(r.id),
        supplierId: String(r.supplier_id),
        certType: String(r.cert_type),
        certNo: (r.cert_no as string) ?? null,
        issueDate: r.issue_date ? String(r.issue_date).slice(0, 10) : null,
        expiryDate: r.expiry_date ? String(r.expiry_date).slice(0, 10) : null,
        attachmentId: (r.attachment_id as string) ?? null,
        daysUntilExpiry: days,
        expiringSoon: days != null && days <= 30,
      };
    });
  }

  async createCertificate(
    supplierId: string,
    body: CreateSupplierCertificateRequest,
    actorId: string,
  ): Promise<SupplierCertificate> {
    const input = createSupplierCertificateRequestSchema.parse(body);
    const row = await this.db.queryOne<Record<string, unknown>>(
      `INSERT INTO supplier_certificates (supplier_id, cert_type, cert_no, issue_date, expiry_date, attachment_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [supplierId, input.certType, input.certNo ?? null, input.issueDate ?? null, input.expiryDate ?? null, input.attachmentId ?? null, actorId],
    );
    await this.audit.record({
      actorId, actorType: 'user', action: 'supplier_certificate.create', entity: 'supplier_certificate',
      entityId: String(row!.id), before: null, after: input,
    });
    const list = await this.listCertificates(supplierId);
    return list.find((c) => c.id === String(row!.id))!;
  }

  async listSupplierMaterials(query: PaginationQuery & { supplierId?: string }): Promise<Paginated<SupplierMaterial>> {
    const parsed = paginationQuerySchema.parse(query);
    const rows = query.supplierId
      ? await this.db.query<Record<string, unknown>>(
          `SELECT sm.*, m.material_code FROM supplier_materials sm JOIN materials m ON m.id = sm.material_id
           WHERE sm.supplier_id = $1 AND sm.deleted_at IS NULL ORDER BY sm.created_at DESC LIMIT $2 OFFSET $3`,
          [query.supplierId, parsed.pageSize, (parsed.page - 1) * parsed.pageSize],
        )
      : await this.db.query<Record<string, unknown>>(
          `SELECT sm.*, m.material_code FROM supplier_materials sm JOIN materials m ON m.id = sm.material_id
           WHERE sm.deleted_at IS NULL ORDER BY sm.created_at DESC LIMIT $1 OFFSET $2`,
          [parsed.pageSize, (parsed.page - 1) * parsed.pageSize],
        );
    const total = await this.db.queryOne<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM supplier_materials WHERE deleted_at IS NULL',
    );
    return paginated(
      rows.map((r) => ({
        id: String(r.id),
        supplierId: String(r.supplier_id),
        materialId: String(r.material_id),
        materialCode: (r.material_code as string) ?? null,
        manufacturerId: (r.manufacturer_id as string) ?? null,
        brand: (r.brand as string) ?? null,
        supplierMaterialCode: (r.supplier_material_code as string) ?? null,
        certStatus: String(r.cert_status),
        leadTimeDays: r.lead_time_days == null ? null : Number(r.lead_time_days),
        minOrderQty: r.min_order_qty == null ? null : String(r.min_order_qty),
        validFrom: r.valid_from ? String(r.valid_from).slice(0, 10) : null,
        validTo: r.valid_to ? String(r.valid_to).slice(0, 10) : null,
      })),
      Number(total?.count ?? 0),
      parsed.page,
      parsed.pageSize,
    );
  }

  async createSupplierMaterial(
    body: CreateSupplierMaterialRequest,
    actorId: string,
  ): Promise<SupplierMaterial> {
    const input = createSupplierMaterialRequestSchema.parse(body);
    const row = await this.db.queryOne<Record<string, unknown>>(
      `INSERT INTO supplier_materials (supplier_id, material_id, manufacturer_id, brand,
         supplier_material_code, cert_status, lead_time_days, min_order_qty, valid_from, valid_to, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING *, (SELECT material_code FROM materials WHERE id = supplier_materials.material_id) AS material_code`,
      [
        input.supplierId, input.materialId, input.manufacturerId ?? null, input.brand ?? null,
        input.supplierMaterialCode ?? null, input.certStatus, input.leadTimeDays ?? null,
        input.minOrderQty ?? null, input.validFrom ?? null, input.validTo ?? null, actorId,
      ],
    );
    if (!row) throw new BadRequestException('AVL 创建失败（组合可能已存在）');
    await this.audit.record({
      actorId, actorType: 'user', action: 'supplier_material.create', entity: 'supplier_material',
      entityId: String(row.id), before: null, after: input,
    });
    return {
      id: String(row.id),
      supplierId: input.supplierId,
      materialId: input.materialId,
      materialCode: (row.material_code as string) ?? null,
      manufacturerId: input.manufacturerId ?? null,
      brand: input.brand ?? null,
      supplierMaterialCode: input.supplierMaterialCode ?? null,
      certStatus: input.certStatus,
      leadTimeDays: input.leadTimeDays ?? null,
      minOrderQty: input.minOrderQty ?? null,
      validFrom: input.validFrom ?? null,
      validTo: input.validTo ?? null,
    };
  }
}
