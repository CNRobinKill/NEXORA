import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  Bom,
  CreateBomRequest,
  CreateEquipmentRequest,
  CreateMixBatchRequest,
  CreateProcessRecordRequest,
  CreateRecipeRequest,
  CreateRoutingRequest,
  CreateShiftReportRequest,
  CreateWorkCenterRequest,
  CreateWorkOrderRequest,
  Equipment,
  GenealogyEntry,
  MixBatch,
  ModifyPickingRequest,
  PickingSheet,
  PlanSheet,
  ProcessRecord,
  Recipe,
  Routing,
  WorkCenter,
  WorkOrder,
} from '@nexora/shared';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../db/database.service';
import { InventoryService } from '../inventory/inventory.service';
import { NumberingService } from '../foundation/numbering.service';

/** Run a query on a transaction client and return plain rows. */
async function cq<T = Record<string, unknown>>(
  client: PoolClient,
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await client.query(text, params as never[]);
  return res.rows as T[];
}

type LotRef = { id: string; lotNo: string };

interface MaterialRow {
  id: string;
  material_code: string;
  material_name: string;
  attributes: Record<string, unknown> | null;
  base_unit: string | null;
}

const num = (v: string | number | null | undefined): number =>
  v === null || v === undefined ? 0 : Number(v);
const round4 = (n: number): string => n.toFixed(4);

/**
 * Batch 4: BOM (3 levels, segmented loss, RC reverse), recipes, work
 * orders with frozen BOM snapshots, the gated picking flow, genealogy,
 * mix batches, routings / work centers / equipment, process records and
 * shift reports.
 *
 * Loss model (plan defaults, design §6.1): cutting loss derives from
 * gross/net sheet area when both sizes are present, otherwise a 3%
 * fallback; impregnation process loss defaults to 3% (stored on the BOM
 * line at creation); lamination loss defaults to 2% on CCL lines;
 * quality scrap never enters the BOM (it flows through scrap records).
 */
@Injectable()
export class ProductionService {
  constructor(
    private readonly db: DatabaseService,
    private readonly numbering: NumberingService,
    private readonly inventory: InventoryService,
  ) {}

  private async material(
    exec: DatabaseService | PoolClient,
    id: string,
  ): Promise<MaterialRow> {
    const sql = `SELECT id, material_code, material_name, attributes, base_unit
       FROM materials WHERE id = $1 AND deleted_at IS NULL`;
    const rows =
      exec instanceof DatabaseService
        ? await exec.query<MaterialRow>(sql, [id])
        : await cq<MaterialRow>(exec, sql, [id]);
    if (!rows[0]) throw new NotFoundException('material not found');
    return rows[0];
  }

  // ---------- BOM ----------

  /** RC reverse: glue needed per m² = glassWeight/(1-RC) - glassWeight (g) -> kg. */
  private rcReverseQtyPer(product: MaterialRow, targetRc: string | null): number {
    const glassWeight = num(
      (product.attributes?.['glass_cloth_weight_g_m2'] as string) ?? NaN,
    );
    const rc = num(targetRc);
    if (!Number.isFinite(glassWeight) || glassWeight <= 0) {
      throw new BadRequestException(
        'rc_reverse 需要产品物料特性 glass_cloth_weight_g_m2（玻布面密度 g/㎡）',
      );
    }
    if (!(rc > 0 && rc < 1)) {
      throw new BadRequestException('rc_reverse 需要 0<targetRc<1');
    }
    return (glassWeight / (1 - rc) - glassWeight) / 1000;
  }

  async createBom(
    input: CreateBomRequest,
    userId: string | null,
    idempotencyKey?: string,
  ): Promise<Bom> {
    const product = await this.material(this.db, input.productMaterialId);
    const bomNo = await this.numbering.next('bom');
    const id = randomUUID();
    await this.db.transaction(async (client) => {
      await cq(client, 
        `INSERT INTO bom_headers (id, bom_no, product_material_id, bom_level,
           version, base_qty, base_uom, valid_from, valid_to, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          id,
          bomNo,
          input.productMaterialId,
          input.bomLevel,
          input.version,
          input.baseQty,
          input.baseUom,
          input.validFrom ?? null,
          input.validTo ?? null,
          idempotencyKey ?? null,
          userId,
        ],
      );
      await this.insertBomItems(client, id, input);
    });
    return this.getBom(id);
  }

  private async insertBomItems(
    client: PoolClient,
    bomId: string,
    input: CreateBomRequest,
  ): Promise<void> {
    let line = 0;
    for (const item of input.items) {
      line += 1;
      const component = await this.material(client, item.componentMaterialId);
      await cq(client, 
        `INSERT INTO bom_items (bom_id, line_no, component_material_id,
           component_code, qty_per, uom, calc_type, target_rc, gross_length,
           gross_width, net_length, net_width, loss_rate_cut,
           loss_rate_process, loss_rate_lamination, is_key_material,
           substitute_group, issue_method, remarks)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [
          bomId,
          line,
          item.componentMaterialId,
          component.material_code,
          item.qtyPer,
          item.uom,
          item.calcType,
          item.targetRc ?? null,
          item.grossLength ?? null,
          item.grossWidth ?? null,
          item.netLength ?? null,
          item.netWidth ?? null,
          item.lossRateCut ?? '0',
          // Industry-default seed: impregnation process loss 3%.
          item.lossRateProcess ?? '0.03',
          // Industry-default seed: lamination loss 2% on CCL lines.
          item.lossRateLamination ??
            (input.bomLevel === 'CCL' ? '0.02' : '0'),
          item.isKeyMaterial,
          item.substituteGroup ?? null,
          item.issueMethod,
          item.remarks ?? null,
        ],
      );
    }
  }

  async listBoms(): Promise<Bom[]> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM bom_headers WHERE deleted_at IS NULL ORDER BY created_at DESC`,
    );
    return Promise.all(rows.map((r) => this.getBom(r.id)));
  }

  async getBom(id: string): Promise<Bom> {
    const heads = await this.db.query<Record<string, unknown>>(
      `SELECT b.*, m.material_code AS product_code
       FROM bom_headers b JOIN materials m ON m.id = b.product_material_id
       WHERE b.id = $1 AND b.deleted_at IS NULL`,
      [id],
    );
    if (!heads[0]) throw new NotFoundException('bom not found');
    const h = heads[0];
    const items = await this.db.query<Record<string, unknown>>(
      `SELECT i.*, m.material_name AS component_name
       FROM bom_items i JOIN materials m ON m.id = i.component_material_id
       WHERE i.bom_id = $1 ORDER BY i.line_no`,
      [id],
    );
    return {
      id: h.id as string,
      bomNo: h.bom_no as string,
      productMaterialId: h.product_material_id as string,
      productCode: (h.product_code as string) ?? null,
      bomLevel: h.bom_level as string,
      version: h.version as string,
      baseQty: String(h.base_qty),
      baseUom: h.base_uom as string,
      status: h.status as string,
      validFrom: (h.valid_from as string) ?? null,
      validTo: (h.valid_to as string) ?? null,
      items: items.map((i) => ({
        id: i.id as string,
        componentMaterialId: i.component_material_id as string,
        componentCode: (i.component_code as string) ?? null,
        componentName: (i.component_name as string) ?? null,
        qtyPer: String(i.qty_per),
        uom: i.uom as string,
        calcType: i.calc_type as string,
        targetRc: i.target_rc === null ? null : String(i.target_rc),
        grossLength: i.gross_length === null ? null : String(i.gross_length),
        grossWidth: i.gross_width === null ? null : String(i.gross_width),
        netLength: i.net_length === null ? null : String(i.net_length),
        netWidth: i.net_width === null ? null : String(i.net_width),
        lossRateCut: String(i.loss_rate_cut),
        lossRateProcess: String(i.loss_rate_process),
        lossRateLamination: String(i.loss_rate_lamination),
        isKeyMaterial: i.is_key_material as boolean,
        substituteGroup: (i.substitute_group as string) ?? null,
        issueMethod: i.issue_method as string,
        remarks: (i.remarks as string) ?? null,
      })),
    };
  }

  async publishBom(id: string): Promise<Bom> {
    const bom = await this.getBom(id);
    const product = await this.material(this.db, bom.productMaterialId);
    // Validate rc_reverse lines are computable before publishing.
    for (const item of bom.items) {
      if (item.calcType === 'rc_reverse') {
        this.rcReverseQtyPer(product, item.targetRc);
      }
    }
    await this.db.query(
      `UPDATE bom_headers SET status = 'published', updated_at = now() WHERE id = $1`,
      [id],
    );
    return this.getBom(id);
  }

  /** Segmented loss factor for one BOM line (cutting/process/lamination). */
  lossFactor(item: {
    grossLength: string | null;
    grossWidth: string | null;
    netLength: string | null;
    netWidth: string | null;
    lossRateCut: string;
    lossRateProcess: string;
    lossRateLamination: string;
  }): number {
    let cut = num(item.lossRateCut);
    if (cut <= 0) {
      const gl = num(item.grossLength);
      const gw = num(item.grossWidth);
      const nl = num(item.netLength);
      const nw = num(item.netWidth);
      if (gl > 0 && gw > 0 && nl > 0 && nw > 0) {
        cut = (gl * gw) / (nl * nw) - 1;
      } else {
        cut = 0.03; // fallback seed when sizes are unknown
      }
    }
    return (
      (1 + cut) * (1 + num(item.lossRateProcess)) * (1 + num(item.lossRateLamination))
    );
  }

  // ---------- Recipes ----------

  async createRecipe(
    input: CreateRecipeRequest,
    userId: string | null,
    idempotencyKey?: string,
  ): Promise<Recipe> {
    await this.material(this.db, input.productMaterialId);
    const recipeNo = await this.numbering.next('recipe');
    const id = randomUUID();
    await this.db.transaction(async (client) => {
      await cq(client, 
        `INSERT INTO recipes (id, recipe_no, product_material_id, version,
           batch_qty, target_viscosity, target_gel_time, target_solid_content,
           pot_life_minutes, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          id,
          recipeNo,
          input.productMaterialId,
          input.version,
          input.batchQty,
          input.targetViscosity ?? null,
          input.targetGelTime ?? null,
          input.targetSolidContent ?? null,
          input.potLifeMinutes ?? null,
          idempotencyKey ?? null,
          userId,
        ],
      );
      for (const item of input.items) {
        const component = await this.material(client, item.componentMaterialId);
        await cq(client, 
          `INSERT INTO recipe_items (recipe_id, component_material_id,
             component_code, ratio_pct, qty_per_batch, tolerance_pct,
             add_sequence, remarks)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            id,
            item.componentMaterialId,
            component.material_code,
            item.ratioPct ?? null,
            item.qtyPerBatch,
            item.tolerancePct ?? null,
            item.addSequence,
            item.remarks ?? null,
          ],
        );
      }
    });
    return this.getRecipe(id);
  }

  async listRecipes(): Promise<Recipe[]> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM recipes WHERE deleted_at IS NULL ORDER BY created_at DESC`,
    );
    return Promise.all(rows.map((r) => this.getRecipe(r.id)));
  }

  async getRecipe(id: string): Promise<Recipe> {
    const heads = await this.db.query<Record<string, unknown>>(
      `SELECT r.*, m.material_code AS product_code
       FROM recipes r JOIN materials m ON m.id = r.product_material_id
       WHERE r.id = $1 AND r.deleted_at IS NULL`,
      [id],
    );
    if (!heads[0]) throw new NotFoundException('recipe not found');
    const h = heads[0];
    const items = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM recipe_items WHERE recipe_id = $1 ORDER BY add_sequence`,
      [id],
    );
    return {
      id: h.id as string,
      recipeNo: h.recipe_no as string,
      productMaterialId: h.product_material_id as string,
      productCode: (h.product_code as string) ?? null,
      version: h.version as string,
      status: h.status as string,
      batchQty: String(h.batch_qty),
      targetViscosity: h.target_viscosity === null ? null : String(h.target_viscosity),
      targetGelTime: h.target_gel_time === null ? null : String(h.target_gel_time),
      targetSolidContent:
        h.target_solid_content === null ? null : String(h.target_solid_content),
      potLifeMinutes: (h.pot_life_minutes as number) ?? null,
      items: items.map((i) => ({
        id: i.id as string,
        componentMaterialId: i.component_material_id as string,
        componentCode: (i.component_code as string) ?? null,
        ratioPct: i.ratio_pct === null ? null : String(i.ratio_pct),
        qtyPerBatch: String(i.qty_per_batch),
        tolerancePct: i.tolerance_pct === null ? null : String(i.tolerance_pct),
        addSequence: i.add_sequence as number,
        remarks: (i.remarks as string) ?? null,
      })),
    };
  }

  async publishRecipe(id: string): Promise<Recipe> {
    await this.db.query(
      `UPDATE recipes SET status = 'published', updated_at = now() WHERE id = $1`,
      [id],
    );
    return this.getRecipe(id);
  }

  // ---------- Work centers / equipment / routings ----------

  async createWorkCenter(
    input: CreateWorkCenterRequest,
    userId: string | null,
  ): Promise<WorkCenter> {
    const id = randomUUID();
    await this.db.query(
      `INSERT INTO work_centers (id, code, name, plant_id, center_type, created_by)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, input.code, input.name, input.plantId ?? null, input.centerType ?? null, userId],
    );
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM work_centers WHERE id = $1`,
      [id],
    );
    const r = rows[0];
    return {
      id,
      code: r.code as string,
      name: r.name as string,
      plantId: (r.plant_id as string) ?? null,
      centerType: (r.center_type as string) ?? null,
      status: r.status as string,
    };
  }

  async listWorkCenters(): Promise<WorkCenter[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM work_centers WHERE deleted_at IS NULL ORDER BY code`,
    );
    return rows.map((r) => ({
      id: r.id as string,
      code: r.code as string,
      name: r.name as string,
      plantId: (r.plant_id as string) ?? null,
      centerType: (r.center_type as string) ?? null,
      status: r.status as string,
    }));
  }

  async createEquipment(
    input: CreateEquipmentRequest,
    userId: string | null,
  ): Promise<Equipment> {
    const id = randomUUID();
    await this.db.query(
      `INSERT INTO equipment (id, code, name, work_center_id, model,
         next_maintenance_date, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        id,
        input.code,
        input.name,
        input.workCenterId ?? null,
        input.model ?? null,
        input.nextMaintenanceDate ?? null,
        userId,
      ],
    );
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM equipment WHERE id = $1`,
      [id],
    );
    const r = rows[0];
    return {
      id,
      code: r.code as string,
      name: r.name as string,
      workCenterId: (r.work_center_id as string) ?? null,
      model: (r.model as string) ?? null,
      status: r.status as string,
      nextMaintenanceDate: (r.next_maintenance_date as string) ?? null,
    };
  }

  async listEquipment(): Promise<Equipment[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM equipment WHERE deleted_at IS NULL ORDER BY code`,
    );
    return rows.map((r) => ({
      id: r.id as string,
      code: r.code as string,
      name: r.name as string,
      workCenterId: (r.work_center_id as string) ?? null,
      model: (r.model as string) ?? null,
      status: r.status as string,
      nextMaintenanceDate: (r.next_maintenance_date as string) ?? null,
    }));
  }

  async createRouting(
    input: CreateRoutingRequest,
    userId: string | null,
    idempotencyKey?: string,
  ): Promise<Routing> {
    const routingNo = await this.numbering.next('routing');
    const id = randomUUID();
    await this.db.transaction(async (client) => {
      await cq(client, 
        `INSERT INTO routings (id, routing_no, material_id, version, valid_from,
           valid_to, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          id,
          routingNo,
          input.materialId ?? null,
          input.version,
          input.validFrom ?? null,
          input.validTo ?? null,
          idempotencyKey ?? null,
          userId,
        ],
      );
      for (const op of input.operations) {
        await cq(client, 
          `INSERT INTO operations (routing_id, operation_seq, operation_code,
             operation_name, work_center_id, standard_time, setup_time,
             is_key_operation, qc_gate, standard_yield)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            id,
            op.operationSeq,
            op.operationCode,
            op.operationName,
            op.workCenterId ?? null,
            op.standardTime ?? null,
            op.setupTime ?? null,
            op.isKeyOperation,
            op.qcGate,
            op.standardYield ?? null,
          ],
        );
      }
    });
    return this.getRouting(id);
  }

  async listRoutings(): Promise<Routing[]> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM routings WHERE deleted_at IS NULL ORDER BY created_at DESC`,
    );
    return Promise.all(rows.map((r) => this.getRouting(r.id)));
  }

  async getRouting(id: string): Promise<Routing> {
    const heads = await this.db.query<Record<string, unknown>>(
      `SELECT r.*, m.material_code AS material_code
       FROM routings r LEFT JOIN materials m ON m.id = r.material_id
       WHERE r.id = $1 AND r.deleted_at IS NULL`,
      [id],
    );
    if (!heads[0]) throw new NotFoundException('routing not found');
    const h = heads[0];
    const ops = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM operations WHERE routing_id = $1 ORDER BY operation_seq`,
      [id],
    );
    return {
      id: h.id as string,
      routingNo: h.routing_no as string,
      materialId: (h.material_id as string) ?? null,
      materialCode: (h.material_code as string) ?? null,
      version: h.version as string,
      status: h.status as string,
      validFrom: (h.valid_from as string) ?? null,
      validTo: (h.valid_to as string) ?? null,
      operations: ops.map((o) => ({
        id: o.id as string,
        operationSeq: o.operation_seq as number,
        operationCode: o.operation_code as string,
        operationName: o.operation_name as string,
        workCenterId: (o.work_center_id as string) ?? null,
        standardTime: o.standard_time === null ? null : String(o.standard_time),
        setupTime: o.setup_time === null ? null : String(o.setup_time),
        isKeyOperation: o.is_key_operation as boolean,
        qcGate: o.qc_gate as boolean,
        standardYield: o.standard_yield === null ? null : String(o.standard_yield),
      })),
    };
  }

  async publishRouting(id: string): Promise<Routing> {
    await this.db.query(
      `UPDATE routings SET status = 'published', updated_at = now() WHERE id = $1`,
      [id],
    );
    return this.getRouting(id);
  }

  // ---------- Work orders + picking (gated three-document flow) ----------

  async createWorkOrder(
    input: CreateWorkOrderRequest,
    userId: string | null,
    idempotencyKey?: string,
  ): Promise<WorkOrder> {
    const product = await this.material(this.db, input.materialId);
    let bom: Bom | null = null;
    if (input.bomId) {
      bom = await this.getBom(input.bomId);
    } else {
      const rows = await this.db.query<{ id: string }>(
        `SELECT id FROM bom_headers
         WHERE product_material_id = $1 AND status = 'published' AND deleted_at IS NULL
         ORDER BY created_at DESC LIMIT 1`,
        [input.materialId],
      );
      if (rows[0]) bom = await this.getBom(rows[0].id);
    }
    // Freeze the BOM snapshot: rc_reverse lines are resolved to concrete
    // quantities now so later BOM edits never change this order.
    let snapshot: unknown = null;
    if (bom) {
      snapshot = {
        bomId: bom.id,
        bomNo: bom.bomNo,
        version: bom.version,
        baseQty: bom.baseQty,
        items: bom.items.map((item) => ({
          ...item,
          qtyPerEffective:
            item.calcType === 'rc_reverse'
              ? String(this.rcReverseQtyPer(product, item.targetRc))
              : item.qtyPer,
          lossFactor: this.lossFactor(item),
        })),
      };
    }
    const moNo = await this.numbering.next('work_order');
    const id = randomUUID();
    await this.db.query(
      `INSERT INTO work_orders (id, mo_no, mo_type, material_id, plan_qty, uom,
         bom_id, bom_version, bom_snapshot, recipe_id, routing_id, plant_id,
         warehouse_id, plan_start_date, plan_end_date, priority,
         sales_order_ref, idempotency_key, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
      [
        id,
        moNo,
        input.moType,
        input.materialId,
        input.planQty,
        input.uom,
        bom?.id ?? null,
        bom?.version ?? null,
        snapshot === null ? null : JSON.stringify(snapshot),
        input.recipeId ?? null,
        input.routingId ?? null,
        input.plantId ?? null,
        input.warehouseId,
        input.planStartDate ?? null,
        input.planEndDate ?? null,
        input.priority,
        input.salesOrderRef ?? null,
        idempotencyKey ?? null,
        userId,
      ],
    );
    return this.getWorkOrder(id);
  }

  async listWorkOrders(): Promise<WorkOrder[]> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM work_orders WHERE deleted_at IS NULL ORDER BY created_at DESC`,
    );
    const out: WorkOrder[] = [];
    for (const r of rows) out.push(await this.getWorkOrder(r.id, false));
    return out;
  }

  async getWorkOrder(id: string, withPicking = true): Promise<WorkOrder> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT w.*, m.material_code, m.material_name
       FROM work_orders w JOIN materials m ON m.id = w.material_id
       WHERE w.id = $1 AND w.deleted_at IS NULL`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('work order not found');
    const w = rows[0];
    return {
      id: w.id as string,
      moNo: w.mo_no as string,
      moType: w.mo_type as string,
      materialId: w.material_id as string,
      materialCode: (w.material_code as string) ?? null,
      materialName: (w.material_name as string) ?? null,
      planQty: String(w.plan_qty),
      completedQty: String(w.completed_qty),
      scrapQty: String(w.scrap_qty),
      uom: w.uom as string,
      bomId: (w.bom_id as string) ?? null,
      bomVersion: (w.bom_version as string) ?? null,
      recipeId: (w.recipe_id as string) ?? null,
      routingId: (w.routing_id as string) ?? null,
      plantId: (w.plant_id as string) ?? null,
      warehouseId: (w.warehouse_id as string) ?? null,
      planStartDate: (w.plan_start_date as string) ?? null,
      planEndDate: (w.plan_end_date as string) ?? null,
      actualStartDate: (w.actual_start_date as string) ?? null,
      actualEndDate: (w.actual_end_date as string) ?? null,
      priority: w.priority as number,
      salesOrderRef: (w.sales_order_ref as string) ?? null,
      status: w.status as string,
      picking: withPicking ? await this.getPickingByWorkOrder(id) : null,
    };
  }

  async getPickingByWorkOrder(workOrderId: string): Promise<PickingSheet | null> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM work_order_picking WHERE work_order_id = $1
       ORDER BY created_at DESC LIMIT 1`,
      [workOrderId],
    );
    if (!rows[0]) return null;
    return this.getPicking(rows[0].id as string);
  }

  async getPicking(id: string): Promise<PickingSheet> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM work_order_picking WHERE id = $1`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('picking sheet not found');
    const p = rows[0];
    const items = await this.db.query<Record<string, unknown>>(
      `SELECT i.*, lr.lot_no AS rec_no, m.material_name
       FROM work_order_picking_items i
       LEFT JOIN lots lr ON lr.id = i.lot_recommended_id
       LEFT JOIN materials m ON m.id = i.material_id
       WHERE i.picking_id = $1 ORDER BY i.created_at`,
      [id],
    );
    return {
      id: p.id as string,
      pickingNo: p.picking_no as string,
      workOrderId: p.work_order_id as string,
      status: p.status as string,
      signedAttachmentId: (p.signed_attachment_id as string) ?? null,
      pickerName: (p.picker_name as string) ?? null,
      confirmedBy: (p.confirmed_by as string) ?? null,
      confirmedAt: (p.confirmed_at as string) ?? null,
      items: items.map((i) => ({
        id: i.id as string,
        materialId: i.material_id as string,
        materialCode: (i.material_code as string) ?? null,
        materialName: (i.material_name as string) ?? null,
        qtyEstimated: String(i.qty_estimated),
        qtyRequested: String(i.qty_requested),
        lossFactor: String(i.loss_factor),
        lotRecommendedId: (i.lot_recommended_id as string) ?? null,
        lotRecommendedNo: (i.rec_no as string) ?? null,
        lotActualId: (i.lot_actual_id as string) ?? null,
        qtyIssued: String(i.qty_issued),
        returnQty: String(i.return_qty),
        uom: i.uom as string,
      })),
    };
  }

  /** Release: expand the frozen BOM snapshot into a picking sheet. */
  async releaseWorkOrder(id: string, userId: string | null): Promise<WorkOrder> {
    const wo = await this.getWorkOrder(id, false);
    if (!['created', 'released'].includes(wo.status)) {
      throw new ConflictException(`工单状态 ${wo.status} 不可下达`);
    }
    const existing = await this.getPickingByWorkOrder(id);
    if (existing) return this.getWorkOrder(id);
    const head = await this.db.query<{ bom_snapshot: unknown; plan_qty: string }>(
      `SELECT bom_snapshot, plan_qty::text AS plan_qty FROM work_orders WHERE id = $1`,
      [id],
    );
    const snapshot = head[0]?.bom_snapshot as {
      baseQty: string;
      items: Array<Record<string, unknown>>;
    } | null;
    if (!snapshot) {
      throw new BadRequestException('工单没有 BOM 快照，无法生成领料表');
    }
    const pickingNo = await this.numbering.next('picking');
    const pickingId = randomUUID();
    await this.db.transaction(async (client) => {
      await cq(client, 
        `INSERT INTO work_order_picking (id, picking_no, work_order_id, created_by)
         VALUES ($1,$2,$3,$4)`,
        [pickingId, pickingNo, id, userId],
      );
      const planQty = num(wo.planQty);
      const baseQty = num(snapshot.baseQty) || 1;
      for (const item of snapshot.items) {
        const component = await this.material(
          client,
          item.componentMaterialId as string,
        );
        const perUnit = num(item.qtyPerEffective as string);
        const factor = num(item.lossFactor as string) || 1;
        const estimated = (planQty / baseQty) * perUnit * factor;
        // FEFO recommendation: earliest-expiring available bucket.
        let recommendedLotId: string | null = null;
        if (wo.warehouseId) {
          const buckets = await this.inventory.fefoBuckets(
            component.id,
            wo.warehouseId,
          );
          const enough = buckets.find((b) => num(b.qtyAvailable) >= estimated);
          recommendedLotId = (enough ?? buckets[0])?.lotId ?? null;
        }
        await cq(client, 
          `INSERT INTO work_order_picking_items (picking_id, material_id,
             material_code, material_name, qty_estimated, qty_requested,
             loss_factor, lot_recommended_id, uom)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [
            pickingId,
            component.id,
            component.material_code,
            component.material_name,
            round4(estimated),
            round4(estimated),
            String(factor),
            recommendedLotId,
            (item.uom as string) ?? component.base_unit ?? 'kg',
          ],
        );
        if (recommendedLotId && wo.warehouseId) {
          await cq(client, 
            `INSERT INTO inventory_reservations (warehouse_id, material_id,
               lot_id, qty, source_doc_type, source_doc_id, status)
             VALUES ($1,$2,$3,$4,'work_order',$5,'active')`,
            [
              wo.warehouseId,
              component.id,
              recommendedLotId,
              round4(estimated),
              id,
            ],
          );
          await cq(client, 
            `UPDATE inventory_balances b SET qty_reserved = b.qty_reserved + $3
             WHERE b.warehouse_id = $1 AND b.material_id = $2 AND b.lot_id = $4
               AND b.stock_status = 'available'`,
            [wo.warehouseId, component.id, round4(estimated), recommendedLotId],
          );
        }
      }
      await cq(client, 
        `UPDATE work_orders SET status = 'released', updated_at = now() WHERE id = $1`,
        [id],
      );
    });
    return this.getWorkOrder(id);
  }

  async modifyPicking(
    pickingId: string,
    input: ModifyPickingRequest,
  ): Promise<PickingSheet> {
    const picking = await this.getPicking(pickingId);
    if (picking.status === 'confirmed') {
      throw new ConflictException('领料表已确认，不可再修改数量');
    }
    for (const item of input.items) {
      await this.db.query(
        `UPDATE work_order_picking_items
         SET qty_requested = $2, lot_actual_id = COALESCE($3, lot_actual_id)
         WHERE id = $1 AND picking_id = $4`,
        [item.itemId, item.qtyRequested, item.lotActualId ?? null, pickingId],
      );
    }
    return this.getPicking(pickingId);
  }

  async uploadSignedPicking(
    pickingId: string,
    attachmentId: string,
  ): Promise<PickingSheet> {
    const picking = await this.getPicking(pickingId);
    if (picking.status === 'confirmed') {
      throw new ConflictException('领料表已确认');
    }
    await this.db.query(
      `UPDATE work_order_picking
       SET signed_attachment_id = $2, status = 'signed_uploaded', updated_at = now()
       WHERE id = $1`,
      [pickingId, attachmentId],
    );
    await this.db.query(
      `UPDATE work_orders SET status = 'picking', updated_at = now()
       WHERE id = $1 AND status IN ('released', 'picking')`,
      [picking.workOrderId],
    );
    return this.getPicking(pickingId);
  }

  /**
   * Confirm picking: the SOLE stock-deduction point of the production
   * flow. Requires the signed sheet upload first (three-document gate).
   */
  async confirmPicking(
    pickingId: string,
    userId: string | null,
  ): Promise<PickingSheet> {
    const picking = await this.getPicking(pickingId);
    if (picking.status === 'confirmed') {
      throw new ConflictException('领料表已确认');
    }
    if (!picking.signedAttachmentId) {
      throw new BadRequestException(
        '领料表未上传签字版：打印→签字→上传后才可确认领料',
      );
    }
    const wo = await this.getWorkOrder(picking.workOrderId, false);
    if (!wo.warehouseId) throw new BadRequestException('工单未指定发料仓库');
    await this.db.transaction(async (client) => {
      for (const item of picking.items) {
        const qty = num(item.qtyRequested);
        if (qty <= 0) continue;
        const lotId = item.lotActualId ?? item.lotRecommendedId;
        if (!lotId) {
          throw new BadRequestException(
            `物料 ${item.materialCode ?? ''} 未选定领用批次`,
          );
        }
        const lots = await cq<{ id: string }>(client, 
          `SELECT * FROM lots WHERE id = $1`,
          [lotId],
        );
        if (!lots[0]) throw new NotFoundException('lot not found');
        await this.inventory.applyTxn(client, {
          txnType: 'production_issue',
          warehouseId: wo.warehouseId!,
          materialId: item.materialId,
          lotId,
          qty: String(-qty),
          uom: item.uom,
          sourceDocType: 'work_order_picking',
          sourceDocNo: picking.pickingNo,
          actorId: userId ?? '',
        });
        await cq(client, 
          `UPDATE work_order_picking_items SET qty_issued = $2, lot_actual_id = $3
           WHERE id = $1`,
          [item.id, item.qtyRequested, lotId],
        );
        // Release this order's reservation for the lot.
        await cq(client, 
          `UPDATE inventory_reservations SET status = 'issued', updated_at = now()
           WHERE source_doc_type = 'work_order' AND source_doc_id = $1 AND lot_id = $2
             AND status = 'active'`,
          [picking.workOrderId, lotId],
        );
        await cq(client, 
          `UPDATE inventory_balances SET qty_reserved = GREATEST(qty_reserved - $3, 0)
           WHERE warehouse_id = $1 AND material_id = $2 AND lot_id = $4
             AND stock_status = 'available'`,
          [wo.warehouseId, item.materialId, item.qtyRequested, lotId],
        );
      }
      await cq(client, 
        `UPDATE work_order_picking SET status = 'confirmed', confirmed_by = $2,
           confirmed_at = now(), updated_at = now() WHERE id = $1`,
        [pickingId, userId],
      );
      await cq(client, 
        `UPDATE work_orders SET status = 'in_production',
           actual_start_date = COALESCE(actual_start_date, CURRENT_DATE),
           updated_at = now() WHERE id = $1`,
        [picking.workOrderId],
      );
    });
    return this.getPicking(pickingId);
  }

  /** Excess return after picking: stock goes back onto the same lot. */
  async returnPickingItem(
    pickingId: string,
    itemId: string,
    qty: string,
    userId: string | null,
  ): Promise<PickingSheet> {
    const picking = await this.getPicking(pickingId);
    if (picking.status !== 'confirmed') {
      throw new ConflictException('领料表未确认，不可退料');
    }
    const item = picking.items.find((i) => i.id === itemId);
    if (!item) throw new NotFoundException('picking item not found');
    if (num(qty) > num(item.qtyIssued) - num(item.returnQty)) {
      throw new BadRequestException('退料量超过已领未退量');
    }
    const wo = await this.getWorkOrder(picking.workOrderId, false);
    const lotId = item.lotActualId ?? item.lotRecommendedId;
    if (!lotId || !wo.warehouseId) throw new BadRequestException('缺少批次或仓库');
    await this.db.transaction(async (client) => {
      const lots = await cq<{ id: string }>(client, `SELECT * FROM lots WHERE id = $1`, [
        lotId,
      ]);
      void lots;
      await this.inventory.applyTxn(client, {
        txnType: 'production_return',
        warehouseId: wo.warehouseId!,
        materialId: item.materialId,
        lotId,
        qty,
        uom: item.uom,
        sourceDocType: 'work_order_picking',
        sourceDocNo: picking.pickingNo,
        actorId: userId ?? '',
      });
      await cq(client, 
        `UPDATE work_order_picking_items SET return_qty = return_qty + $2 WHERE id = $1`,
        [itemId, qty],
      );
    });
    return this.getPicking(pickingId);
  }

  /** Plan sheet generation is unlocked only after picking confirmation. */
  async generatePlanSheet(
    workOrderId: string,
    userId: string | null,
  ): Promise<PlanSheet> {
    const picking = await this.getPickingByWorkOrder(workOrderId);
    if (!picking || picking.status !== 'confirmed') {
      throw new BadRequestException('领料确认后才可生成生产计划表');
    }
    const planNo = await this.numbering.next('production_plan');
    const id = randomUUID();
    await this.db.query(
      `INSERT INTO production_plan_sheets (id, plan_no, work_order_id, created_by)
       VALUES ($1,$2,$3,$4)`,
      [id, planNo, workOrderId, userId],
    );
    const wo = await this.getWorkOrder(workOrderId, false);
    return { id, planNo, workOrderId, moNo: wo.moNo, createdAt: new Date().toISOString() };
  }

  async listPlanSheets(workOrderId: string): Promise<PlanSheet[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT p.*, w.mo_no FROM production_plan_sheets p
       JOIN work_orders w ON w.id = p.work_order_id
       WHERE p.work_order_id = $1 ORDER BY p.created_at`,
      [workOrderId],
    );
    return rows.map((r) => ({
      id: r.id as string,
      planNo: r.plan_no as string,
      workOrderId: r.work_order_id as string,
      moNo: (r.mo_no as string) ?? null,
      createdAt: String(r.created_at),
    }));
  }

  /** Completion: finished goods land as a new internal lot + genealogy. */
  async completeWorkOrder(
    id: string,
    qty: string,
    warehouseId: string | null,
    productionDate: string | null,
    userId: string | null,
  ): Promise<{ workOrder: WorkOrder; outputLot: LotRef }> {
    const wo = await this.getWorkOrder(id, false);
    if (!['in_production', 'released', 'picking'].includes(wo.status)) {
      throw new ConflictException(`工单状态 ${wo.status} 不可完工入库`);
    }
    const warehouse = warehouseId ?? wo.warehouseId;
    if (!warehouse) throw new BadRequestException('缺少入库仓库');
    const product = await this.material(this.db, wo.materialId);
    let outputLot: LotRef | null = null;
    await this.db.transaction(async (client) => {
      const created = await this.inventory.createLotInTxn(client, {
        materialId: product.id,
        sourceType: 'production',
        sourceDocNo: wo.moNo,
        productionDate: productionDate ?? null,
        actorId: userId ?? '',
      });
      outputLot = created;
      await this.inventory.applyTxn(client, {
        txnType: 'finished_in',
        warehouseId: warehouse,
        materialId: product.id,
        lotId: created.id,
        qty,
        uom: wo.uom,
        sourceDocType: 'work_order',
        sourceDocNo: wo.moNo,
        actorId: userId ?? '',
      });
      // Genealogy: every issued picking lot feeds this output lot.
      const picking = await this.getPickingByWorkOrder(id);
      if (picking) {
        for (const item of picking.items) {
          const consumed = num(item.qtyIssued) - num(item.returnQty);
          const inputLot = item.lotActualId ?? item.lotRecommendedId;
          if (consumed > 0 && inputLot) {
            await cq(client, 
              `INSERT INTO lot_genealogy (output_lot_id, input_lot_id,
                 work_order_id, qty_consumed)
               VALUES ($1,$2,$3,$4)`,
              [created.id, inputLot, id, String(consumed)],
            );
          }
        }
      }
      await cq(client, 
        `UPDATE work_orders SET completed_qty = completed_qty + $2,
           status = CASE WHEN completed_qty + $2 >= plan_qty THEN 'completed'
                         ELSE status END,
           actual_end_date = CASE WHEN completed_qty + $2 >= plan_qty
                                  THEN CURRENT_DATE ELSE actual_end_date END,
           updated_at = now() WHERE id = $1`,
        [id, qty],
      );
    });
    return { workOrder: await this.getWorkOrder(id), outputLot: outputLot! };
  }

  async closeWorkOrder(id: string): Promise<WorkOrder> {
    await this.db.query(
      `UPDATE work_orders SET status = 'closed', updated_at = now() WHERE id = $1`,
      [id],
    );
    return this.getWorkOrder(id);
  }

  // ---------- Mix batches ----------

  async createMixBatch(
    input: CreateMixBatchRequest,
    userId: string | null,
  ): Promise<MixBatch> {
    const recipe = await this.getRecipe(input.recipeId);
    const product = await this.material(this.db, recipe.productMaterialId);
    const scale = num(input.batchQty) / (num(recipe.batchQty) || 1);
    const id = randomUUID();
    let mixLot: LotRef | null = null;
    await this.db.transaction(async (client) => {
      // Consume components FEFO from the warehouse.
      const consumed: Array<{ lotId: string; qty: number }> = [];
      for (const item of recipe.items) {
        let remaining = num(item.qtyPerBatch) * scale;
        const buckets = await this.inventory.fefoBuckets(
          item.componentMaterialId,
          input.warehouseId,
        );
        for (const bucket of buckets) {
          if (remaining <= 0) break;
          if (!bucket.lotId) continue;
          const take = Math.min(remaining, num(bucket.qtyAvailable));
          if (take <= 0) continue;
          await this.inventory.applyTxn(client, {
            txnType: 'production_issue',
            warehouseId: input.warehouseId,
            materialId: item.componentMaterialId,
            lotId: bucket.lotId,
            qty: String(-take),
            uom: bucket.uom,
            sourceDocType: 'mix_batch',
            actorId: userId ?? '',
          });
          consumed.push({ lotId: bucket.lotId, qty: take });
          remaining -= take;
        }
        if (remaining > 0.0001) {
          throw new BadRequestException(
            `配方组分 ${item.componentCode ?? ''} 库存不足`,
          );
        }
      }
      mixLot = await this.inventory.createLotInTxn(client, {
        materialId: product.id,
        sourceType: 'production',
        actorId: userId ?? '',
      });
      await this.inventory.applyTxn(client, {
        txnType: 'finished_in',
        warehouseId: input.warehouseId,
        materialId: product.id,
        lotId: mixLot.id,
        qty: input.batchQty,
        uom: product.base_unit ?? 'kg',
        sourceDocType: 'mix_batch',
        actorId: userId ?? '',
      });
      for (const c of consumed) {
        await cq(client, 
          `INSERT INTO lot_genealogy (output_lot_id, input_lot_id, work_order_id, qty_consumed)
           VALUES ($1,$2,$3,$4)`,
          [mixLot.id, c.lotId, input.workOrderId ?? null, String(c.qty)],
        );
      }
      await cq(client, 
        `INSERT INTO mix_batches (id, recipe_id, work_order_id, mix_lot_id,
           warehouse_id, batch_qty, actual_viscosity, actual_gel_time,
           actual_solid_content, ambient_temp, ambient_humidity, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          id,
          input.recipeId,
          input.workOrderId ?? null,
          mixLot.id,
          input.warehouseId,
          input.batchQty,
          input.actualViscosity ?? null,
          input.actualGelTime ?? null,
          input.actualSolidContent ?? null,
          input.ambientTemp ?? null,
          input.ambientHumidity ?? null,
          userId,
        ],
      );
    });
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT mb.*, r.recipe_no, l.lot_no AS mix_lot_no
       FROM mix_batches mb JOIN recipes r ON r.id = mb.recipe_id
       LEFT JOIN lots l ON l.id = mb.mix_lot_id WHERE mb.id = $1`,
      [id],
    );
    const r = rows[0];
    return {
      id,
      recipeId: r.recipe_id as string,
      recipeNo: (r.recipe_no as string) ?? null,
      workOrderId: (r.work_order_id as string) ?? null,
      mixLotId: (r.mix_lot_id as string) ?? null,
      mixLotNo: (r.mix_lot_no as string) ?? null,
      warehouseId: r.warehouse_id as string,
      batchQty: String(r.batch_qty),
      actualViscosity: r.actual_viscosity === null ? null : String(r.actual_viscosity),
      actualGelTime: r.actual_gel_time === null ? null : String(r.actual_gel_time),
      actualSolidContent:
        r.actual_solid_content === null ? null : String(r.actual_solid_content),
      ambientTemp: r.ambient_temp === null ? null : String(r.ambient_temp),
      ambientHumidity: r.ambient_humidity === null ? null : String(r.ambient_humidity),
      status: r.status as string,
      createdAt: String(r.created_at),
    };
  }

  async listMixBatches(): Promise<MixBatch[]> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM mix_batches ORDER BY created_at DESC`,
    );
    const out: MixBatch[] = [];
    for (const row of rows) {
      const full = await this.db.query<Record<string, unknown>>(
        `SELECT mb.*, r.recipe_no, l.lot_no AS mix_lot_no
         FROM mix_batches mb JOIN recipes r ON r.id = mb.recipe_id
         LEFT JOIN lots l ON l.id = mb.mix_lot_id WHERE mb.id = $1`,
        [row.id],
      );
      const r = full[0];
      out.push({
        id: row.id,
        recipeId: r.recipe_id as string,
        recipeNo: (r.recipe_no as string) ?? null,
        workOrderId: (r.work_order_id as string) ?? null,
        mixLotId: (r.mix_lot_id as string) ?? null,
        mixLotNo: (r.mix_lot_no as string) ?? null,
        warehouseId: r.warehouse_id as string,
        batchQty: String(r.batch_qty),
        actualViscosity: r.actual_viscosity === null ? null : String(r.actual_viscosity),
        actualGelTime: r.actual_gel_time === null ? null : String(r.actual_gel_time),
        actualSolidContent:
          r.actual_solid_content === null ? null : String(r.actual_solid_content),
        ambientTemp: r.ambient_temp === null ? null : String(r.ambient_temp),
        ambientHumidity:
          r.ambient_humidity === null ? null : String(r.ambient_humidity),
        status: r.status as string,
        createdAt: String(r.created_at),
      });
    }
    return out;
  }

  // ---------- Process records / shift reports / genealogy ----------

  async createProcessRecord(
    input: CreateProcessRecordRequest,
    userId: string | null,
  ): Promise<ProcessRecord> {
    const id = randomUUID();
    await this.db.query(
      `INSERT INTO process_records (id, work_order_id, operation_id,
         operation_code, equipment_id, shift_code, input_lot_id, output_lot_id,
         params, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        id,
        input.workOrderId,
        input.operationId ?? null,
        input.operationCode ?? null,
        input.equipmentId ?? null,
        input.shiftCode ?? null,
        input.inputLotId ?? null,
        input.outputLotId ?? null,
        JSON.stringify(input.params ?? {}),
        userId,
      ],
    );
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM process_records WHERE id = $1`,
      [id],
    );
    const r = rows[0];
    return {
      id,
      workOrderId: r.work_order_id as string,
      operationId: (r.operation_id as string) ?? null,
      operationCode: (r.operation_code as string) ?? null,
      equipmentId: (r.equipment_id as string) ?? null,
      shiftCode: (r.shift_code as string) ?? null,
      inputLotId: (r.input_lot_id as string) ?? null,
      outputLotId: (r.output_lot_id as string) ?? null,
      params: (r.params as Record<string, unknown>) ?? {},
      createdAt: String(r.created_at),
    };
  }

  async listProcessRecords(workOrderId: string): Promise<ProcessRecord[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM process_records WHERE work_order_id = $1 ORDER BY created_at`,
      [workOrderId],
    );
    return rows.map((r) => ({
      id: r.id as string,
      workOrderId: r.work_order_id as string,
      operationId: (r.operation_id as string) ?? null,
      operationCode: (r.operation_code as string) ?? null,
      equipmentId: (r.equipment_id as string) ?? null,
      shiftCode: (r.shift_code as string) ?? null,
      inputLotId: (r.input_lot_id as string) ?? null,
      outputLotId: (r.output_lot_id as string) ?? null,
      params: (r.params as Record<string, unknown>) ?? {},
      createdAt: String(r.created_at),
    }));
  }

  async createShiftReport(
    input: CreateShiftReportRequest,
    userId: string | null,
  ): Promise<{ id: string }> {
    const id = randomUUID();
    await this.db.transaction(async (client) => {
      await cq(client, 
        `INSERT INTO shift_reports (id, work_order_id, operation_id, shift_date,
           shift_code, good_qty, scrap_qty, scrap_reason, downtime_minutes,
           downtime_reason, created_by)
         VALUES ($1,$2,$3,COALESCE($4, CURRENT_DATE),$5,$6,$7,$8,$9,$10,$11)`,
        [
          id,
          input.workOrderId,
          input.operationId ?? null,
          input.shiftDate ?? null,
          input.shiftCode ?? null,
          input.goodQty ?? null,
          input.scrapQty ?? null,
          input.scrapReason ?? null,
          input.downtimeMinutes ?? null,
          input.downtimeReason ?? null,
          userId,
        ],
      );
      if (input.scrapQty) {
        await cq(client, 
          `UPDATE work_orders SET scrap_qty = scrap_qty + $2, updated_at = now()
           WHERE id = $1`,
          [input.workOrderId, input.scrapQty],
        );
      }
    });
    return { id };
  }

  async genealogyOf(outputLotId: string): Promise<GenealogyEntry[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT g.*, lo.lot_no AS output_no, li.lot_no AS input_no, w.mo_no
       FROM lot_genealogy g
       JOIN lots lo ON lo.id = g.output_lot_id
       JOIN lots li ON li.id = g.input_lot_id
       LEFT JOIN work_orders w ON w.id = g.work_order_id
       WHERE g.output_lot_id = $1 ORDER BY g.created_at`,
      [outputLotId],
    );
    return rows.map((r) => ({
      outputLotId: r.output_lot_id as string,
      outputLotNo: (r.output_no as string) ?? null,
      inputLotId: r.input_lot_id as string,
      inputLotNo: (r.input_no as string) ?? null,
      workOrderId: (r.work_order_id as string) ?? null,
      moNo: (r.mo_no as string) ?? null,
      qtyConsumed: String(r.qty_consumed),
    }));
  }

  async whereUsed(inputLotId: string): Promise<GenealogyEntry[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT g.*, lo.lot_no AS output_no, li.lot_no AS input_no, w.mo_no
       FROM lot_genealogy g
       JOIN lots lo ON lo.id = g.output_lot_id
       JOIN lots li ON li.id = g.input_lot_id
       LEFT JOIN work_orders w ON w.id = g.work_order_id
       WHERE g.input_lot_id = $1 ORDER BY g.created_at`,
      [inputLotId],
    );
    return rows.map((r) => ({
      outputLotId: r.output_lot_id as string,
      outputLotNo: (r.output_no as string) ?? null,
      inputLotId: r.input_lot_id as string,
      inputLotNo: (r.input_no as string) ?? null,
      workOrderId: (r.work_order_id as string) ?? null,
      moNo: (r.mo_no as string) ?? null,
      qtyConsumed: String(r.qty_consumed),
    }));
  }
}
