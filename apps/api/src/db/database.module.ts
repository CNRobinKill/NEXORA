import { Global, Module } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { MigrationService } from './migration.service';

/** Database access is cross-cutting, like audit (design §8). */
@Global()
@Module({
  providers: [DatabaseService, MigrationService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
