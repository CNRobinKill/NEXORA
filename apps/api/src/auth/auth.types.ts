import type { Request } from 'express';

/** The authenticated principal, attached to the request by JwtAuthGuard. */
export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  status: 'enabled' | 'disabled';
  mustChangePassword: boolean;
  roles: string[];
  permissions: string[];
}

export interface AuthenticatedRequest extends Request {
  user: AuthUser;
}
