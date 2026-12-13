import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  approvePurchaseRequisitionRequestSchema,
  createPurchaseRequisitionRequestSchema,
  paginated,
  paginationQuerySchema,
  PERMISSIONS,
  subtractQuantities,
  type ApprovePurchaseRequisitionRequest,
  type AvailablePrLine,
  type CreatePurchaseRequisitionRequest,
  type Paginated,
  type PaginationQuery,
  type PrLineStatus,
  type PurchaseRequisition,
  type PurchaseRequisitionItem,
  type PurchaseRequisitionListItem,
} from '@nexora/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';
import { MaterialsService } from './materials.service';

interface PrRow {
  id: string;
  pr_no: string;
  requester_id: string | null;
  requester_name: string | null;
  department: string | null;
  request_date: string;
  expected_date: string | null;
  purpose: string | null;
  status: PurchaseRequisition['status'];
  approver_id: string | null;
  approver_name: string | null;
  decided_at: Date | string | null;
  approval_comment: string | null;
  created_by: string | null;
  created_at: Date | string;
  [key: string]: unknown;
}

interface PrItemRow {
  id: string;
  line_no: number;
  product_id: string | null;
  product_name: string;
  spec_grade: string | null;
  manufacturer_id: string | null;
  manufacturer_name: string | null;
  quantity_requested: string;
  quantity_ordered: string;
  unit: string;
  estimated_unit_price: string | null;
  suggested_supplier_id: string | null;
  suggested_supplier_name: string | null;
  need_date: string | null;
  remarks: string | null;
  line_closed: boolean;
  material_id: string | null;
  material_code: string | null;
  material_status?: string | null;
  [key: string]: unknown;
}

interface LinkedOrderRow {
  pr_item_id: string;
  po_id: string;
  po_no: string;
  po_status: PurchaseRequisitionItem['linkedOrders'][number]['poStatus'];
  quantity: string;
  [key: string]: unknown;
}

const PR_COLUMNS = `pr.id, pr.pr_no, pr.requester_id,
  ru.display_name AS requester_name, pr.department,
  pr.request_date::text AS request_date, pr.expected_date::text AS expected_date,
  pr.purpose, pr.status, pr.approver_id, au.display_name AS approver_name,
  pr.decided_at, pr.approval_comment, pr.created_by, pr.created_at`;

const PR_FROM = `purchase_requisitions pr
  LEFT JOIN users ru ON ru.id = pr.requester_id
  LEFT JOIN users au ON au.id = pr.approver_id`;

const ITEM_COLUMNS = `id, line_no, product_id, product_name, spec_grade, manufacturer_id,
  manufacturer_name, quantity_requested::text AS quantity_requested,
  quantity_ordered::text AS quantity_ordered, unit,
  estimated_unit_price::text AS estimated_unit_price, suggested_supplier_id,
  suggested_supplier_name, need_date::text AS need_date, remarks, line_closed, material_id,
  material_code`;

function lineStatus(row: PrItemRow): PrLineStatus {
  if (row.line_closed) return 'closed';
  const ordered = Number(row.quantity_ordered);
  const requested = Number(row.quantity_requested);
  if (!(ordered > 0)) return 'not_ordered';
  if (ordered < requested) return 'partially_ordered';
  return 'fully_ordered';
}

function toItem(row: PrItemRow, linked: PurchaseRequisitionItem['linkedOrders']): PurchaseRequisitionItem {
  return {
    id: row.id,
    lineNo: row.line_no,
    productId: row.product_id,
    productName: row.product_name,
    specGrade: row.spec_grade,
    manufacturerId: row.manufacturer_id,
    manufacturerName: row.manufacturer_name,
    quantityRequested: row.quantity_requested,
    quantityOrdered: row.quantity_ordered,
    quantityRemaining: subtractQuantities(row.quantity_requested, row.quantity_ordered),
    unit: row.unit,
    estimatedUnitPrice: row.estimated_unit_price,
    suggestedSupplierId: row.suggested_supplier_id,
    suggestedSupplierName: row.suggested_supplier_name,
    needDate: row.need_date,
    remarks: row.remarks,
    lineStatus: lineStatus(row),
    linkedOrders: linked,
    materialId: row.material_id,
    materialCode: row.material_code,
    materialStatus: row.material_status ?? null,
  };
}

function toRequisition(row: PrRow, items: PurchaseRequisitionItem[]): PurchaseRequisition {
  return {
    id: row.id,
    prNo: row.pr_no,
    requesterId: row.requester_id,
    requesterName: row.requester_name,
    department: row.department,
    requestDate: row.request_date,
    expectedDate: row.expected_date,
    purpose: row.purpose,
    status: row.status,
    approverId: row.approver_id,
    approverName: row.approver_name,
    decidedAt:
      row.decided_at instanceof Date
        ? row.decided_at.toISOString()
        : row.decided_at
          ? String(row.decided_at)
          : null,
    approvalComment: row.approval_comment,
    createdBy: row.created_by,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    items,
  };
}

function todayInShanghai(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
}

/**
 * Purchase requisitions (design 2026-12-04 §1). Status machine:
 * draft → pending → approved / rejected / returned. Only approved lines
 * with remaining quantity are offered to purchase orders; the occupation
 * itself happens in PurchaseOrdersService at PO submit time.
 */
@Injectable()
export class PurchaseRequisitionsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly materials: MaterialsService,
  ) {}

  async list(query: PaginationQuery): Promise<Paginated<PurchaseRequisitionListItem>> {
    const parsed = paginationQuerySchema.parse(query);
    const where: string[] = ['pr.deleted_at IS NULL'];
    const params: unknown[] = [];
    if (parsed.keyword) {
      params.push(`%${parsed.keyword}%`);
      where.push(`(pr.pr_no ILIKE $${params.length} OR pr.purpose ILIKE $${params.length})`);
    }
    if (parsed.status) {
      params.push(parsed.status);
      where.push(`pr.status = $${params.length}`);
    }
    const whereSql = where.join(' AND ');
    const totalRow = await this.db.queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM ${PR_FROM} WHERE ${whereSql}`,
      params,
    );
    const offset = (parsed.page - 1) * parsed.pageSize;
    const rows = await this.db.query<PrRow>(
      `SELECT ${PR_COLUMNS} FROM ${PR_FROM} WHERE ${whereSql}
       ORDER BY pr.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, offset],
    );
    return paginated(
      rows.map((row) => toRequisition(row, [])),
      Number(totalRow?.count ?? 0),
      parsed.page,
      parsed.pageSize,
    );
  }

  async getById(id: string): Promise<PurchaseRequisition> {
    const row = await this.db.queryOne<PrRow>(
      `SELECT ${PR_COLUMNS} FROM ${PR_FROM} WHERE pr.id = $1 AND pr.deleted_at IS NULL`,
      [id],
    );
    if (!row) throw new NotFoundException(`purchase requisition not found: ${id}`);
    const itemRows = await this.db.query<PrItemRow>(
      `SELECT ${ITEM_COLUMNS} FROM purchase_requisition_items
       WHERE purchase_requisition_id = $1 AND deleted_at IS NULL ORDER BY line_no`,
      [id],
    );
    // Live material status (design 2026-12-14): code is a line snapshot,
    // status is read live so draft-material lines stay flagged 未启用.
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
    const linkedRows = itemRows.length
      ? await this.db.query<LinkedOrderRow>(
          `SELECT poi.source_pr_item_id AS pr_item_id, po.id AS po_id, po.po_no,
             po.status AS po_status, poi.quantity::text AS quantity
           FROM purchase_order_items poi
           JOIN purchase_orders po ON po.id = poi.purchase_order_id
           WHERE poi.source_pr_item_id = ANY($1::uuid[]) AND poi.deleted_at IS NULL
             AND po.deleted_at IS NULL
           ORDER BY po.created_at`,
          [itemRows.map((item) => item.id)],
        )
      : [];
    const linkedByItem = new Map<string, PurchaseRequisitionItem['linkedOrders']>();
    for (const linked of linkedRows) {
      const list = linkedByItem.get(linked.pr_item_id) ?? [];
      list.push({
        poId: linked.po_id,
        poNo: linked.po_no,
        poStatus: linked.po_status,
        quantity: linked.quantity,
      });
      linkedByItem.set(linked.pr_item_id, list);
    }
    return toRequisition(
      row,
      itemRows.map((item) => toItem(item, linkedByItem.get(item.id) ?? [])),
    );
  }

  private validateSubmittable(items: CreatePurchaseRequisitionRequest['items']): void {
    const problems: string[] = [];
    if (items.length === 0) problems.push('at least one requisition line is required');
    items.forEach((item, index) => {
      if (!item.productName.trim()) problems.push(`line ${index + 1}: product name is required`);
      if (!(Number(item.quantity) > 0)) problems.push(`line ${index + 1}: quantity must be > 0`);
    });
    if (problems.length > 0) throw new BadRequestException(problems.join('; '));
  }

  async create(
    input: CreatePurchaseRequisitionRequest,
    actorId: string,
    idempotencyKey?: string,
  ): Promise<PurchaseRequisition> {
    const parsed = createPurchaseRequisitionRequestSchema.parse(input);
    if (idempotencyKey) {
      const existing = await this.db.queryOne<{ id: string }>(
        `SELECT id FROM purchase_requisitions WHERE idempotency_key = $1`,
        [idempotencyKey],
      );
      if (existing) return this.getById(existing.id);
    }
    if (parsed.status === 'pending') this.validateSubmittable(parsed.items);
    const requestDate = parsed.requestDate ?? todayInShanghai();
    const datePart = requestDate.replace(/-/g, '');

    // Resolve suggested-supplier snapshots up front (names are stored on
    // the line so a later supplier rename does not rewrite the PR).
    const items = await Promise.all(
      parsed.items.map(async (item) => {
        let suggestedSupplierName: string | null = null;
        if (item.suggestedSupplierId) {
          const supplier = await this.db.queryOne<{ name: string }>(
            `SELECT name FROM suppliers WHERE id = $1 AND deleted_at IS NULL`,
            [item.suggestedSupplierId],
          );
          if (!supplier) {
            throw new BadRequestException(`supplier not found: ${item.suggestedSupplierId}`);
          }
          suggestedSupplierName = supplier.name;
        }
        let manufacturerName: string | null = item.manufacturerName ?? null;
        if (item.manufacturerId) {
          const manufacturer = await this.db.queryOne<{ name: string }>(
            `SELECT name FROM manufacturers WHERE id = $1 AND deleted_at IS NULL`,
            [item.manufacturerId],
          );
          if (!manufacturer) {
            throw new BadRequestException(`manufacturer not found: ${item.manufacturerId}`);
          }
          manufacturerName = manufacturer.name;
        }
        // Material link (design 2026-12-14): active or draft materials
        // only; the material code is snapshotted onto the line.
        let materialCode: string | null = null;
        if (item.materialId) {
          const usable = await this.materials.assertUsableForDocument(item.materialId);
          materialCode = usable.code;
        }
        return { ...item, suggestedSupplierName, manufacturerName, materialCode };
      }),
    );

    const created = await this.db.transaction(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`pr_no_${datePart}`]);
      const seqRow = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM purchase_requisitions WHERE pr_no LIKE $1`,
        [`PR-${datePart}-%`],
      );
      const prNo = `PR-${datePart}-${Number(seqRow.rows[0]?.count ?? 0) + 1}`;
      const header = await client.query<{ id: string }>(
        `INSERT INTO purchase_requisitions (
           pr_no, requester_id, department, request_date, expected_date, purpose,
           status, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [
          prNo,
          actorId,
          parsed.department ?? null,
          requestDate,
          parsed.expectedDate ?? null,
          parsed.purpose ?? null,
          parsed.status,
          idempotencyKey ?? null,
          actorId,
        ],
      );
      const prId = header.rows[0]?.id;
      if (!prId) throw new BadRequestException('purchase requisition creation failed');
      for (const [index, item] of items.entries()) {
        await client.query(
          `INSERT INTO purchase_requisition_items (
             purchase_requisition_id, line_no, product_id, product_name, spec_grade,
             manufacturer_id, manufacturer_name, quantity_requested, unit,
             estimated_unit_price, suggested_supplier_id, suggested_supplier_name,
             need_date, remarks, material_id, material_code, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
          [
            prId,
            index + 1,
            item.productId ?? null,
            item.productName,
            item.specGrade ?? null,
            item.manufacturerId ?? null,
            item.manufacturerName,
            item.quantity,
            item.unit,
            item.estimatedUnitPrice ?? null,
            item.suggestedSupplierId ?? null,
            item.suggestedSupplierName,
            item.needDate ?? parsed.expectedDate ?? null,
            item.remarks ?? null,
            item.materialId ?? null,
            item.materialCode,
            actorId,
          ],
        );
      }
      return prId;
    });

    const requisition = await this.getById(created);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: PERMISSIONS.PURCHASE_REQUISITION_CREATE,
      entity: 'purchase_requisition',
      entityId: requisition.id,
      before: null,
      after: requisition,
    });
    if (parsed.status === 'pending') {
      await this.audit.record({
        actorId,
        actorType: 'user',
        action: PERMISSIONS.PURCHASE_REQUISITION_SUBMIT,
        entity: 'purchase_requisition',
        entityId: requisition.id,
        before: null,
        after: { status: 'pending' },
      });
    }
    return requisition;
  }

  async submit(id: string, actorId: string): Promise<PurchaseRequisition> {
    const current = await this.getById(id);
    if (current.status !== 'draft' && current.status !== 'returned') {
      throw new BadRequestException(
        `only a draft or returned requisition can be submitted (current: ${current.status})`,
      );
    }
    this.validateSubmittable(
      current.items.map((item) => ({
        productName: item.productName,
        quantity: item.quantityRequested,
        unit: item.unit,
      })),
    );
    await this.db.query(
      `UPDATE purchase_requisitions SET status = 'pending', updated_at = now()
       WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    const updated = await this.getById(id);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: PERMISSIONS.PURCHASE_REQUISITION_SUBMIT,
      entity: 'purchase_requisition',
      entityId: id,
      before: { status: current.status },
      after: { status: 'pending' },
    });
    return updated;
  }

  async approve(
    id: string,
    input: ApprovePurchaseRequisitionRequest,
    actorId: string,
  ): Promise<PurchaseRequisition> {
    const parsed = approvePurchaseRequisitionRequestSchema.parse(input);
    const current = await this.getById(id);
    if (current.status !== 'pending') {
      throw new BadRequestException(
        `only a pending requisition can be decided (current: ${current.status})`,
      );
    }
    await this.db.query(
      `UPDATE purchase_requisitions
       SET status = $2, approver_id = $3, decided_at = now(), approval_comment = $4,
           updated_at = now()
       WHERE id = $1 AND deleted_at IS NULL`,
      [id, parsed.decision, actorId, parsed.comment ?? null],
    );
    const updated = await this.getById(id);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: PERMISSIONS.PURCHASE_REQUISITION_APPROVE,
      entity: 'purchase_requisition',
      entityId: id,
      before: { status: current.status },
      after: { status: parsed.decision, comment: parsed.comment ?? null },
    });
    return updated;
  }

  /** Close the remaining quantity of one approved line so POs can no longer pick it. */
  async closeRemaining(id: string, itemId: string, actorId: string): Promise<PurchaseRequisition> {
    const current = await this.getById(id);
    if (current.status !== 'approved') {
      throw new BadRequestException('only an approved requisition line can be closed');
    }
    const item = current.items.find((entry) => entry.id === itemId);
    if (!item) throw new NotFoundException(`requisition line not found: ${itemId}`);
    if (item.lineStatus === 'closed') return current;
    await this.db.query(
      `UPDATE purchase_requisition_items SET line_closed = true, updated_at = now()
       WHERE id = $1 AND deleted_at IS NULL`,
      [itemId],
    );
    const updated = await this.getById(id);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: PERMISSIONS.PURCHASE_REQUISITION_CLOSE_REMAINING,
      entity: 'purchase_requisition_item',
      entityId: itemId,
      before: { lineStatus: item.lineStatus },
      after: { lineStatus: 'closed', prNo: current.prNo },
    });
    return updated;
  }

  /**
   * Lines a purchase order may pick: approved requisitions only, line not
   * closed, remaining quantity > 0 (design §1.3). Draft/pending/rejected
   * lines never appear here.
   */
  async listAvailableLines(): Promise<AvailablePrLine[]> {
    const rows = await this.db.query<
      PrItemRow & {
        pr_id: string;
        pr_no: string;
        request_date: string;
        department: string | null;
        purpose: string | null;
      }
    >(
      `SELECT ${ITEM_COLUMNS.split(',')
        .map((raw) => {
          const col = raw.trim();
          const asMatch = col.match(/^(.*?)\s+AS\s+(.+)$/i);
          return asMatch ? `i.${asMatch[1]} AS ${asMatch[2]}` : `i.${col}`;
        })
        .join(', ')},
        mt.status AS material_status,
        pr.id AS pr_id, pr.pr_no, pr.request_date::text AS request_date,
        pr.department, pr.purpose
       FROM purchase_requisition_items i
       JOIN purchase_requisitions pr ON pr.id = i.purchase_requisition_id
       LEFT JOIN materials mt ON mt.id = i.material_id
       WHERE pr.status = 'approved' AND pr.deleted_at IS NULL
         AND i.deleted_at IS NULL AND i.line_closed = false
         AND i.quantity_ordered < i.quantity_requested
       ORDER BY pr.request_date, pr.pr_no, i.line_no`,
    );
    return rows.map((row) => ({
      prId: row.pr_id,
      prNo: row.pr_no,
      prItemId: row.id,
      requestDate: row.request_date,
      department: row.department,
      purpose: row.purpose,
      productId: row.product_id,
      productName: row.product_name,
      specGrade: row.spec_grade,
      manufacturerName: row.manufacturer_name,
      unit: row.unit,
      quantityRequested: row.quantity_requested,
      quantityOrdered: row.quantity_ordered,
      quantityRemaining: subtractQuantities(row.quantity_requested, row.quantity_ordered),
      needDate: row.need_date,
      materialId: row.material_id,
      materialCode: row.material_code,
      materialStatus: row.material_status ?? null,
    }));
  }
}
