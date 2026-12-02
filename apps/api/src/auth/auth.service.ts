import { Injectable, NotImplementedException } from '@nestjs/common';
import { loginRequestSchema, type LoginRequest, type LoginResponse } from '@nexora/shared';

/**
 * STUB — RBAC auth service (design §3). Not implemented in the skeleton.
 *
 * Planned behaviour:
 * - verify username + argon2id password_hash against `users`
 * - reject disabled users
 * - issue a short-lived JWT access token + refresh token in an httpOnly cookie
 * - return the user's role codes and permission codes
 * - `mustChangePassword` is true for the seeded admin on first login
 *
 * Per design §8, this service method is the single entry point for the
 * "login" action: structured zod input, permission checks downstream, and
 * an audit_log entry — the same shape a future AI tool call will use.
 */
@Injectable()
export class AuthService {
  async login(input: LoginRequest): Promise<LoginResponse> {
    // Validates the structured input contract even in the stub.
    loginRequestSchema.parse(input);
    throw new NotImplementedException('Auth is not implemented in the skeleton yet');
  }
}
