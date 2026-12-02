import { Body, Controller, Post } from '@nestjs/common';
import type { LoginRequest, LoginResponse } from '@nexora/shared';
import { AuthService } from './auth.service';

/**
 * STUB — thin controller (design §8: no business logic in controllers).
 * All work is delegated to AuthService.
 */
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  async login(@Body() body: LoginRequest): Promise<LoginResponse> {
    return this.authService.login(body);
  }
}
