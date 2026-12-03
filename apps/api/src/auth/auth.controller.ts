import { Body, Controller, Get, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { ChangePasswordRequest, LoginRequest, LoginResponse } from '@nexora/shared';
import { AuthService } from './auth.service';
import { Public } from './decorators';
import type { AuthenticatedRequest, AuthUser } from './auth.types';

export const REFRESH_COOKIE = 'nexora_refresh';
const REFRESH_COOKIE_PATH = '/api/v1/auth';

function readRefreshCookie(req: AuthenticatedRequest): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === REFRESH_COOKIE) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

function setRefreshCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: REFRESH_COOKIE_PATH,
    expires: expiresAt,
  });
}

function toUserView(user: AuthUser) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    roles: user.roles,
    permissions: user.permissions,
    mustChangePassword: user.mustChangePassword,
  };
}

/**
 * Thin controller (design §8: no business logic in controllers).
 * The refresh token travels only in the httpOnly cookie; the access token
 * is returned in the response body for the web app to keep in memory/storage.
 */
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login')
  async login(
    @Body() body: LoginRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const result = await this.authService.login(body);
    setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    return result.response;
  }

  @Public()
  @Post('refresh')
  async refresh(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const result = await this.authService.refresh(readRefreshCookie(req));
    setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    return { accessToken: result.accessToken, user: toUserView(result.user) };
  }

  @Post('logout')
  async logout(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ loggedOut: true }> {
    await this.authService.logout(req.user.id, readRefreshCookie(req));
    res.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
    return { loggedOut: true };
  }

  @Get('me')
  me(@Req() req: AuthenticatedRequest) {
    return toUserView(req.user);
  }

  @Post('change-password')
  async changePassword(
    @Req() req: AuthenticatedRequest,
    @Body() body: ChangePasswordRequest,
  ): Promise<{ changed: true }> {
    await this.authService.changePassword(req.user, body);
    return { changed: true };
  }
}
