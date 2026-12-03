import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { RbacController } from './rbac.controller';
import { RbacService } from './rbac.service';
import { TokenService } from './token.service';
import { UsersService } from './users.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PermissionsGuard } from './permissions.guard';

/**
 * Module 1: login & RBAC (design §3). The two guards are registered globally
 * in AppModule; they are declared here so their dependencies live with the
 * auth module and can be exported for reuse.
 */
@Module({
  controllers: [AuthController, RbacController],
  providers: [AuthService, RbacService, TokenService, UsersService, JwtAuthGuard, PermissionsGuard],
  exports: [AuthService, TokenService, UsersService, JwtAuthGuard, PermissionsGuard],
})
export class AuthModule {}
