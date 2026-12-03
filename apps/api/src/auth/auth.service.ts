import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { hash, verify, Algorithm } from '@node-rs/argon2';
import {
  changePasswordRequestSchema,
  loginRequestSchema,
  type ChangePasswordRequest,
  type LoginRequest,
  type LoginResponse,
} from '@nexora/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';
import { TokenService } from './token.service';
import { UsersService } from './users.service';
import type { AuthUser } from './auth.types';

export interface LoginResult {
  response: LoginResponse;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export interface RefreshResult {
  accessToken: string;
  user: AuthUser;
  refreshToken: string;
  refreshExpiresAt: Date;
}

/**
 * RBAC auth service (design §3). Per design §8 these service methods are the
 * single entry points for the auth actions: structured zod input, argon2id
 * verification against `users`, an audit_logs entry, and tokens issued here —
 * the same shape a future AI service-account call will use.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: TokenService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
  ) {}

  async login(input: LoginRequest): Promise<LoginResult> {
    const parsed = loginRequestSchema.parse(input);
    const row = await this.users.findByUsername(parsed.username);
    // Same error for unknown user and wrong password: no account enumeration.
    if (!row) throw new UnauthorizedException('invalid username or password');
    const ok = await verify(row.password_hash, parsed.password).catch(() => false);
    if (!ok) throw new UnauthorizedException('invalid username or password');
    if (row.status !== 'enabled') throw new UnauthorizedException('user is disabled');

    const user = await this.users.toAuthUser(row);
    const refresh = await this.issueRefreshToken(user.id);
    await this.audit.record({
      actorId: user.id,
      actorType: 'user',
      action: 'auth:login',
      entity: 'user',
      entityId: user.id,
      before: null,
      after: { username: user.username },
    });
    return {
      response: {
        accessToken: this.tokens.signAccessToken(user),
        user: {
          id: user.id,
          username: user.username,
          displayName: user.displayName,
          roles: user.roles,
          permissions: user.permissions,
          mustChangePassword: user.mustChangePassword,
        },
      },
      refreshToken: refresh.token,
      refreshExpiresAt: refresh.expiresAt,
    };
  }

  /** Rotate the refresh token: the presented one is revoked, a new one issued. */
  async refresh(refreshToken: string | undefined): Promise<RefreshResult> {
    if (!refreshToken) throw new UnauthorizedException('missing refresh token');
    const tokenHash = this.tokens.hashToken(refreshToken);
    const row = await this.db.queryOne<{ id: string; user_id: string; expires_at: Date }>(
      `SELECT id, user_id, expires_at FROM refresh_tokens
       WHERE token_hash = $1 AND revoked_at IS NULL`,
      [tokenHash],
    );
    if (!row || new Date(row.expires_at).getTime() <= Date.now()) {
      throw new UnauthorizedException('invalid or expired refresh token');
    }
    const userRow = await this.users.findById(row.user_id);
    if (!userRow || userRow.status !== 'enabled') {
      throw new UnauthorizedException('user is disabled');
    }
    await this.db.query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1', [row.id]);
    const user = await this.users.toAuthUser(userRow);
    const refresh = await this.issueRefreshToken(user.id);
    return {
      accessToken: this.tokens.signAccessToken(user),
      user,
      refreshToken: refresh.token,
      refreshExpiresAt: refresh.expiresAt,
    };
  }

  async logout(userId: string, refreshToken: string | undefined): Promise<void> {
    if (refreshToken) {
      await this.db.query(
        'UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND user_id = $2',
        [this.tokens.hashToken(refreshToken), userId],
      );
    }
    await this.audit.record({
      actorId: userId,
      actorType: 'user',
      action: 'auth:logout',
      entity: 'user',
      entityId: userId,
      before: null,
      after: null,
    });
  }

  async changePassword(user: AuthUser, input: ChangePasswordRequest): Promise<void> {
    const parsed = changePasswordRequestSchema.parse(input);
    if (parsed.newPassword === parsed.currentPassword) {
      throw new BadRequestException('new password must differ from the current password');
    }
    const row = await this.users.findById(user.id);
    if (!row) throw new UnauthorizedException('user no longer exists');
    const ok = await verify(row.password_hash, parsed.currentPassword).catch(() => false);
    if (!ok) throw new UnauthorizedException('current password is incorrect');
    const passwordHash = await hash(parsed.newPassword, { algorithm: Algorithm.Argon2id });
    await this.db.query(
      'UPDATE users SET password_hash = $1, must_change_password = false, updated_at = now() WHERE id = $2',
      [passwordHash, user.id],
    );
    // A password change revokes every outstanding refresh token for the user.
    await this.db.query(
      'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [user.id],
    );
    await this.audit.record({
      actorId: user.id,
      actorType: 'user',
      action: 'auth:change-password',
      entity: 'user',
      entityId: user.id,
      before: null,
      after: null,
    });
  }

  private async issueRefreshToken(userId: string): Promise<{ token: string; expiresAt: Date }> {
    const { token, hash: tokenHash } = this.tokens.createRefreshToken();
    const expiresAt = new Date(Date.now() + this.tokens.refreshTtlSeconds * 1000);
    await this.db.query(
      'INSERT INTO refresh_tokens (user_id, token_hash, expires_at, created_by) VALUES ($1, $2, $3, $1)',
      [userId, tokenHash, expiresAt],
    );
    return { token, expiresAt };
  }
}
