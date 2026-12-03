import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { hash, Algorithm } from '@node-rs/argon2';
import {
  createRoleRequestSchema,
  createUserRequestSchema,
  paginationQuerySchema,
  updateRolePermissionsRequestSchema,
  updateUserRequestSchema,
  PERMISSIONS,
  type CreateRoleRequest,
  type CreateUserRequest,
  type Paginated,
  type PaginationQuery,
  type PermissionView,
  type RoleView,
  type UpdateRolePermissionsRequest,
  type UpdateUserRequest,
  type UserView,
} from '@nexora/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';
import { UsersService } from './users.service';
import type { AuthUser } from './auth.types';

interface UserListRow {
  id: string;
  username: string;
  display_name: string;
  status: 'enabled' | 'disabled';
  must_change_password: boolean;
  created_at: Date;
  roles: string[] | null;
  permissions: string[] | null;
  [key: string]: unknown;
}

/**
 * RBAC administration (module 1): users, roles and permission assignment.
 * Every write is a service method with zod-validated input and an audit_logs
 * entry (design §8). Assignment is configuration: changing who holds which
 * permission never requires a code change (step-1 flow draft v3).
 */
@Injectable()
export class RbacService {
  constructor(
    private readonly db: DatabaseService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
  ) {}

  async listPermissions(): Promise<PermissionView[]> {
    const rows = await this.db.query<{ code: string; name: string; module: string }>(
      'SELECT code, name, module FROM permissions WHERE deleted_at IS NULL ORDER BY module, code',
    );
    return rows.map((r) => ({ code: r.code, name: r.name, module: r.module }));
  }

  async listRoles(): Promise<RoleView[]> {
    const rows = await this.db.query<{
      id: string;
      code: string;
      name: string;
      description: string | null;
      permissions: string[] | null;
    }>(
      `SELECT r.id, r.code, r.name, r.description,
              COALESCE(array_agg(p.code ORDER BY p.code) FILTER (WHERE p.id IS NOT NULL), '{}') AS permissions
       FROM roles r
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
       LEFT JOIN permissions p ON p.id = rp.permission_id AND p.deleted_at IS NULL
       WHERE r.deleted_at IS NULL
       GROUP BY r.id ORDER BY r.code`,
    );
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      permissions: r.permissions ?? [],
    }));
  }

  async createRole(actor: AuthUser, input: CreateRoleRequest): Promise<RoleView> {
    const parsed = createRoleRequestSchema.parse(input);
    const existing = await this.db.queryOne('SELECT id FROM roles WHERE code = $1', [parsed.code]);
    if (existing) throw new ConflictException(`role code already exists: ${parsed.code}`);
    const permissionIds = await this.resolvePermissionIds(parsed.permissionCodes);
    const role = await this.db.transaction(async (client) => {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO roles (code, name, description, created_by) VALUES ($1, $2, $3, $4) RETURNING id`,
        [parsed.code, parsed.name, parsed.description ?? null, actor.id],
      );
      const roleId = inserted.rows[0]!.id;
      for (const permissionId of permissionIds) {
        await client.query(
          'INSERT INTO role_permissions (role_id, permission_id, created_by) VALUES ($1, $2, $3)',
          [roleId, permissionId, actor.id],
        );
      }
      return roleId;
    });
    const view = (await this.listRoles()).find((r) => r.id === role);
    if (!view) throw new NotFoundException('role not found after creation');
    await this.audit.record({
      actorId: actor.id,
      actorType: 'user',
      action: PERMISSIONS.ROLE_CREATE,
      entity: 'role',
      entityId: view.id,
      before: null,
      after: view,
    });
    return view;
  }

  async updateRolePermissions(
    actor: AuthUser,
    roleId: string,
    input: UpdateRolePermissionsRequest,
  ): Promise<RoleView> {
    const parsed = updateRolePermissionsRequestSchema.parse(input);
    const before = (await this.listRoles()).find((r) => r.id === roleId);
    if (!before) throw new NotFoundException('role not found');
    const permissionIds = await this.resolvePermissionIds(parsed.permissionCodes);
    await this.db.transaction(async (client) => {
      await client.query('DELETE FROM role_permissions WHERE role_id = $1', [roleId]);
      for (const permissionId of permissionIds) {
        await client.query(
          'INSERT INTO role_permissions (role_id, permission_id, created_by) VALUES ($1, $2, $3)',
          [roleId, permissionId, actor.id],
        );
      }
      await client.query('UPDATE roles SET updated_at = now() WHERE id = $1', [roleId]);
    });
    const after = (await this.listRoles()).find((r) => r.id === roleId);
    if (!after) throw new NotFoundException('role not found after update');
    await this.audit.record({
      actorId: actor.id,
      actorType: 'user',
      action: PERMISSIONS.ROLE_UPDATE,
      entity: 'role',
      entityId: roleId,
      before,
      after,
    });
    return after;
  }

  async listUsers(query: PaginationQuery): Promise<Paginated<UserView>> {
    const parsed = paginationQuerySchema.parse(query);
    const where: string[] = ['u.deleted_at IS NULL'];
    const params: unknown[] = [];
    if (parsed.keyword) {
      params.push(`%${parsed.keyword}%`);
      where.push(`(u.username ILIKE $${params.length} OR u.display_name ILIKE $${params.length})`);
    }
    if (parsed.status) {
      params.push(parsed.status);
      where.push(`u.status = $${params.length}`);
    }
    const whereSql = where.join(' AND ');
    const totalRow = await this.db.queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM users u WHERE ${whereSql}`,
      params,
    );
    const offset = (parsed.page - 1) * parsed.pageSize;
    const rows = await this.db.query<UserListRow>(
      `SELECT u.id, u.username, u.display_name, u.status, u.must_change_password, u.created_at,
              COALESCE(array_agg(DISTINCT r.code) FILTER (WHERE r.id IS NOT NULL), '{}') AS roles,
              COALESCE(array_agg(DISTINCT p.code) FILTER (WHERE p.id IS NOT NULL), '{}') AS permissions
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id AND r.deleted_at IS NULL
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
       LEFT JOIN permissions p ON p.id = rp.permission_id AND p.deleted_at IS NULL
       WHERE ${whereSql}
       GROUP BY u.id ORDER BY u.created_at
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parsed.pageSize, offset],
    );
    return {
      list: rows.map((r) => ({
        id: r.id,
        username: r.username,
        displayName: r.display_name,
        status: r.status,
        mustChangePassword: r.must_change_password,
        roles: r.roles ?? [],
        permissions: r.permissions ?? [],
        createdAt: new Date(r.created_at).toISOString(),
      })),
      total: Number(totalRow?.count ?? 0),
      page: parsed.page,
      pageSize: parsed.pageSize,
    };
  }

  async createUser(actor: AuthUser, input: CreateUserRequest): Promise<UserView> {
    const parsed = createUserRequestSchema.parse(input);
    const existing = await this.users.findByUsername(parsed.username);
    if (existing) throw new ConflictException(`username already exists: ${parsed.username}`);
    const roleIds = await this.resolveRoleIds(parsed.roleCodes);
    const passwordHash = await hash(parsed.password, { algorithm: Algorithm.Argon2id });
    const userId = await this.db.transaction(async (client) => {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO users (username, password_hash, display_name, status, must_change_password, created_by)
         VALUES ($1, $2, $3, 'enabled', true, $4) RETURNING id`,
        [parsed.username, passwordHash, parsed.displayName, actor.id],
      );
      const id = inserted.rows[0]!.id;
      for (const roleId of roleIds) {
        await client.query(
          'INSERT INTO user_roles (user_id, role_id, created_by) VALUES ($1, $2, $3)',
          [id, roleId, actor.id],
        );
      }
      return id;
    });
    const view = await this.getUserView(userId);
    await this.audit.record({
      actorId: actor.id,
      actorType: 'user',
      action: PERMISSIONS.USER_CREATE,
      entity: 'user',
      entityId: userId,
      before: null,
      after: view,
    });
    return view;
  }

  async updateUser(actor: AuthUser, userId: string, input: UpdateUserRequest): Promise<UserView> {
    const parsed = updateUserRequestSchema.parse(input);
    const before = await this.getUserView(userId).catch(() => null);
    if (!before) throw new NotFoundException('user not found');
    const roleIds =
      parsed.roleCodes === undefined ? undefined : await this.resolveRoleIds(parsed.roleCodes);
    await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE users SET
           display_name = COALESCE($1, display_name),
           status = COALESCE($2, status),
           updated_at = now()
         WHERE id = $3`,
        [parsed.displayName ?? null, parsed.status ?? null, userId],
      );
      if (roleIds !== undefined) {
        await client.query('DELETE FROM user_roles WHERE user_id = $1', [userId]);
        for (const roleId of roleIds) {
          await client.query(
            'INSERT INTO user_roles (user_id, role_id, created_by) VALUES ($1, $2, $3)',
            [userId, roleId, actor.id],
          );
        }
      }
      // Disabling a user revokes their refresh tokens immediately.
      if (parsed.status === 'disabled') {
        await client.query(
          'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
          [userId],
        );
      }
    });
    const after = await this.getUserView(userId);
    await this.audit.record({
      actorId: actor.id,
      actorType: 'user',
      action:
        parsed.status === 'disabled' ? PERMISSIONS.USER_DISABLE : PERMISSIONS.USER_UPDATE,
      entity: 'user',
      entityId: userId,
      before,
      after,
    });
    return after;
  }

  private async getUserView(userId: string): Promise<UserView> {
    const row = await this.users.findById(userId);
    if (!row) throw new NotFoundException('user not found');
    const { roles, permissions } = await this.users.loadRolesAndPermissions(userId);
    const created = await this.db.queryOne<{ created_at: Date }>(
      'SELECT created_at FROM users WHERE id = $1',
      [userId],
    );
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      status: row.status,
      mustChangePassword: row.must_change_password,
      roles,
      permissions,
      createdAt: created ? new Date(created.created_at).toISOString() : new Date().toISOString(),
    };
  }

  private async resolvePermissionIds(codes: string[]): Promise<string[]> {
    if (codes.length === 0) return [];
    const rows = await this.db.query<{ id: string; code: string }>(
      'SELECT id, code FROM permissions WHERE code = ANY($1) AND deleted_at IS NULL',
      [codes],
    );
    if (rows.length !== new Set(codes).size) {
      const found = new Set(rows.map((r) => r.code));
      const unknown = codes.filter((c) => !found.has(c));
      throw new BadRequestException(`unknown permission codes: ${unknown.join(', ')}`);
    }
    return rows.map((r) => r.id);
  }

  private async resolveRoleIds(codes: string[]): Promise<string[]> {
    if (codes.length === 0) return [];
    const rows = await this.db.query<{ id: string; code: string }>(
      'SELECT id, code FROM roles WHERE code = ANY($1) AND deleted_at IS NULL',
      [codes],
    );
    if (rows.length !== new Set(codes).size) {
      const found = new Set(rows.map((r) => r.code));
      const unknown = codes.filter((c) => !found.has(c));
      throw new BadRequestException(`unknown role codes: ${unknown.join(', ')}`);
    }
    return rows.map((r) => r.id);
  }
}
