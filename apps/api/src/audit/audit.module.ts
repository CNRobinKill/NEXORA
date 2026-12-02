import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service';

/** Audit is cross-cutting (design §8), so this module is global. */
@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
