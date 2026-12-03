import { Module } from '@nestjs/common';
import {
  DeliveryWarehousesController,
  PurchaseOrdersController,
  SuppliersController,
} from './purchase.controller';
import { PurchaseOrdersService } from './purchase-orders.service';
import { PurchaseMasterDataService } from './purchase-master-data.service';

/**
 * Purchasing (PO design 2026-12-04): purchase-order document endpoints plus
 * the read-only supplier / delivery-warehouse lookups its form needs.
 */
@Module({
  controllers: [PurchaseOrdersController, SuppliersController, DeliveryWarehousesController],
  providers: [PurchaseOrdersService, PurchaseMasterDataService],
})
export class PurchaseModule {}
