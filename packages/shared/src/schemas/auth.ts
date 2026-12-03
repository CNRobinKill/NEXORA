import { z } from 'zod';

/**
 * Auth schemas (design §3). These zod schemas are the structured input
 * contracts for the auth service methods — and, later, the source from
 * which AI tool definitions are generated (design §8).
 */
export const loginRequestSchema = z.object({
  username: z.string().trim().min(1, 'username is required'),
  password: z.string().min(1, 'password is required'),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const loginResponseSchema = z.object({
  accessToken: z.string(),
  user: z.object({
    id: z.string().uuid(),
    username: z.string(),
    displayName: z.string(),
    roles: z.array(z.string()),
    permissions: z.array(z.string()),
    mustChangePassword: z.boolean(),
  }),
});
export type LoginResponse = z.infer<typeof loginResponseSchema>;

export const createUserRequestSchema = z.object({
  username: z.string().trim().min(3).max(64),
  displayName: z.string().trim().min(1).max(64),
  password: z.string().min(8).max(128),
  roleCodes: z.array(z.string()).min(1),
});
export type CreateUserRequest = z.infer<typeof createUserRequestSchema>;

export const updateUserRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(64).optional(),
  status: z.enum(['enabled', 'disabled']).optional(),
  roleCodes: z.array(z.string()).optional(),
});
export type UpdateUserRequest = z.infer<typeof updateUserRequestSchema>;

export const changePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

export const createRoleRequestSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z][a-z0-9_-]*$/, 'role code must be lowercase letters, digits, - or _'),
  name: z.string().trim().min(1).max(64),
  description: z.string().trim().max(200).optional(),
  permissionCodes: z.array(z.string()).default([]),
});
export type CreateRoleRequest = z.infer<typeof createRoleRequestSchema>;

export const updateRolePermissionsRequestSchema = z.object({
  permissionCodes: z.array(z.string()),
});
export type UpdateRolePermissionsRequest = z.infer<typeof updateRolePermissionsRequestSchema>;

/** Views returned by the RBAC admin endpoints (module 1). */
export interface PermissionView {
  code: string;
  name: string;
  module: string;
}

export interface RoleView {
  id: string;
  code: string;
  name: string;
  description: string | null;
  permissions: string[];
}

export interface UserView {
  id: string;
  username: string;
  displayName: string;
  status: 'enabled' | 'disabled';
  mustChangePassword: boolean;
  roles: string[];
  permissions: string[];
  createdAt: string;
}
