import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  adjustStockRequestSchema,
  createLotRequestSchema,
  createStockCountRequestSchema,
  createTransferRequestSchema,
  paginated,
  paginationQuerySchema,
  submitStockCountRequestSchema,
  updateLotRequestSchema,
  type AdjustStockRequest,
  type CreateLotRequest,
  type CreateStockCountRequest,
  type CreateTransferRequest,
  type InventoryBalance,
  type InventoryTransaction,
  type Lot,
  type Paginated,
  type PaginationQuery,
  type StockCount,
  type SubmitStockCountRequest,
  type TransferOrder,
  type UpdateLotRequest,
} from '@nexora/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';
import { NumberingService } from '../foundation/numbering.service';

export interface ApplyTxnInput {
  txnType: string;
  materialId: string;
  lotId?: string | null;
  plantId?: string | null;
  warehouseId: string;
  locationId?: string | null;
  qty: string; // signed, base uom
  uom: string;
  sourceDocType?: string | null;
  sourceDocNo?: string | null;
  sourceLineId?: string | null;
  reversalOfId?: string | null;
  remarks?: string | null;
  actorId: string;
  stockStatusOverride?: string;
}

interface LotRow {
  id: string;
  lot_no: string;
  material_id: string;
  material_code: string | null;
  material_name: string | null;
  source_type: string;
  source_doc_no: string | null;
  supplier_id: string | null;
  supplier_batch_no: string | null;
  manufacturer_id: string | null;
  production_date: string | null;
  expiry_date: string | null;
  retest_date: string | null;
  opened_at: Date | string | null;
  opened_expiry: Date | string | null;
  storage_condition: string | null;
  qc_status: Lot['qcStatus'];
  lot_status: Lot['lotStatus'];
  qty_on_hand: string | null;
  created_at: Date | string;
  [key: string]: unknown;
}

const toLot = (r: LotRow): Lot => ({
  id: r.id,
  lotNo: r.lot_no,
  materialId: r.material_id,
  materialCode: r.material_code,
  materialName: r.material_name,
  sourceType: r.source_type,
  sourceDocNo: r.source_doc_no,
  supplierId: r.supplier_id,
  supplierBatchNo: r.supplier_batch_no,
  manufacturerId: r.manufacturer_id,
  productionDate: r.production_date,
  expiryDate: r.expiry_date,
  retestDate: r.retest_date,
  openedAt: r.opened_at ? new Date(r.opened_at).toISOString() : null,
  openedExpiry: r.opened_expiry ? new Date(r.opened_expiry).toISOString() : null,
  storageCondition: r.storage_condition,
  qcStatus: r.qc_status,
  lotStatus: r.lot_status,
  qtyOnHand: r.qty_on_hand ?? '0',
  createdAt: new Date(r.created_at).toISOString(),
});

const LOT_SELECT = `l.*, m.material_code, m.material_name,
  COALESCE((SELECT SUM(b.qty_on_hand) FROM inventory_balances b WHERE b.lot_id = l.id), 0)::text AS qty_on_hand
  FROM lots l JOIN materials m ON m.id = l.material_id`;

export function stockStatusForQc(qc: string): string {
  if (qc === 'pending') return 'pending_inspection';
  if (qc === 'frozen' || qc === 'rejected') return 'frozen';
  return 'available';
}

function dimKey(i: {
  warehouseId: string;
  locationId?: string | null;
  materialId: string;
  lotId?: string | null;
  stockStatus: string;
  plantId?: string | null;
}): string {
  return [i.warehouseId, i.locationId ?? '-', i.materialId, i.lotId ?? '-', i.stockStatus, i.plantId ?? '-'].join('|');
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingService,
  ) {}

  // ------------------------------------------------------------- core ledger

  /** Append one transaction and move the balance in the same DB transaction. */
  async applyTxn(client: PoolClient, input: ApplyTxnInput): Promise<{ id: string; txnNo: string }> {
    let stockStatus = input.stockStatusOverride ?? 'available';
    if (input.lotId && !input.stockStatusOverride) {
      const lot = await client.query('SELECT qc_status FROM lots WHERE id = $1', [input.lotId]);
      if (lot.rows.length === 0) throw new BadRequestException('批次不存在');
      stockStatus = stockStatusForQc(lot.rows[0].qc_status as string);
    }
    const txnNo = await this.numbering.next('stock_txn', { client });
    const inserted = await client.query(
      `INSERT INTO inventory_transactions
         (txn_no, txn_type, material_id, lot_id, plant_id, warehouse_id, location_id,
          qty, uom, source_doc_type, source_doc_no, source_line_id, reversal_of_id, remarks, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [
        txnNo, input.txnType, input.materialId, input.lotId ?? null, input.plantId ?? null,
        input.warehouseId, input.locationId ?? null, input.qty, input.uom,
        input.sourceDocType ?? null, input.sourceDocNo ?? null, input.sourceLineId ?? null,
        input.reversalOfId ?? null, input.remarks ?? null, input.actorId,
      ],
    );
    const key = dimKey({
      warehouseId: input.warehouseId,
      locationId: input.locationId,
      materialId: input.materialId,
      lotId: input.lotId,
      stockStatus,
      plantId: input.plantId,
    });
    await client.query(
      `INSERT INTO inventory_balances
         (plant_id, warehouse_id, location_id, material_id, lot_id, stock_status, qty_on_hand, uom, dim_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (dim_key) DO UPDATE
         SET qty_on_hand = inventory_balances.qty_on_hand + EXCLUDED.qty_on_hand, updated_at = now()`,
      [
        input.plantId ?? null, input.warehouseId, input.locationId ?? null, input.materialId,
        input.lotId ?? null, stockStatus, input.qty, input.uom, key,
      ],
    );
    // Guard: never let an outbound move drive the bucket negative.
    const bal = await client.query(
      'SELECT qty_on_hand::text AS q FROM inventory_balances WHERE dim_key = $1',
      [key],
    );
    if (Number(bal.rows[0]?.q ?? 0) < -0.000001) {
      throw new BadRequestException('库存不足：该批次/库位可用余额为负');
    }
    return { id: inserted.rows[0].id as string, txnNo };
  }

  /** Create a lot inside a transaction; returns the lot row. */
  async createLotInTxn(
    client: PoolClient,
    input: {
      materialId: string;
      sourceType: string;
      sourceDocNo?: string | null;
      supplierId?: string | null;
      supplierBatchNo?: string | null;
      manufacturerId?: string | null;
      productionDate?: string | null;
      expiryDate?: string | null;
      storageCondition?: string | null;
      qcStatus?: string;
      actorId: string;
    },
  ): Promise<{ id: string; lotNo: string }> {
    const mat = await client.query(
      `SELECT mg.code AS group_code, mt.shelf_life_days FROM materials mt
       JOIN material_groups mg ON mg.id = mt.material_group_id WHERE mt.id = $1`,
      [input.materialId],
    );
    if (mat.rows.length === 0) throw new BadRequestException('物料不存在');
    const groupCode = (mat.rows[0].group_code as string) || 'MT';
    const lotNo = await this.numbering.nextLotNo(groupCode, client);
    let expiry = input.expiryDate ?? null;
    if (!expiry && input.productionDate && mat.rows[0].shelf_life_days) {
      const d = new Date(input.productionDate);
      d.setDate(d.getDate() + Number(mat.rows[0].shelf_life_days));
      expiry = d.toISOString().slice(0, 10);
    }
    const row = await client.query(
      `INSERT INTO lots (lot_no, material_id, source_type, source_doc_no, supplier_id,
         supplier_batch_no, manufacturer_id, production_date, expiry_date, storage_condition,
         qc_status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [
        lotNo, input.materialId, input.sourceType, input.sourceDocNo ?? null,
        input.supplierId ?? null, input.supplierBatchNo ?? null, input.manufacturerId ?? null,
        input.productionDate ?? null, expiry, input.storageCondition ?? null,
        input.qcStatus ?? 'passed', input.actorId,
      ],
    );
    return { id: row.rows[0].id as string, lotNo };
  }

  /** FEFO-ordered available buckets for a material (optionally one warehouse). */
  async fefoBuckets(materialId: string, warehouseId?: string): Promise<InventoryBalance[]> {
    const rows = warehouseId
      ? await this.db.query(
          `SELECT b.*, w.name AS warehouse_name, l.lot_no, l.expiry_date::text AS expiry_date,
             m.material_code, m.material_name
           FROM inventory_balances b
           JOIN delivery_warehouses w ON w.id = b.warehouse_id
           JOIN materials m ON m.id = b.material_id
           LEFT JOIN lots l ON l.id = b.lot_id
           WHERE b.material_id = $1 AND b.warehouse_id = $2 AND b.stock_status = 'available'
             AND b.qty_on_hand - b.qty_reserved > 0
           ORDER BY l.expiry_date ASC NULLS LAST, b.created_at`,
          [materialId, warehouseId],
        )
      : await this.db.query(
          `SELECT b.*, w.name AS warehouse_name, l.lot_no, l.expiry_date::text AS expiry_date,
             m.material_code, m.material_name
           FROM inventory_balances b
           JOIN delivery_warehouses w ON w.id = b.warehouse_id
           JOIN materials m ON m.id = b.material_id
           LEFT JOIN lots l ON l.id = b.lot_id
           WHERE b.material_id = $1 AND b.stock_status = 'available'
             AND b.qty_on_hand - b.qty_reserved > 0
           ORDER BY l.expiry_date ASC NULLS LAST, b.created_at`,
          [materialId],
        );
    return rows.map((r) => this.toBalance(r as Record<string, unknown>));
  }

  private toBalance(r: Record<string, unknown>): InventoryBalance {
    const onHand = String(r.qty_on_hand ?? '0');
    const reserved = String(r.qty_reserved ?? '0');
    return {
      id: String(r.id),
      plantId: (r.plant_id as string) ?? null,
      warehouseId: String(r.warehouse_id),
      warehouseName: (r.warehouse_name as string) ?? null,
      locationId: (r.location_id as string) ?? null,
      materialId: String(r.material_id),
      materialCode: (r.material_code as string) ?? null,
      materialName: (r.material_name as string) ?? null,
      lotId: (r.lot_id as string) ?? null,
      lotNo: (r.lot_no as string) ?? null,
      expiryDate: (r.expiry_date as string) ?? null,
      stockStatus: String(r.stock_status),
      qtyOnHand: onHand,
      qtyReserved: reserved,
      qtyAvailable: (Number(onHand) - Number(reserved)).toFixed(4),
      uom: String(r.uom),
    };
  }

  // ------------------------------------------------------------- lots

  async listLots(query: PaginationQuery & { materialId?: string; qcStatus?: string }): Promise<Paginated<Lot>> {
    const parsed = paginationQuerySchema.parse(query);
    const where: string[] = ['l.deleted_at IS NULL'];
    const params: unknown[] = [];
    if (query.materialId) {
      params.push(query.materialId);
      where.push(`l.material_id = $${params.length}`);
    }
    if (query.qcStatus) {
      params.push(query.qcStatus);
      where.push(`l.qc_status = $${params.length}`);
    }
    const rows = await this.db.query<LotRow>(
      `SELECT ${LOT_SELECT} WHERE ${where.join(' AND ')}
       ORDER BY l.expiry_date ASC NULLS LAST, l.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, (parsed.page - 1) * parsed.pageSize],
    );
    const total = await this.db.queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM lots l WHERE ${where.join(' AND ')}`,
      params,
    );
    return paginated(rows.map(toLot), Number(total?.count ?? 0), parsed.page, parsed.pageSize);
  }

  async getLot(id: string): Promise<Lot> {
    const row = await this.db.queryOne<LotRow>(
      `SELECT ${LOT_SELECT} WHERE l.id = $1 AND l.deleted_at IS NULL`,
      [id],
    );
    if (!row) throw new NotFoundException('批次不存在');
    return toLot(row);
  }

  /** Opening-stock lot creation: lot + opening transaction + balance. */
  async createLot(body: CreateLotRequest, actorId: string): Promise<Lot> {
    const input = createLotRequestSchema.parse(body);
    const lotId = await this.db.transaction(async (client) => {
      const lot = await this.createLotInTxn(client, { ...input, actorId });
      const mat = await client.query('SELECT base_unit FROM materials WHERE id = $1', [
        input.materialId,
      ]);
      await this.applyTxn(client, {
        txnType: 'opening',
        materialId: input.materialId,
        lotId: lot.id,
        warehouseId: input.warehouseId,
        locationId: input.locationId ?? null,
        plantId: input.plantId ?? null,
        qty: input.qty,
        uom: input.uom || (mat.rows[0]?.base_unit as string) || 'pcs',
        sourceDocType: 'lot_opening',
        sourceDocNo: lot.lotNo,
        actorId,
      });
      return lot.id;
    });
    await this.audit.record({
      actorId, actorType: 'user', action: 'lot.create', entity: 'lot', entityId: lotId,
      before: null, after: { materialId: input.materialId, qty: input.qty },
    });
    return this.getLot(lotId);
  }

  async updateLot(id: string, body: UpdateLotRequest, actorId: string): Promise<Lot> {
    const input = updateLotRequestSchema.parse(body);
    const before = await this.getLot(id);
    await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE lots SET qc_status = COALESCE($2, qc_status), lot_status = COALESCE($3, lot_status),
           retest_date = COALESCE($4, retest_date), expiry_date = COALESCE($5, expiry_date),
           opened_at = COALESCE($6, opened_at), opened_expiry = COALESCE($7, opened_expiry),
           updated_at = now() WHERE id = $1`,
        [
          id, input.qcStatus ?? null, input.lotStatus ?? null, input.retestDate ?? null,
          input.expiryDate ?? null, input.openedAt ?? null, input.openedExpiry ?? null,
        ],
      );
      // A qc_status change moves the stock bucket (available <-> frozen …).
      if (input.qcStatus && input.qcStatus !== before.qcStatus) {
        const fromStatus = stockStatusForQc(before.qcStatus);
        const toStatus = stockStatusForQc(input.qcStatus);
        if (fromStatus !== toStatus) {
          const buckets = await client.query(
            'SELECT * FROM inventory_balances WHERE lot_id = $1 AND stock_status = $2',
            [id, fromStatus],
          );
          for (const b of buckets.rows) {
            const key = dimKey({
              warehouseId: b.warehouse_id, locationId: b.location_id, materialId: b.material_id,
              lotId: id, stockStatus: toStatus, plantId: b.plant_id,
            });
            await client.query(
              `INSERT INTO inventory_balances (plant_id, warehouse_id, location_id, material_id,
                 lot_id, stock_status, qty_on_hand, qty_reserved, uom, dim_key)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
               ON CONFLICT (dim_key) DO UPDATE SET
                 qty_on_hand = inventory_balances.qty_on_hand + EXCLUDED.qty_on_hand,
                 qty_reserved = inventory_balances.qty_reserved + EXCLUDED.qty_reserved,
                 updated_at = now()`,
              [b.plant_id, b.warehouse_id, b.location_id, b.material_id, id, toStatus,
               b.qty_on_hand, b.qty_reserved, b.uom, key],
            );
            await client.query('DELETE FROM inventory_balances WHERE id = $1', [b.id]);
          }
        }
      }
    });
    const after = await this.getLot(id);
    await this.audit.record({
      actorId, actorType: 'user', action: 'lot.update', entity: 'lot', entityId: id,
      before, after,
    });
    return after;
  }

  // ------------------------------------------------------------- queries

  async listBalances(
    query: PaginationQuery & { materialId?: string; warehouseId?: string },
  ): Promise<Paginated<InventoryBalance>> {
    const parsed = paginationQuerySchema.parse(query);
    const where: string[] = ['1=1'];
    const params: unknown[] = [];
    if (query.materialId) {
      params.push(query.materialId);
      where.push(`b.material_id = $${params.length}`);
    }
    if (query.warehouseId) {
      params.push(query.warehouseId);
      where.push(`b.warehouse_id = $${params.length}`);
    }
    const rows = await this.db.query(
      `SELECT b.*, w.name AS warehouse_name, l.lot_no, l.expiry_date::text AS expiry_date,
         m.material_code, m.material_name
       FROM inventory_balances b
       JOIN delivery_warehouses w ON w.id = b.warehouse_id
       JOIN materials m ON m.id = b.material_id
       LEFT JOIN lots l ON l.id = b.lot_id
       WHERE ${where.join(' AND ')} ORDER BY m.material_code, l.expiry_date NULLS LAST
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, (parsed.page - 1) * parsed.pageSize],
    );
    const total = await this.db.queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM inventory_balances b WHERE ${where.join(' AND ')}`,
      params,
    );
    return paginated(
      rows.map((r) => this.toBalance(r as Record<string, unknown>)),
      Number(total?.count ?? 0),
      parsed.page,
      parsed.pageSize,
    );
  }

  async listTransactions(
    query: PaginationQuery & { materialId?: string; lotId?: string },
  ): Promise<Paginated<InventoryTransaction>> {
    const parsed = paginationQuerySchema.parse(query);
    const where: string[] = ['1=1'];
    const params: unknown[] = [];
    if (query.materialId) {
      params.push(query.materialId);
      where.push(`t.material_id = $${params.length}`);
    }
    if (query.lotId) {
      params.push(query.lotId);
      where.push(`t.lot_id = $${params.length}`);
    }
    const rows = await this.db.query(
      `SELECT t.*, m.material_code, l.lot_no FROM inventory_transactions t
       JOIN materials m ON m.id = t.material_id
       LEFT JOIN lots l ON l.id = t.lot_id
       WHERE ${where.join(' AND ')} ORDER BY t.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, (parsed.page - 1) * parsed.pageSize],
    );
    const total = await this.db.queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM inventory_transactions t WHERE ${where.join(' AND ')}`,
      params,
    );
    return paginated(
      rows.map((r) => {
        const x = r as Record<string, unknown>;
        return {
          id: String(x.id),
          txnNo: String(x.txn_no),
          txnType: String(x.txn_type),
          materialId: String(x.material_id),
          materialCode: (x.material_code as string) ?? null,
          lotId: (x.lot_id as string) ?? null,
          lotNo: (x.lot_no as string) ?? null,
          warehouseId: String(x.warehouse_id),
          locationId: (x.location_id as string) ?? null,
          qty: String(x.qty),
          uom: String(x.uom),
          sourceDocType: (x.source_doc_type as string) ?? null,
          sourceDocNo: (x.source_doc_no as string) ?? null,
          reversalOfId: (x.reversal_of_id as string) ?? null,
          createdAt: new Date(x.created_at as string).toISOString(),
        };
      }),
      Number(total?.count ?? 0),
      parsed.page,
      parsed.pageSize,
    );
  }

  // ------------------------------------------------------------- adjust / scrap

  async adjust(body: AdjustStockRequest & { txnType?: string }, actorId: string): Promise<{ txnNo: string }> {
    const input = adjustStockRequestSchema.parse(body);
    const txnType = body.txnType === 'scrap' ? 'scrap' : 'adjustment';
    const result = await this.db.transaction(async (client) => {
      const signed = txnType === 'scrap' && !input.qty.startsWith('-') ? `-${input.qty}` : input.qty;
      return this.applyTxn(client, {
        txnType,
        materialId: input.materialId,
        lotId: input.lotId ?? null,
        warehouseId: input.warehouseId,
        locationId: input.locationId ?? null,
        plantId: input.plantId ?? null,
        qty: signed,
        uom: input.uom,
        sourceDocType: txnType,
        remarks: input.reason,
        actorId,
      });
    });
    await this.audit.record({
      actorId, actorType: 'user', action: `stock.${txnType}`, entity: 'inventory_transaction',
      entityId: result.id, before: null, after: { ...input, txnNo: result.txnNo },
    });
    return result;
  }

  /** Reverse a transaction with a compensating entry (never edit history). */
  async reverseTxn(txnId: string, actorId: string): Promise<{ txnNo: string }> {
    const result = await this.db.transaction(async (client) => {
      const orig = await client.query('SELECT * FROM inventory_transactions WHERE id = $1', [txnId]);
      if (orig.rows.length === 0) throw new NotFoundException('流水不存在');
      const o = orig.rows[0];
      const already = await client.query(
        'SELECT id FROM inventory_transactions WHERE reversal_of_id = $1',
        [txnId],
      );
      if (already.rows.length > 0) throw new BadRequestException('该流水已被冲销');
      return this.applyTxn(client, {
        txnType: 'reversal',
        materialId: o.material_id, lotId: o.lot_id, plantId: o.plant_id,
        warehouseId: o.warehouse_id, locationId: o.location_id,
        qty: String(-Number(o.qty)), uom: o.uom,
        sourceDocType: 'reversal', sourceDocNo: o.txn_no, reversalOfId: txnId, actorId,
      });
    });
    await this.audit.record({
      actorId, actorType: 'user', action: 'stock.reversal', entity: 'inventory_transaction',
      entityId: result.id, before: null, after: { reversalOf: txnId, txnNo: result.txnNo },
    });
    return result;
  }

  // ------------------------------------------------------------- transfers

  async createTransfer(body: CreateTransferRequest, actorId: string, idem?: string): Promise<TransferOrder> {
    const input = createTransferRequestSchema.parse(body);
    if (input.fromWarehouseId === input.toWarehouseId) {
      throw new BadRequestException('调出仓与调入仓不能相同');
    }
    const id = await this.db.transaction(async (client) => {
      const no = await this.numbering.next('transfer', { client });
      const head = await client.query(
        `INSERT INTO transfer_orders (transfer_no, from_warehouse_id, to_warehouse_id, remarks, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [no, input.fromWarehouseId, input.toWarehouseId, input.remarks ?? null, idem ?? null, actorId],
      );
      const hid = head.rows[0].id as string;
      let line = 0;
      for (const item of input.items) {
        line += 1;
        const mat = await client.query('SELECT material_code FROM materials WHERE id = $1', [item.materialId]);
        await client.query(
          `INSERT INTO transfer_order_items (transfer_order_id, line_no, material_id, material_code, lot_id, qty, uom)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [hid, line, item.materialId, mat.rows[0]?.material_code ?? null, item.lotId ?? null, item.qty, item.uom],
        );
      }
      return hid;
    });
    await this.audit.record({
      actorId, actorType: 'user', action: 'transfer.create', entity: 'transfer_order',
      entityId: id, before: null, after: input,
    });
    return this.getTransfer(id);
  }

  async getTransfer(id: string): Promise<TransferOrder> {
    const head = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM transfer_orders WHERE id = $1 AND deleted_at IS NULL',
      [id],
    );
    if (!head) throw new NotFoundException('调拨单不存在');
    const items = await this.db.query<Record<string, unknown>>(
      `SELECT i.*, l.lot_no FROM transfer_order_items i LEFT JOIN lots l ON l.id = i.lot_id
       WHERE i.transfer_order_id = $1 ORDER BY i.line_no`,
      [id],
    );
    return {
      id: String(head.id),
      transferNo: String(head.transfer_no),
      fromWarehouseId: String(head.from_warehouse_id),
      toWarehouseId: String(head.to_warehouse_id),
      transferDate: String(head.transfer_date).slice(0, 10),
      status: String(head.status),
      remarks: (head.remarks as string) ?? null,
      items: items.map((i) => ({
        id: String(i.id),
        materialId: String(i.material_id),
        materialCode: (i.material_code as string) ?? null,
        lotId: (i.lot_id as string) ?? null,
        lotNo: (i.lot_no as string) ?? null,
        qty: String(i.qty),
        uom: String(i.uom),
      })),
    };
  }

  async listTransfers(query: PaginationQuery): Promise<Paginated<TransferOrder>> {
    const parsed = paginationQuerySchema.parse(query);
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM transfer_orders WHERE deleted_at IS NULL ORDER BY created_at DESC
       LIMIT $1 OFFSET $2`,
      [parsed.pageSize, (parsed.page - 1) * parsed.pageSize],
    );
    const total = await this.db.queryOne<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM transfer_orders WHERE deleted_at IS NULL',
    );
    const list = await Promise.all(rows.map((r) => this.getTransfer(r.id)));
    return paginated(list, Number(total?.count ?? 0), parsed.page, parsed.pageSize);
  }

  async confirmTransfer(id: string, actorId: string): Promise<TransferOrder> {
    const order = await this.getTransfer(id);
    if (order.status !== 'draft') throw new BadRequestException('只有草稿调拨单可确认');
    await this.db.transaction(async (client) => {
      for (const item of order.items) {
        await this.applyTxn(client, {
          txnType: 'transfer_out', materialId: item.materialId, lotId: item.lotId,
          warehouseId: order.fromWarehouseId, qty: `-${item.qty}`, uom: item.uom,
          sourceDocType: 'transfer', sourceDocNo: order.transferNo, sourceLineId: item.id, actorId,
        });
        await this.applyTxn(client, {
          txnType: 'transfer_in', materialId: item.materialId, lotId: item.lotId,
          warehouseId: order.toWarehouseId, qty: item.qty, uom: item.uom,
          sourceDocType: 'transfer', sourceDocNo: order.transferNo, sourceLineId: item.id, actorId,
        });
      }
      await client.query(
        `UPDATE transfer_orders SET status = 'completed', updated_at = now() WHERE id = $1`,
        [id],
      );
    });
    await this.audit.record({
      actorId, actorType: 'user', action: 'transfer.confirm', entity: 'transfer_order',
      entityId: id, before: { status: 'draft' }, after: { status: 'completed' },
    });
    return this.getTransfer(id);
  }

  // ------------------------------------------------------------- stock counts

  async createStockCount(body: CreateStockCountRequest, actorId: string, idem?: string): Promise<StockCount> {
    const input = createStockCountRequestSchema.parse(body);
    const id = await this.db.transaction(async (client) => {
      const no = await this.numbering.next('stock_count', { client });
      const head = await client.query(
        `INSERT INTO stock_counts (count_no, warehouse_id, remarks, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [no, input.warehouseId, input.remarks ?? null, idem ?? null, actorId],
      );
      const hid = head.rows[0].id as string;
      const balances = await client.query(
        `SELECT b.*, m.material_code FROM inventory_balances b
         JOIN materials m ON m.id = b.material_id
         WHERE b.warehouse_id = $1 AND b.qty_on_hand <> 0`,
        [input.warehouseId],
      );
      for (const b of balances.rows) {
        await client.query(
          `INSERT INTO stock_count_items (stock_count_id, material_id, material_code, lot_id, book_qty, uom)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [hid, b.material_id, b.material_code, b.lot_id, b.qty_on_hand, b.uom],
        );
      }
      return hid;
    });
    await this.audit.record({
      actorId, actorType: 'user', action: 'stock_count.create', entity: 'stock_count',
      entityId: id, before: null, after: input,
    });
    return this.getStockCount(id);
  }

  async getStockCount(id: string): Promise<StockCount> {
    const head = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM stock_counts WHERE id = $1 AND deleted_at IS NULL',
      [id],
    );
    if (!head) throw new NotFoundException('盘点单不存在');
    const items = await this.db.query<Record<string, unknown>>(
      `SELECT i.*, l.lot_no FROM stock_count_items i LEFT JOIN lots l ON l.id = i.lot_id
       WHERE i.stock_count_id = $1 ORDER BY i.material_code`,
      [id],
    );
    return {
      id: String(head.id),
      countNo: String(head.count_no),
      warehouseId: String(head.warehouse_id),
      countDate: String(head.count_date).slice(0, 10),
      status: String(head.status),
      remarks: (head.remarks as string) ?? null,
      items: items.map((i) => ({
        id: String(i.id),
        materialId: String(i.material_id),
        materialCode: (i.material_code as string) ?? null,
        lotId: (i.lot_id as string) ?? null,
        lotNo: (i.lot_no as string) ?? null,
        bookQty: String(i.book_qty),
        actualQty: i.actual_qty == null ? null : String(i.actual_qty),
        diffQty: i.diff_qty == null ? null : String(i.diff_qty),
        diffReason: (i.diff_reason as string) ?? null,
      })),
    };
  }

  async listStockCounts(query: PaginationQuery): Promise<Paginated<StockCount>> {
    const parsed = paginationQuerySchema.parse(query);
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM stock_counts WHERE deleted_at IS NULL ORDER BY created_at DESC
       LIMIT $1 OFFSET $2`,
      [parsed.pageSize, (parsed.page - 1) * parsed.pageSize],
    );
    const total = await this.db.queryOne<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM stock_counts WHERE deleted_at IS NULL',
    );
    const list = await Promise.all(rows.map((r) => this.getStockCount(r.id)));
    return paginated(list, Number(total?.count ?? 0), parsed.page, parsed.pageSize);
  }

  async submitStockCount(id: string, body: SubmitStockCountRequest, actorId: string): Promise<StockCount> {
    const input = submitStockCountRequestSchema.parse(body);
    const count = await this.getStockCount(id);
    if (count.status !== 'counting') throw new BadRequestException('盘点单已过账或已取消');
    await this.db.transaction(async (client) => {
      for (const entry of input.items) {
        const item = count.items.find((i) => i.id === entry.itemId);
        if (!item) throw new BadRequestException('盘点行不存在');
        const diff = Number(entry.actualQty) - Number(item.bookQty);
        await client.query(
          `UPDATE stock_count_items SET actual_qty = $2, diff_qty = $3, diff_reason = $4 WHERE id = $1`,
          [entry.itemId, entry.actualQty, diff.toFixed(4), entry.diffReason ?? null],
        );
        if (diff !== 0) {
          const bal = await client.query(
            `SELECT uom FROM inventory_balances WHERE warehouse_id = $1 AND material_id = $2 LIMIT 1`,
            [count.warehouseId, item.materialId],
          );
          await this.applyTxn(client, {
            txnType: diff > 0 ? 'count_gain' : 'count_loss',
            materialId: item.materialId, lotId: item.lotId, warehouseId: count.warehouseId,
            qty: diff.toFixed(4), uom: (bal.rows[0]?.uom as string) ?? 'pcs',
            sourceDocType: 'stock_count', sourceDocNo: count.countNo, sourceLineId: item.id,
            remarks: entry.diffReason ?? null, actorId,
          });
        }
      }
      await client.query(
        `UPDATE stock_counts SET status = 'posted', updated_at = now() WHERE id = $1`,
        [id],
      );
    });
    await this.audit.record({
      actorId, actorType: 'user', action: 'stock_count.post', entity: 'stock_count',
      entityId: id, before: { status: 'counting' }, after: { status: 'posted' },
    });
    return this.getStockCount(id);
  }

  // ------------------------------------------------------------- reservations

  async listReservations(query: PaginationQuery): Promise<Paginated<Record<string, unknown>>> {
    const parsed = paginationQuerySchema.parse(query);
    const rows = await this.db.query(
      `SELECT r.*, m.material_code, l.lot_no FROM inventory_reservations r
       JOIN materials m ON m.id = r.material_id LEFT JOIN lots l ON l.id = r.lot_id
       ORDER BY r.created_at DESC LIMIT $1 OFFSET $2`,
      [parsed.pageSize, (parsed.page - 1) * parsed.pageSize],
    );
    const total = await this.db.queryOne<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM inventory_reservations',
    );
    return paginated(
      rows as unknown as Record<string, unknown>[],
      Number(total?.count ?? 0),
      parsed.page,
      parsed.pageSize,
    );
  }

  async releaseReservation(id: string, actorId: string): Promise<void> {
    await this.db.transaction(async (client) => {
      const row = await client.query(
        'SELECT * FROM inventory_reservations WHERE id = $1 FOR UPDATE',
        [id],
      );
      if (row.rows.length === 0) throw new NotFoundException('预留不存在');
      const r = row.rows[0];
      if (r.status !== 'active') throw new BadRequestException('预留已结束');
      await client.query(
        `UPDATE inventory_balances SET qty_reserved = GREATEST(qty_reserved - $2, 0), updated_at = now()
         WHERE material_id = $1 AND warehouse_id = $3
           AND COALESCE(lot_id, '00000000-0000-0000-0000-000000000000'::uuid) = COALESCE($4, '00000000-0000-0000-0000-000000000000'::uuid)`,
        [r.material_id, r.qty, r.warehouse_id, r.lot_id],
      );
      await client.query(
        `UPDATE inventory_reservations SET status = 'released', updated_at = now() WHERE id = $1`,
        [id],
      );
    });
    await this.audit.record({
      actorId, actorType: 'user', action: 'reservation.release', entity: 'inventory_reservation',
      entityId: id, before: { status: 'active' }, after: { status: 'released' },
    });
  }
}
