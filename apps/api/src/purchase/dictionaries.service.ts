import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  createDictionaryOptionRequestSchema,
  normalizeOptionName,
  paginated,
  paginationQuerySchema,
  updateDictionaryOptionRequestSchema,
  updateOptionTypeRequestSchema,
  type CreateDictionaryOptionRequest,
  type CreateDictionaryOptionResult,
  type DictionaryOption,
  type DictionaryOptionCheckResult,
  type OptionType,
  type Paginated,
  type PaginationQuery,
  type UpdateDictionaryOptionRequest,
  type UpdateOptionTypeRequest,
} from '@nexora/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';

interface DictionaryTypeRow {
  code: string;
  name: string;
  allow_inline_create: boolean;
  create_permission: string | null;
  [key: string]: unknown;
}

interface DictionaryOptionRow {
  id: string;
  type_code: string;
  code: string | null;
  label: string;
  sort_order: number;
  status: 'enabled' | 'disabled';
  remarks: string | null;
  created_from: string;
  created_at: Date | string;
  [key: string]: unknown;
}

const OPTION_COLUMNS = `id, type_code, code, label, sort_order, status, remarks,
  created_from, created_at`;

function toOption(row: DictionaryOptionRow): DictionaryOption {
  return {
    id: row.id,
    typeCode: row.type_code,
    code: row.code,
    label: row.label,
    sortOrder: row.sort_order,
    status: row.status,
    remarks: row.remarks,
    createdFrom: row.created_from,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

/**
 * Generic dictionaries + option-category settings (design 2026-12-04 §2).
 * The category's own create/update permission codes (stored on the type)
 * are enforced here per request — a route-level guard cannot know which
 * category a call targets. Every write is audit-logged.
 */
@Injectable()
export class DictionariesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async listTypes(): Promise<OptionType[]> {
    const dictRows = await this.db.query<DictionaryTypeRow>(
      `SELECT code, name, allow_inline_create, create_permission FROM dictionary_types
       WHERE deleted_at IS NULL ORDER BY sort_order, code`,
    );
    const archiveRows = await this.db.query<DictionaryTypeRow>(
      `SELECT code, name, allow_inline_create, create_permission FROM archive_type_settings
       WHERE deleted_at IS NULL ORDER BY sort_order, code`,
    );
    return [
      ...dictRows.map(
        (row): OptionType => ({
          code: row.code,
          name: row.name,
          kind: 'dictionary',
          allowInlineCreate: row.allow_inline_create,
          createPermission: row.create_permission,
        }),
      ),
      ...archiveRows.map(
        (row): OptionType => ({
          code: row.code,
          name: row.name,
          kind: 'archive',
          allowInlineCreate: row.allow_inline_create,
          createPermission: row.create_permission,
        }),
      ),
    ];
  }

  async updateType(
    code: string,
    input: UpdateOptionTypeRequest,
    actorId: string,
  ): Promise<OptionType> {
    const parsed = updateOptionTypeRequestSchema.parse(input);
    const dict = await this.db.queryOne<DictionaryTypeRow>(
      `UPDATE dictionary_types SET allow_inline_create = $2, updated_at = now()
       WHERE code = $1 AND deleted_at IS NULL
       RETURNING code, name, allow_inline_create, create_permission`,
      [code, parsed.allowInlineCreate],
    );
    let updated: OptionType | null = dict
      ? {
          code: dict.code,
          name: dict.name,
          kind: 'dictionary',
          allowInlineCreate: dict.allow_inline_create,
          createPermission: dict.create_permission,
        }
      : null;
    if (!updated) {
      const archive = await this.db.queryOne<DictionaryTypeRow>(
        `UPDATE archive_type_settings SET allow_inline_create = $2, updated_at = now()
         WHERE code = $1 AND deleted_at IS NULL
         RETURNING code, name, allow_inline_create, create_permission`,
        [code, parsed.allowInlineCreate],
      );
      if (archive) {
        updated = {
          code: archive.code,
          name: archive.name,
          kind: 'archive',
          allowInlineCreate: archive.allow_inline_create,
          createPermission: archive.create_permission,
        };
      }
    }
    if (!updated) throw new NotFoundException(`option type not found: ${code}`);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: 'dictionary:update',
      entity: 'option_type',
      entityId: code,
      before: null,
      after: updated,
    });
    return updated;
  }

  private async getType(typeCode: string): Promise<DictionaryTypeRow> {
    const row = await this.db.queryOne<DictionaryTypeRow>(
      `SELECT code, name, allow_inline_create, create_permission FROM dictionary_types
       WHERE code = $1 AND deleted_at IS NULL`,
      [typeCode],
    );
    if (!row) throw new NotFoundException(`dictionary type not found: ${typeCode}`);
    return row;
  }

  /** The category's update code is its create code with the action swapped. */
  private requirePermission(type: DictionaryTypeRow, action: 'create' | 'update', owned: string[]): void {
    const createCode = type.create_permission;
    if (!createCode) {
      // Deny by default: a category without a configured create permission
      // must not silently allow every logged-in user to create options.
      throw new ForbiddenException(
        `「${type.name}」类别未配置新建权限，暂不允许直接新增选项，请联系维护人`,
      );
    }
    const needed =
      action === 'create' ? createCode : createCode.replace(/:create$/, ':update');
    if (!owned.includes(needed)) {
      throw new ForbiddenException(
        `你没有新建/修改「${type.name}」选项的权限（需要 ${needed}），请联系维护人或选择已有选项`,
      );
    }
  }

  async listOptions(typeCode: string, query: PaginationQuery): Promise<Paginated<DictionaryOption>> {
    await this.getType(typeCode);
    const parsed = paginationQuerySchema.parse(query);
    const where: string[] = ['type_code = $1', 'deleted_at IS NULL'];
    const params: unknown[] = [typeCode];
    if (parsed.keyword) {
      params.push(`%${parsed.keyword}%`);
      where.push(`label ILIKE $${params.length}`);
    }
    if (parsed.status) {
      params.push(parsed.status);
      where.push(`status = $${params.length}`);
    }
    const whereSql = where.join(' AND ');
    const totalRow = await this.db.queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM dictionary_options WHERE ${whereSql}`,
      params,
    );
    const offset = (parsed.page - 1) * parsed.pageSize;
    const rows = await this.db.query<DictionaryOptionRow>(
      `SELECT ${OPTION_COLUMNS} FROM dictionary_options WHERE ${whereSql}
       ORDER BY sort_order, created_at LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, offset],
    );
    return paginated(rows.map(toOption), Number(totalRow?.count ?? 0), parsed.page, parsed.pageSize);
  }

  /**
   * Pre-creation duplicate check for the confirm dialog: the exact
   * normalized hit (auto-select it instead of creating) plus near matches
   * (substring / shared first character) to show before the user confirms.
   */
  async checkOption(typeCode: string, label: string): Promise<DictionaryOptionCheckResult> {
    await this.getType(typeCode);
    const normalized = normalizeOptionName(label ?? '');
    if (!normalized) return { exact: null, similar: [] };
    const exact = await this.db.queryOne<DictionaryOptionRow>(
      `SELECT ${OPTION_COLUMNS} FROM dictionary_options
       WHERE type_code = $1 AND normalized_label = $2 AND deleted_at IS NULL`,
      [typeCode, normalized],
    );
    const rows = await this.db.query<DictionaryOptionRow>(
      `SELECT ${OPTION_COLUMNS} FROM dictionary_options
       WHERE type_code = $1 AND deleted_at IS NULL AND status = 'enabled'
         AND normalized_label <> $2
         AND (normalized_label ILIKE $3 OR normalized_label ILIKE $4)
       ORDER BY sort_order, created_at LIMIT 5`,
      [typeCode, normalized, `%${normalized}%`, `${normalized.slice(0, 1)}%`],
    );
    return {
      exact: exact ? toOption(exact) : null,
      similar: rows.map(toOption),
    };
  }

  async createOption(
    typeCode: string,
    input: CreateDictionaryOptionRequest,
    actorId: string,
    actorPermissions: string[],
  ): Promise<CreateDictionaryOptionResult> {
    const type = await this.getType(typeCode);
    this.requirePermission(type, 'create', actorPermissions);
    const parsed = createDictionaryOptionRequestSchema.parse(input);
    const normalized = normalizeOptionName(parsed.label);
    if (!normalized) throw new BadRequestException('option label is required');
    const existing = await this.db.queryOne<DictionaryOptionRow>(
      `SELECT ${OPTION_COLUMNS} FROM dictionary_options
       WHERE type_code = $1 AND normalized_label = $2 AND deleted_at IS NULL`,
      [typeCode, normalized],
    );
    if (existing) {
      if (existing.status === 'disabled') {
        throw new BadRequestException(`选项「${existing.label}」已存在但已停用，请在维护界面启用或换个名称`);
      }
      return { option: toOption(existing), alreadyExists: true };
    }
    const row = await this.db.queryOne<DictionaryOptionRow>(
      `INSERT INTO dictionary_options (type_code, code, label, normalized_label, sort_order, remarks, created_from, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${OPTION_COLUMNS}`,
      [
        typeCode,
        parsed.code ?? null,
        parsed.label,
        normalized,
        parsed.sortOrder ?? 100,
        parsed.remarks ?? null,
        parsed.createdFrom,
        actorId,
      ],
    );
    if (!row) throw new BadRequestException('dictionary option creation failed');
    const option = toOption(row);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: type.create_permission ?? 'dictionary:create',
      entity: 'dictionary_option',
      entityId: option.id,
      before: null,
      after: { ...option, via: parsed.createdFrom },
    });
    return { option, alreadyExists: false };
  }

  async updateOption(
    typeCode: string,
    id: string,
    input: UpdateDictionaryOptionRequest,
    actorId: string,
    actorPermissions: string[],
  ): Promise<DictionaryOption> {
    const type = await this.getType(typeCode);
    this.requirePermission(type, 'update', actorPermissions);
    const parsed = updateDictionaryOptionRequestSchema.parse(input);
    const before = await this.db.queryOne<DictionaryOptionRow>(
      `SELECT ${OPTION_COLUMNS} FROM dictionary_options
       WHERE id = $1 AND type_code = $2 AND deleted_at IS NULL`,
      [id, typeCode],
    );
    if (!before) throw new NotFoundException(`dictionary option not found: ${id}`);
    let normalized: string | null = null;
    if (parsed.label !== undefined) {
      normalized = normalizeOptionName(parsed.label);
      const clash = await this.db.queryOne(
        `SELECT id FROM dictionary_options
         WHERE type_code = $1 AND normalized_label = $2 AND id <> $3 AND deleted_at IS NULL`,
        [typeCode, normalized, id],
      );
      if (clash) throw new BadRequestException(`选项「${parsed.label}」已存在`);
    }
    const row = await this.db.queryOne<DictionaryOptionRow>(
      `UPDATE dictionary_options SET
         label = COALESCE($3, label),
         normalized_label = COALESCE($4, normalized_label),
         code = CASE WHEN $5 THEN $6 ELSE code END,
         sort_order = COALESCE($7, sort_order),
         remarks = CASE WHEN $8 THEN $9 ELSE remarks END,
         status = COALESCE($10, status),
         updated_at = now()
       WHERE id = $1 AND type_code = $2
       RETURNING ${OPTION_COLUMNS}`,
      [
        id,
        typeCode,
        parsed.label ?? null,
        normalized,
        parsed.code !== undefined,
        parsed.code ?? null,
        parsed.sortOrder ?? null,
        parsed.remarks !== undefined,
        parsed.remarks ?? null,
        parsed.status ?? null,
      ],
    );
    if (!row) throw new NotFoundException(`dictionary option not found: ${id}`);
    const option = toOption(row);
    await this.audit.record({
      actorId,
      actorType: 'user',
      action: (type.create_permission ?? 'dictionary:create').replace(/:create$/, ':update'),
      entity: 'dictionary_option',
      entityId: option.id,
      before: toOption(before),
      after: option,
    });
    return option;
  }
}
