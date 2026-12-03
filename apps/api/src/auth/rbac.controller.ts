import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import {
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
import { RbacService } from './rbac.service';
import { RequirePermissions } from './decorators';
import type { AuthenticatedRequest } from './auth.types';

/** Thin RBAC administration controller (module 1); logic lives in RbacService. */
@Controller()
export class RbacController {
  constructor(private readonly rbac: RbacService) {}

  @Get('permissions')
  @RequirePermissions(PERMISSIONS.ROLE_READ)
  async listPermissions(): Promise<PermissionView[]> {
    return this.rbac.listPermissions();
  }

  @Get('roles')
  @RequirePermissions(PERMISSIONS.ROLE_READ)
  async listRoles(): Promise<RoleView[]> {
    return this.rbac.listRoles();
  }

  @Post('roles')
  @RequirePermissions(PERMISSIONS.ROLE_CREATE)
  async createRole(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateRoleRequest,
  ): Promise<RoleView> {
    return this.rbac.createRole(req.user, body);
  }

  @Patch('roles/:id/permissions')
  @RequirePermissions(PERMISSIONS.ROLE_UPDATE)
  async updateRolePermissions(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateRolePermissionsRequest,
  ): Promise<RoleView> {
    return this.rbac.updateRolePermissions(req.user, id, body);
  }

  @Get('users')
  @RequirePermissions(PERMISSIONS.USER_READ)
  async listUsers(@Query() query: PaginationQuery): Promise<Paginated<UserView>> {
    return this.rbac.listUsers(query);
  }

  @Post('users')
  @RequirePermissions(PERMISSIONS.USER_CREATE)
  async createUser(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateUserRequest,
  ): Promise<UserView> {
    return this.rbac.createUser(req.user, body);
  }

  @Patch('users/:id')
  @RequirePermissions(PERMISSIONS.USER_UPDATE)
  async updateUser(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateUserRequest,
  ): Promise<UserView> {
    return this.rbac.updateUser(req.user, id, body);
  }
}
