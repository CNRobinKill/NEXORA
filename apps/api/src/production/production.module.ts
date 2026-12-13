import { Module } from '@nestjs/common';
import { DatabaseModule } from '../db/database.module';
import { FoundationModule } from '../foundation/foundation.module';
import { InventoryModule } from '../inventory/inventory.module';
import {
  BomsController,
  EquipmentController,
  GenealogyController,
  MixBatchesController,
  PickingController,
  ProcessRecordsController,
  RecipesController,
  RoutingsController,
  ShiftReportsController,
  WorkCentersController,
  WorkOrdersController,
} from './production.controller';
import { ProductionService } from './production.service';

@Module({
  imports: [DatabaseModule, FoundationModule, InventoryModule],
  controllers: [
    BomsController,
    RecipesController,
    WorkCentersController,
    EquipmentController,
    RoutingsController,
    WorkOrdersController,
    PickingController,
    MixBatchesController,
    ProcessRecordsController,
    ShiftReportsController,
    GenealogyController,
  ],
  providers: [ProductionService],
  exports: [ProductionService],
})
export class ProductionModule {}
