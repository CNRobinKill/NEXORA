import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorators';

export interface HealthStatus {
  status: 'ok';
  service: 'nexora-api';
  version: string;
  uptimeSeconds: number;
  timestamp: string;
}

@Controller('health')
export class HealthController {
  @Public()
  @Get()
  health(): HealthStatus {
    return {
      status: 'ok',
      service: 'nexora-api',
      version: '0.1.0',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
