import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import type { AuthUser } from './auth.types';

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  status: 'enabled' | 'disabled';
  must_change_password: boolean;
  password_hash: string;
  [key: string]: unknown;
}

/**
 * Loads users with their role and permission codes. Shared by the auth
 * service (login) and the guards (per-request re-check, so disabling a user
 * or changing their roles takes effect immediately, not at token expiry).
 */
@Injectable()
export class UsersService {
  constructor(private readonly db: DatabaseService) {}

  async findByUsername(username: string): Promise<UserRow | null> {
    return this.db.queryOne<UserRow>(
      `SELECT id, username, display_name, status, must_change_password, password_hash
       FROM users WHERE username = $1 AND deleted_at IS NULL`,
      [username],
    );
  }

  async findById(id: string): Promise<UserRow | null> {
    return this.db.queryOne<UserRow>(
      `SELECT id, username, display_name, status, must_change_password, password_hash
       FROM users WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
  }

  /** Role codes + the union of permission codes granted through those roles. */
  async loadRolesAndPermissions(userId: string): Promise<{ roles: string[]; permissions: string[] }> {
    const roleRows = await this.db.query<{ code: string }>(
      `SELECT r.code FROM roles r
       JOIN user_roles ur ON ur.role_id = r.id
       WHERE ur.user_id = $1 AND r.deleted_at IS NULL ORDER BY r.code`,
      [userId],
    );
    const permRows = await this.db.query<{ code: string }>(
      `SELECT DISTINCT p.code FROM permissions p
       JOIN role_permissions rp ON rp.permission_id = p.id
       JOIN user_roles ur ON ur.role_id = rp.role_id
       WHERE ur.user_id = $1 AND p.deleted_at IS NULL ORDER BY p.code`,
      [userId],
    );
    return {
      roles: roleRows.map((r) => r.code),
      permissions: permRows.map((r) => r.code),
    };
  }

  async toAuthUser(row: UserRow): Promise<AuthUser> {
    const { roles, permissions } = await this.loadRolesAndPermissions(row.id);
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      status: row.status,
      mustChangePassword: row.must_change_password,
      roles,
      permissions,
    };
  }
}
