import { Module } from '@nestjs/common';
import {
  AttachmentsController,
  LocationsController,
  NumberingRulesController,
  PlantsController,
} from './foundation.controller';
import { FoundationService } from './foundation.service';
import { NumberingService } from './numbering.service';

/** Batch 1 (standard version): plants, locations, numbering, attachments. */
@Module({
  controllers: [PlantsController, LocationsController, NumberingRulesController, AttachmentsController],
  providers: [FoundationService, NumberingService],
  exports: [NumberingService],
})
export class FoundationModule {}
