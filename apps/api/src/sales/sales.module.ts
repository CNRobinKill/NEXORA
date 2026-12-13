import { Module } from '@nestjs/common';
import { DatabaseModule } from '../db/database.module';
import { FoundationModule } from '../foundation/foundation.module';
import { InventoryModule } from '../inventory/inventory.module';
import {
  CustomerMaterialsController,
  CustomersController,
  DeliveryNotesController,
  PriceHistoryController,
  PriceListsController,
  SalesOrdersController,
  SalesReturnsController,
  WorkOrderCostsController,
} from './sales.controller';
import { SalesService } from './sales.service';

@Module({
  imports: [DatabaseModule, FoundationModule, InventoryModule],
  controllers: [
    CustomersController,
    CustomerMaterialsController,
    PriceListsController,
    SalesOrdersController,
    DeliveryNotesController,
    SalesReturnsController,
    PriceHistoryController,
    WorkOrderCostsController,
  ],
  providers: [SalesService],
  exports: [SalesService],
})
export class SalesModule {}
