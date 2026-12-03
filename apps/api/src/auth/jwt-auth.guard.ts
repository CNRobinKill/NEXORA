import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from './decorators';
import { TokenService } from './token.service';
import { UsersService } from './users.service';
import type { AuthenticatedRequest } from './auth.types';

/**
 * Global authentication guard (design §3). Verifies the access token, then
 * re-loads the user from the database on every request so that disabling an
 * account or changing its roles takes effect immediately.
 *
 * When the account must change its password (seeded admin, first login),
 * only the auth self-service routes stay reachable.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly users: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new UnauthorizedException('missing access token');
    }
    const payload = this.tokens.verifyAccessToken(header.slice('Bearer '.length));

    const row = await this.users.findById(payload.sub);
    if (!row) throw new UnauthorizedException('user no longer exists');
    if (row.status !== 'enabled') throw new UnauthorizedException('user is disabled');

    const user = await this.users.toAuthUser(row);
    request.user = user;

    if (user.mustChangePassword) {
      const path = request.path ?? request.url ?? '';
      const allowed =
        path.endsWith('/auth/change-password') ||
        path.endsWith('/auth/me') ||
        path.endsWith('/auth/logout');
      if (!allowed) {
        throw new ForbiddenException('PASSWORD_CHANGE_REQUIRED');
      }
    }
    return true;
  }
}
