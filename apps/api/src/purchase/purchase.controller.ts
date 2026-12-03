import { Controller, Get, Headers, Param, Post, Body, Query, Req } from '@nestjs/common';
import {
  PERMISSIONS,
  type CreatePurchaseOrderRequest,
  type DeliveryWarehouse,
  type Paginated,
  type PaginationQuery,
  type PurchaseOrder,
  type PurchaseOrderListItem,
  type Supplier,
} from '@nexora/shared';
import { PurchaseOrdersService } from './purchase-orders.service';
import { PurchaseMasterDataService } from './purchase-master-data.service';
import { RequirePermissions } from '../auth/decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';

/**
 * Thin controllers (design §8): parsing + delegation only. Permission
 * enforcement is done by the global RBAC guard with the codes declared
 * here; `Idempotency-Key` is forwarded on create, same as products.
 */
@Controller('purchase-orders')
export class PurchaseOrdersController {
  constructor(private readonly purchaseOrdersService: PurchaseOrdersService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PURCHASE_VIEW)
  async list(@Query() query: PaginationQuery): Promise<Paginated<PurchaseOrderListItem>> {
    return this.purchaseOrdersService.list(query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.PURCHASE_VIEW)
  async getById(@Param('id') id: string): Promise<PurchaseOrder> {
    return this.purchaseOrdersService.getById(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PURCHASE_CREATE)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreatePurchaseOrderRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<PurchaseOrder> {
    return this.purchaseOrdersService.create(body, req.user.id, idempotencyKey);
  }
}

@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly masterDataService: PurchaseMasterDataService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.SUPPLIER_READ)
  async list(@Query() query: PaginationQuery): Promise<Paginated<Supplier>> {
    return this.masterDataService.listSuppliers(query);
  }
}

@Controller('delivery-warehouses')
export class DeliveryWarehousesController {
  constructor(private readonly masterDataService: PurchaseMasterDataService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.WAREHOUSE_READ)
  async list(@Query() query: PaginationQuery): Promise<Paginated<DeliveryWarehouse>> {
    return this.masterDataService.listDeliveryWarehouses(query);
  }
}
