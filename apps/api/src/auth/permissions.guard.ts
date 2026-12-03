import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY, PERMISSIONS_KEY } from './decorators';
import type { AuthenticatedRequest } from './auth.types';

/**
 * Global authorization guard (design §3, §8): checks the permission codes
 * declared with @RequirePermissions against the caller's codes, which the
 * JwtAuthGuard loaded fresh from the database. The backend is authoritative;
 * the frontend merely hides what the user cannot do.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const owned = new Set(request.user?.permissions ?? []);
    const missing = required.filter((code) => !owned.has(code));
    if (missing.length > 0) {
      throw new ForbiddenException(`missing permission: ${missing.join(', ')}`);
    }
    return true;
  }
}
