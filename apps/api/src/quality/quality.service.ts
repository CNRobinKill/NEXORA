import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import type {
  CoaRecord,
  CreateCoaRequest,
  CreateInspectionOrderRequest,
  CreateInspectionStandardRequest,
  CreateNcrRequest,
  CreateRetestRequest,
  InspectionOrder,
  InspectionStandard,
  NcrRecord,
  RetestRequest,
  SubmitInspectionResultsRequest,
} from '@nexora/shared';
import { DatabaseService } from '../db/database.service';
import { InventoryService } from '../inventory/inventory.service';
import { NumberingService } from '../foundation/numbering.service';

const num = (v: string | number | null | undefined): number =>
  v === null || v === undefined ? 0 : Number(v);

/**
 * Batch 5 quality: inspection standards (seeded line items, Dk/Df dual
 * frequency), inspection orders whose approval writes the conclusion
 * back onto the lot (bucket migration rides on InventoryService.updateLot),
 * NCR, retest requests (approval restores the lot with a new expiry),
 * expired-lot freezing, and COA records assembled from approved results
 * with a downloadable PDF.
 */
@Injectable()
export class QualityService {
  constructor(
    private readonly db: DatabaseService,
    private readonly numbering: NumberingService,
    private readonly inventory: InventoryService,
  ) {}

  // ---------- standards ----------

  async createStandard(
    input: CreateInspectionStandardRequest,
    userId: string | null,
    idempotencyKey?: string,
  ): Promise<InspectionStandard> {
    const standardNo = await this.numbering.next('inspection_standard');
    const id = randomUUID();
    await this.db.transaction(async (client) => {
      await client.query(
        `INSERT INTO inspection_standards (id, standard_no, name, scope_type,
           material_id, category, inspection_type, method_default, version,
           idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          id,
          standardNo,
          input.name,
          input.scopeType,
          input.materialId ?? null,
          input.category ?? null,
          input.inspectionType,
          input.methodDefault,
          input.version,
          idempotencyKey ?? null,
          userId,
        ],
      );
      for (const item of input.items) {
        await client.query(
          `INSERT INTO inspection_standard_items (standard_id, item_code,
             item_name, unit, spec_min, spec_max, target_value, test_frequency,
             method, is_required)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            id,
            item.itemCode,
            item.itemName,
            item.unit ?? null,
            item.specMin ?? null,
            item.specMax ?? null,
            item.targetValue ?? null,
            item.testFrequency,
            item.method ?? input.methodDefault,
            item.isRequired,
          ],
        );
      }
    });
    return this.getStandard(id);
  }

  async listStandards(): Promise<InspectionStandard[]> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM inspection_standards WHERE deleted_at IS NULL ORDER BY created_at DESC`,
    );
    return Promise.all(rows.map((r) => this.getStandard(r.id)));
  }

  async getStandard(id: string): Promise<InspectionStandard> {
    const heads = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM inspection_standards WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    if (!heads[0]) throw new NotFoundException('inspection standard not found');
    const h = heads[0];
    const items = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM inspection_standard_items WHERE standard_id = $1 ORDER BY item_code`,
      [id],
    );
    return {
      id: h.id as string,
      standardNo: h.standard_no as string,
      name: h.name as string,
      scopeType: h.scope_type as string,
      materialId: (h.material_id as string) ?? null,
      category: (h.category as string) ?? null,
      inspectionType: h.inspection_type as string,
      methodDefault: h.method_default as string,
      version: h.version as string,
      status: h.status as string,
      items: items.map((i) => ({
        id: i.id as string,
        itemCode: i.item_code as string,
        itemName: i.item_name as string,
        unit: (i.unit as string) ?? null,
        specMin: i.spec_min === null ? null : String(i.spec_min),
        specMax: i.spec_max === null ? null : String(i.spec_max),
        targetValue: i.target_value === null ? null : String(i.target_value),
        testFrequency: i.test_frequency as string,
        method: (i.method as string) ?? null,
        isRequired: i.is_required as boolean,
      })),
    };
  }

  private async findStandard(
    inspectionType: string,
    materialId: string,
  ): Promise<InspectionStandard | null> {
    const byMaterial = await this.db.query<{ id: string }>(
      `SELECT id FROM inspection_standards
       WHERE inspection_type = $1 AND scope_type = 'material' AND material_id = $2
         AND status = 'active' AND deleted_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
      [inspectionType, materialId],
    );
    if (byMaterial[0]) return this.getStandard(byMaterial[0].id);
    const anyStd = await this.db.query<{ id: string }>(
      `SELECT id FROM inspection_standards
       WHERE inspection_type = $1 AND status = 'active' AND deleted_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
      [inspectionType],
    );
    return anyStd[0] ? this.getStandard(anyStd[0].id) : null;
  }

  // ---------- inspection orders ----------

  async createOrder(
    input: CreateInspectionOrderRequest,
    userId: string | null,
    idempotencyKey?: string,
  ): Promise<InspectionOrder> {
    const standard = input.standardId
      ? await this.getStandard(input.standardId)
      : await this.findStandard(input.inspectionType, input.materialId);
    const inspNo = await this.numbering.next('inspection');
    const id = randomUUID();
    await this.db.query(
      `INSERT INTO inspection_orders (id, insp_no, inspection_type, source_type,
         source_id, material_id, lot_id, standard_id, sample_qty, inspector_id,
         status, idempotency_key, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'in_progress',$11,$12)`,
      [
        id,
        inspNo,
        input.inspectionType,
        input.sourceType ?? null,
        input.sourceId ?? null,
        input.materialId,
        input.lotId ?? null,
        standard?.id ?? null,
        input.sampleQty ?? null,
        userId,
        idempotencyKey ?? null,
        userId,
      ],
    );
    return this.getOrder(id);
  }

  async listOrders(): Promise<InspectionOrder[]> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM inspection_orders ORDER BY created_at DESC LIMIT 200`,
    );
    const out: InspectionOrder[] = [];
    for (const r of rows) out.push(await this.getOrder(r.id));
    return out;
  }

  async getOrder(id: string): Promise<InspectionOrder> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT o.*, m.material_code, l.lot_no
       FROM inspection_orders o
       JOIN materials m ON m.id = o.material_id
       LEFT JOIN lots l ON l.id = o.lot_id
       WHERE o.id = $1`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('inspection order not found');
    const o = rows[0];
    const results = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM inspection_results WHERE order_id = $1 ORDER BY item_code`,
      [id],
    );
    return {
      id: o.id as string,
      inspNo: o.insp_no as string,
      inspectionType: o.inspection_type as string,
      sourceType: (o.source_type as string) ?? null,
      sourceId: (o.source_id as string) ?? null,
      materialId: o.material_id as string,
      materialCode: (o.material_code as string) ?? null,
      lotId: (o.lot_id as string) ?? null,
      lotNo: (o.lot_no as string) ?? null,
      standardId: (o.standard_id as string) ?? null,
      sampleQty: o.sample_qty === null ? null : String(o.sample_qty),
      status: o.status as string,
      conclusion: (o.conclusion as string) ?? null,
      inspectorId: (o.inspector_id as string) ?? null,
      results: results.map((r) => ({
        id: r.id as string,
        itemCode: r.item_code as string,
        itemName: r.item_name as string,
        measuredValue: r.measured_value === null ? null : String(r.measured_value),
        unit: (r.unit as string) ?? null,
        specMin: r.spec_min === null ? null : String(r.spec_min),
        specMax: r.spec_max === null ? null : String(r.spec_max),
        result: (r.result as string) ?? null,
        method: (r.method as string) ?? null,
      })),
      createdAt: String(o.created_at),
    };
  }

  async submitResults(
    id: string,
    input: SubmitInspectionResultsRequest,
    userId: string | null,
  ): Promise<InspectionOrder> {
    const order = await this.getOrder(id);
    if (['approved', 'closed'].includes(order.status)) {
      throw new ConflictException('检验单已审批，不可再提交结果');
    }
    const standard = order.standardId
      ? await this.getStandard(order.standardId)
      : null;
    const measured = new Map(
      input.results.map((r) => [r.itemCode, r.measuredValue ?? null]),
    );
    await this.db.transaction(async (client) => {
      await client.query(`DELETE FROM inspection_results WHERE order_id = $1`, [id]);
      const items = standard?.items ?? [];
      const codes = new Set<string>();
      for (const item of items) {
        codes.add(item.itemCode);
        const value = measured.get(item.itemCode) ?? null;
        let result: string | null = null;
        if (value !== null && value !== undefined) {
          const v = num(value);
          result =
            (item.specMin === null || v >= num(item.specMin)) &&
            (item.specMax === null || v <= num(item.specMax))
              ? 'pass'
              : 'fail';
        }
        await client.query(
          `INSERT INTO inspection_results (order_id, item_code, item_name,
             measured_value, unit, spec_min, spec_max, result, method)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [
            id,
            item.itemCode,
            item.itemName,
            value,
            item.unit,
            item.specMin,
            item.specMax,
            result,
            item.method ?? standard?.methodDefault ?? 'IPC-TM-650',
          ],
        );
      }
      for (const [code, value] of measured) {
        if (codes.has(code)) continue;
        await client.query(
          `INSERT INTO inspection_results (order_id, item_code, item_name, measured_value)
           VALUES ($1,$2,$3,$4)`,
          [id, code, code, value],
        );
      }
      await client.query(
        `UPDATE inspection_orders SET conclusion = $2, status = 'submitted',
           inspector_id = COALESCE($3, inspector_id), updated_at = now()
         WHERE id = $1`,
        [id, input.conclusion, userId],
      );
    });
    return this.getOrder(id);
  }

  /** Approval applies the conclusion to the lot (qc status + bucket). */
  async approveOrder(id: string, userId: string | null): Promise<InspectionOrder> {
    const order = await this.getOrder(id);
    if (order.status !== 'submitted') {
      throw new ConflictException('检验单未提交结果，不可审批');
    }
    await this.db.query(
      `UPDATE inspection_orders SET status = 'approved', updated_at = now() WHERE id = $1`,
      [id],
    );
    if (order.lotId && order.conclusion) {
      await this.inventory.updateLot(
        order.lotId,
        { qcStatus: order.conclusion as never },
        userId ?? '',
      );
    }
    return this.getOrder(id);
  }

  // ---------- NCR ----------

  async createNcr(
    input: CreateNcrRequest,
    userId: string | null,
  ): Promise<NcrRecord> {
    const ncrNo = await this.numbering.next('ncr');
    const id = randomUUID();
    await this.db.query(
      `INSERT INTO ncr_records (id, ncr_no, inspection_order_id, lot_id,
         material_id, defect_description, disposition, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        id,
        ncrNo,
        input.inspectionOrderId ?? null,
        input.lotId ?? null,
        input.materialId ?? null,
        input.defectDescription,
        input.disposition ?? null,
        userId,
      ],
    );
    return this.getNcr(id);
  }

  async getNcr(id: string): Promise<NcrRecord> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM ncr_records WHERE id = $1`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('ncr not found');
    const r = rows[0];
    return {
      id: r.id as string,
      ncrNo: r.ncr_no as string,
      inspectionOrderId: (r.inspection_order_id as string) ?? null,
      lotId: (r.lot_id as string) ?? null,
      materialId: (r.material_id as string) ?? null,
      defectDescription: r.defect_description as string,
      disposition: (r.disposition as string) ?? null,
      status: r.status as string,
      createdAt: String(r.created_at),
    };
  }

  async listNcrs(): Promise<NcrRecord[]> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM ncr_records ORDER BY created_at DESC`,
    );
    return Promise.all(rows.map((r) => this.getNcr(r.id)));
  }

  async closeNcr(id: string, disposition: string): Promise<NcrRecord> {
    await this.db.query(
      `UPDATE ncr_records SET disposition = $2, status = 'closed' WHERE id = $1`,
      [id, disposition],
    );
    return this.getNcr(id);
  }

  // ---------- Retest + expiry freeze ----------

  async createRetest(
    input: CreateRetestRequest,
    userId: string | null,
  ): Promise<RetestRequest> {
    const id = randomUUID();
    await this.db.query(
      `INSERT INTO retest_requests (id, lot_id, reason, created_by)
       VALUES ($1,$2,$3,$4)`,
      [id, input.lotId, input.reason ?? null, userId],
    );
    return this.getRetest(id);
  }

  async getRetest(id: string): Promise<RetestRequest> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT r.*, l.lot_no FROM retest_requests r JOIN lots l ON l.id = r.lot_id
       WHERE r.id = $1`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('retest request not found');
    const r = rows[0];
    return {
      id: r.id as string,
      lotId: r.lot_id as string,
      lotNo: (r.lot_no as string) ?? null,
      reason: (r.reason as string) ?? null,
      status: r.status as string,
      inspectionOrderId: (r.inspection_order_id as string) ?? null,
      newExpiryDate: (r.new_expiry_date as string) ?? null,
      createdAt: String(r.created_at),
    };
  }

  async listRetests(): Promise<RetestRequest[]> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM retest_requests ORDER BY created_at DESC`,
    );
    return Promise.all(rows.map((r) => this.getRetest(r.id)));
  }

  /** Approving a retest restores the lot to passed with the new expiry. */
  async approveRetest(
    id: string,
    newExpiryDate: string,
    userId: string | null,
  ): Promise<RetestRequest> {
    const retest = await this.getRetest(id);
    if (retest.status !== 'pending') {
      throw new ConflictException('复验申请已处理');
    }
    await this.inventory.updateLot(
      retest.lotId,
      { qcStatus: 'passed', expiryDate: newExpiryDate, retestDate: newExpiryDate },
      userId ?? '',
    );
    await this.db.query(
      `UPDATE retest_requests SET status = 'approved', new_expiry_date = $2,
         approved_by = $3 WHERE id = $1`,
      [id, newExpiryDate, userId],
    );
    return this.getRetest(id);
  }

  /** Freeze every lot whose expiry date has passed. Returns the count. */
  async freezeExpired(userId: string | null): Promise<{ frozen: number }> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM lots
       WHERE expiry_date IS NOT NULL AND expiry_date < CURRENT_DATE
         AND qc_status IN ('pending', 'passed', 'concession')
         AND lot_status <> 'depleted'`,
    );
    for (const row of rows) {
      await this.inventory.updateLot(row.id, { qcStatus: 'frozen' }, userId ?? '');
    }
    return { frozen: rows.length };
  }

  // ---------- COA ----------

  async createCoa(
    input: CreateCoaRequest,
    userId: string | null,
  ): Promise<CoaRecord> {
    const lot = await this.inventory.getLot(input.lotId);
    let orderId = input.inspectionOrderId ?? null;
    if (!orderId) {
      const rows = await this.db.query<{ id: string }>(
        `SELECT id FROM inspection_orders
         WHERE lot_id = $1 AND status = 'approved'
         ORDER BY created_at DESC LIMIT 1`,
        [input.lotId],
      );
      orderId = rows[0]?.id ?? null;
    }
    if (!orderId) {
      throw new BadRequestException('该批次没有已审批的检验单，无法生成 COA');
    }
    const coaNo = await this.numbering.next('coa');
    const id = randomUUID();
    await this.db.query(
      `INSERT INTO coa_records (id, coa_no, lot_id, material_id,
         inspection_order_id, delivery_note_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        id,
        coaNo,
        input.lotId,
        lot.materialId,
        orderId,
        input.deliveryNoteId ?? null,
        userId,
      ],
    );
    return this.getCoa(id);
  }

  async getCoa(id: string): Promise<CoaRecord> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT c.*, l.lot_no FROM coa_records c JOIN lots l ON l.id = c.lot_id
       WHERE c.id = $1`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('coa not found');
    const r = rows[0];
    return {
      id: r.id as string,
      coaNo: r.coa_no as string,
      lotId: r.lot_id as string,
      lotNo: (r.lot_no as string) ?? null,
      materialId: r.material_id as string,
      inspectionOrderId: (r.inspection_order_id as string) ?? null,
      deliveryNoteId: (r.delivery_note_id as string) ?? null,
      createdAt: String(r.created_at),
    };
  }

  async listCoas(): Promise<CoaRecord[]> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM coa_records ORDER BY created_at DESC`,
    );
    return Promise.all(rows.map((r) => this.getCoa(r.id)));
  }

  /** COA PDF assembled from the linked inspection order's results. */
  async coaPdf(id: string): Promise<Buffer> {
    const coa = await this.getCoa(id);
    const lot = await this.inventory.getLot(coa.lotId);
    const order = coa.inspectionOrderId
      ? await this.getOrder(coa.inspectionOrderId)
      : null;
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const fontDir = [
      process.env.NEXORA_FONT_DIR,
      join(__dirname, '../../assets/fonts'),
      join(process.cwd(), 'assets/fonts'),
      join(process.cwd(), 'apps/api/assets/fonts'),
    ].find(
      (dir) => dir && existsSync(join(dir, 'NotoSansSC-Regular.ttf')),
    );
    if (fontDir) {
      doc.registerFont('NS', join(fontDir, 'NotoSansSC-Regular.ttf'));
      doc.registerFont('NSB', join(fontDir, 'NotoSansSC-Bold.ttf'));
      doc.font('NS');
    }
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) =>
      doc.on('end', () => resolve(Buffer.concat(chunks))),
    );
    doc.fontSize(18).text('品质证明书 COA', { align: 'center' });
    doc.moveDown();
    doc.fontSize(11);
    doc.text(`COA 编号：${coa.coaNo}`);
    doc.text(`物料：${lot.materialCode ?? ''} ${lot.materialName ?? ''}`);
    doc.text(`批次：${lot.lotNo}`);
    doc.text(`生产日期：${lot.productionDate ?? ''}  到期日：${lot.expiryDate ?? ''}`);
    doc.text(`检验单：${order?.inspNo ?? ''}  结论：${order?.conclusion ?? ''}`);
    doc.moveDown();
    doc.text('检验项目 / 实测值 / 规格下限 / 规格上限 / 单位 / 结果');
    for (const r of order?.results ?? []) {
      doc.text(
        `${r.itemName} / ${r.measuredValue ?? ''} / ${r.specMin ?? ''} / ${r.specMax ?? ''} / ${r.unit ?? ''} / ${r.result ?? ''}`,
      );
    }
    doc.end();
    return done;
  }
}
