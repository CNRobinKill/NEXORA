import { Module } from '@nestjs/common';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

/**
 * Module 2: master data (design §4).
 * Tables (to be added with the first migration): products, product_categories
 * (tree via parent_id), customers, suppliers, warehouses.
 * Only products has a stub controller/service in the skeleton; the other
 * entities follow the identical pattern (paginated list with keyword/status
 * filter, create/update, enable/disable, CSV export).
 */
@Module({
  controllers: [ProductsController],
  providers: [ProductsService],
})
export class MasterDataModule {}
