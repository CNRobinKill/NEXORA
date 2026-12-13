import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { promises as fs } from 'fs';
import * as path from 'path';
import {
  createLocationRequestSchema,
  createPlantRequestSchema,
  paginated,
  paginationQuerySchema,
  updateLocationRequestSchema,
  updatePlantRequestSchema,
  uploadAttachmentRequestSchema,
  type Attachment,
  type CreateLocationRequest,
  type CreatePlantRequest,
  type NumberingRule,
  type Paginated,
  type PaginationQuery,
  type Plant,
  type StockLocation,
  type UpdateLocationRequest,
  type UpdatePlantRequest,
  type UploadAttachmentRequest,
} from '@nexora/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';

interface PlantRow {
  id: string;
  plant_code: string;
  name: string;
  address: string | null;
  status: Plant['status'];
  created_at: Date | string;
  [key: string]: unknown;
}

interface LocationRow {
  id: string;
  location_code: string;
  warehouse_id: string;
  warehouse_name: string | null;
  plant_id: string | null;
  zone: string | null;
  name: string | null;
  status: StockLocation['status'];
  created_at: Date | string;
  [key: string]: unknown;
}

interface AttachmentRow {
  id: string;
  file_name: string;
  file_path: string;
  file_size: number;
  mime_type: string | null;
  biz_type: string;
  biz_id: string | null;
  uploaded_by: string | null;
  created_at: Date | string;
  [key: string]: unknown;
}

const toPlant = (r: PlantRow): Plant => ({
  id: r.id,
  plantCode: r.plant_code,
  name: r.name,
  address: r.address,
  status: r.status,
  createdAt: new Date(r.created_at).toISOString(),
});

const toLocation = (r: LocationRow): StockLocation => ({
  id: r.id,
  locationCode: r.location_code,
  warehouseId: r.warehouse_id,
  warehouseName: r.warehouse_name,
  plantId: r.plant_id,
  zone: r.zone,
  name: r.name,
  status: r.status,
  createdAt: new Date(r.created_at).toISOString(),
});

const toAttachment = (r: AttachmentRow): Attachment => ({
  id: r.id,
  fileName: r.file_name,
  fileSize: r.file_size,
  mimeType: r.mime_type,
  bizType: r.biz_type,
  bizId: r.biz_id,
  uploadedBy: r.uploaded_by,
  createdAt: new Date(r.created_at).toISOString(),
});

@Injectable()
export class FoundationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  // ----- plants -----

  async listPlants(query: PaginationQuery): Promise<Paginated<Plant>> {
    const parsed = paginationQuerySchema.parse(query);
    const rows = await this.db.query<PlantRow>(
      `SELECT * FROM plants WHERE deleted_at IS NULL ORDER BY plant_code
       LIMIT $1 OFFSET $2`,
      [parsed.pageSize, (parsed.page - 1) * parsed.pageSize],
    );
    const total = await this.db.queryOne<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM plants WHERE deleted_at IS NULL',
    );
    return paginated(rows.map(toPlant), Number(total?.count ?? 0), parsed.page, parsed.pageSize);
  }

  async createPlant(body: CreatePlantRequest, actorId: string): Promise<Plant> {
    const input = createPlantRequestSchema.parse(body);
    const dup = await this.db.queryOne('SELECT id FROM plants WHERE plant_code = $1', [
      input.plantCode,
    ]);
    if (dup) throw new BadRequestException(`工厂代码 ${input.plantCode} 已存在`);
    const row = await this.db.queryOne<PlantRow>(
      `INSERT INTO plants (plant_code, name, address, created_by)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [input.plantCode, input.name, input.address ?? null, actorId],
    );
    await this.audit.record({ actorId, actorType: 'user', action: 'plant.create', entity: 'plant', entityId: row!.id, before: null, after: row });
    return toPlant(row!);
  }

  async updatePlant(id: string, body: UpdatePlantRequest, actorId: string): Promise<Plant> {
    const input = updatePlantRequestSchema.parse(body);
    const before = await this.db.queryOne<PlantRow>(
      'SELECT * FROM plants WHERE id = $1 AND deleted_at IS NULL',
      [id],
    );
    if (!before) throw new NotFoundException('工厂不存在');
    const row = await this.db.queryOne<PlantRow>(
      `UPDATE plants SET plant_code = COALESCE($2, plant_code), name = COALESCE($3, name),
         address = COALESCE($4, address), status = COALESCE($5, status), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, input.plantCode ?? null, input.name ?? null, input.address ?? null, input.status ?? null],
    );
    await this.audit.record({ actorId, actorType: 'user', action: 'plant.update', entity: 'plant', entityId: id, before, after: row });
    return toPlant(row!);
  }

  // ----- locations -----

  async listLocations(query: PaginationQuery): Promise<Paginated<StockLocation>> {
    const parsed = paginationQuerySchema.parse(query);
    const rows = await this.db.query<LocationRow>(
      `SELECT l.*, w.name AS warehouse_name FROM locations l
       JOIN delivery_warehouses w ON w.id = l.warehouse_id
       WHERE l.deleted_at IS NULL ORDER BY w.name, l.location_code
       LIMIT $1 OFFSET $2`,
      [parsed.pageSize, (parsed.page - 1) * parsed.pageSize],
    );
    const total = await this.db.queryOne<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM locations WHERE deleted_at IS NULL',
    );
    return paginated(rows.map(toLocation), Number(total?.count ?? 0), parsed.page, parsed.pageSize);
  }

  async createLocation(body: CreateLocationRequest, actorId: string): Promise<StockLocation> {
    const input = createLocationRequestSchema.parse(body);
    const row = await this.db.queryOne<LocationRow>(
      `INSERT INTO locations (location_code, warehouse_id, plant_id, zone, name, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *, (SELECT name FROM delivery_warehouses WHERE id = locations.warehouse_id) AS warehouse_name`,
      [
        input.locationCode,
        input.warehouseId,
        input.plantId ?? null,
        input.zone ?? null,
        input.name ?? null,
        actorId,
      ],
    );
    if (!row) throw new BadRequestException('库位创建失败（仓库内代码可能重复）');
    await this.audit.record({ actorId, actorType: 'user', action: 'location.create', entity: 'location', entityId: row.id, before: null, after: row });
    return toLocation(row);
  }

  async updateLocation(
    id: string,
    body: UpdateLocationRequest,
    actorId: string,
  ): Promise<StockLocation> {
    const input = updateLocationRequestSchema.parse(body);
    const before = await this.db.queryOne<LocationRow>(
      `SELECT l.*, w.name AS warehouse_name FROM locations l
       JOIN delivery_warehouses w ON w.id = l.warehouse_id
       WHERE l.id = $1 AND l.deleted_at IS NULL`,
      [id],
    );
    if (!before) throw new NotFoundException('库位不存在');
    const row = await this.db.queryOne<LocationRow>(
      `UPDATE locations SET location_code = COALESCE($2, location_code),
         warehouse_id = COALESCE($3, warehouse_id), plant_id = COALESCE($4, plant_id),
         zone = COALESCE($5, zone), name = COALESCE($6, name),
         status = COALESCE($7, status), updated_at = now()
       WHERE id = $1
       RETURNING *, (SELECT name FROM delivery_warehouses WHERE id = locations.warehouse_id) AS warehouse_name`,
      [
        id,
        input.locationCode ?? null,
        input.warehouseId ?? null,
        input.plantId ?? null,
        input.zone ?? null,
        input.name ?? null,
        input.status ?? null,
      ],
    );
    await this.audit.record({ actorId, actorType: 'user', action: 'location.update', entity: 'location', entityId: id, before, after: row });
    return toLocation(row!);
  }

  // ----- numbering rules -----

  async listNumberingRules(): Promise<NumberingRule[]> {
    const rows = await this.db.query<{
      doc_type: string;
      prefix: string;
      seq_length: number;
      description: string | null;
    }>('SELECT * FROM numbering_rules ORDER BY doc_type');
    return rows.map((r) => ({
      docType: r.doc_type,
      prefix: r.prefix,
      seqLength: r.seq_length,
      description: r.description,
    }));
  }

  // ----- attachments -----

  private uploadsDir(): string {
    return process.env.ATTACHMENTS_DIR ?? path.join(process.cwd(), 'uploads');
  }

  async uploadAttachment(body: UploadAttachmentRequest, actorId: string): Promise<Attachment> {
    const input = uploadAttachmentRequestSchema.parse(body);
    const buffer = Buffer.from(input.contentBase64, 'base64');
    if (buffer.length === 0) throw new BadRequestException('附件内容为空');
    if (buffer.length > 20 * 1024 * 1024) throw new BadRequestException('附件超过 20MB 上限');
    await fs.mkdir(this.uploadsDir(), { recursive: true });
    const safeName = input.fileName.replace(/[\\/:*?"<>|]/g, '_');
    const stored = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;
    const fullPath = path.join(this.uploadsDir(), stored);
    await fs.writeFile(fullPath, buffer);
    const row = await this.db.queryOne<AttachmentRow>(
      `INSERT INTO attachments (file_name, file_path, file_size, mime_type, biz_type, biz_id, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [input.fileName, stored, buffer.length, input.mimeType ?? null, input.bizType, input.bizId ?? null, actorId],
    );
    await this.audit.record({
      actorId, actorType: 'user', action: 'attachment.upload', entity: 'attachment',
      entityId: row!.id, before: null,
      after: { fileName: input.fileName, bizType: input.bizType, bizId: input.bizId ?? null },
    });
    return toAttachment(row!);
  }

  async listAttachments(bizType: string, bizId?: string): Promise<Attachment[]> {
    const rows = bizId
      ? await this.db.query<AttachmentRow>(
          `SELECT * FROM attachments WHERE biz_type = $1 AND biz_id = $2 AND deleted_at IS NULL
           ORDER BY created_at`,
          [bizType, bizId],
        )
      : await this.db.query<AttachmentRow>(
          `SELECT * FROM attachments WHERE biz_type = $1 AND deleted_at IS NULL
           ORDER BY created_at DESC LIMIT 200`,
          [bizType],
        );
    return rows.map(toAttachment);
  }

  async downloadAttachment(id: string): Promise<{ fileName: string; buffer: Buffer }> {
    const row = await this.db.queryOne<AttachmentRow>(
      'SELECT * FROM attachments WHERE id = $1 AND deleted_at IS NULL',
      [id],
    );
    if (!row) throw new NotFoundException('附件不存在');
    const buffer = await fs.readFile(path.join(this.uploadsDir(), row.file_path));
    return { fileName: row.file_name, buffer };
  }
}
