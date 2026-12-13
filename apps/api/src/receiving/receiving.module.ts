import { Module } from '@nestjs/common';
import {
  GoodsReceiptsController,
  PurchaseReturnsController,
  SupplierCertificatesController,
  SupplierContactsController,
  SupplierMaterialsController,
} from './receiving.controller';
import { ReceivingService } from './receiving.service';
import { FoundationModule } from '../foundation/foundation.module';
import { InventoryModule } from '../inventory/inventory.module';

/** Batch 3 (standard version): goods receipts, purchase returns, supplier extras. */
@Module({
  imports: [FoundationModule, InventoryModule],
  controllers: [
    GoodsReceiptsController,
    PurchaseReturnsController,
    SupplierContactsController,
    SupplierCertificatesController,
    SupplierMaterialsController,
  ],
  providers: [ReceivingService],
  exports: [ReceivingService],
})
export class ReceivingModule {}
