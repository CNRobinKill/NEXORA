import { Module } from '@nestjs/common';
import {
  InventoryController,
  LotsController,
  StockCountsController,
  TransferOrdersController,
} from './inventory.controller';
import { InventoryService } from './inventory.service';
import { FoundationModule } from '../foundation/foundation.module';

/** Batch 2 (standard version): lots, stock ledger, transfers, counts. */
@Module({
  imports: [FoundationModule],
  controllers: [LotsController, InventoryController, TransferOrdersController, StockCountsController],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
