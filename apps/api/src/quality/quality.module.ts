import { Module } from '@nestjs/common';
import { DatabaseModule } from '../db/database.module';
import { FoundationModule } from '../foundation/foundation.module';
import { InventoryModule } from '../inventory/inventory.module';
import {
  CoaController,
  InspectionOrdersController,
  InspectionStandardsController,
  NcrController,
  QualityActionsController,
  RetestController,
} from './quality.controller';
import { QualityService } from './quality.service';

@Module({
  imports: [DatabaseModule, FoundationModule, InventoryModule],
  controllers: [
    InspectionStandardsController,
    InspectionOrdersController,
    NcrController,
    RetestController,
    QualityActionsController,
    CoaController,
  ],
  providers: [QualityService],
  exports: [QualityService],
})
export class QualityModule {}
