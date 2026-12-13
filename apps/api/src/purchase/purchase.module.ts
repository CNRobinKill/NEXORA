import { Module } from '@nestjs/common';
import {
  BillingProfilesController,
  DeliveryWarehousesController,
  DictionariesController,
  EnterpriseEntitiesController,
  ManufacturersController,
  MaterialsController,
  OptionTypesController,
  PurchaseOrdersController,
  PurchaseRequisitionsController,
  SuppliersController,
} from './purchase.controller';
import { PurchaseOrdersService } from './purchase-orders.service';
import { PurchaseMasterDataService } from './purchase-master-data.service';
import { PurchaseRequisitionsService } from './purchase-requisitions.service';
import { DictionariesService } from './dictionaries.service';
import { DocumentPdfService } from './document-pdf.service';
import { MaterialsService } from './materials.service';

/**
 * Purchasing (PO design 2026-12-04 + PR/dictionary design 2026-12-04):
 * purchase orders, purchase requisitions in front of them, the archive
 * master data (suppliers / manufacturers / delivery warehouses) with full
 * maintenance, and the generic dictionary system behind CreatableSelect.
 */
@Module({
  controllers: [
    PurchaseOrdersController,
    PurchaseRequisitionsController,
    SuppliersController,
    ManufacturersController,
    DeliveryWarehousesController,
    EnterpriseEntitiesController,
    BillingProfilesController,
    OptionTypesController,
    DictionariesController,
    MaterialsController,
  ],
  providers: [
    PurchaseOrdersService,
    PurchaseMasterDataService,
    PurchaseRequisitionsService,
    DictionariesService,
    DocumentPdfService,
    MaterialsService,
  ],
})
export class PurchaseModule {}
