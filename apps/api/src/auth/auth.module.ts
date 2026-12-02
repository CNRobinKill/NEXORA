import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

/**
 * Module 1: login & RBAC (design §3).
 * Tables (to be added with the first migration): users, roles, permissions,
 * user_roles, role_permissions. A global guard will check permission codes
 * on every route; the frontend only hides UI, the backend is authoritative.
 */
@Module({
  controllers: [AuthController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
