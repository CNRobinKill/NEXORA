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
