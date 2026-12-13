import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  PERMISSIONS,
  createCustomerMaterialRequestSchema,
  createCustomerRequestSchema,
  createDeliveryNoteRequestSchema,
  createPriceListRequestSchema,
  createSalesOrderRequestSchema,
  createSalesReturnRequestSchema,
  type Customer,
  type DeliveryNote,
  type PriceList,
  type SalesOrder,
  type SalesReturn,
  type WorkOrderCost,
} from '@nexora/shared';
import { RequirePermissions } from '../auth/decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { SalesService } from './sales.service';

@Controller('customers')
export class CustomersController {
  constructor(private readonly service: SalesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  list(): Promise<Customer[]> {
    return this.service.listCustomers();
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  get(@Param('id') id: string): Promise<Customer> {
    return this.service.getCustomer(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.CUSTOMER_CREATE)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idem?: string,
  ): Promise<Customer> {
    return this.service.createCustomer(
      createCustomerRequestSchema.parse(body),
      req.user.id,
      idem,
    );
  }

  @Get(':id/materials')
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  materials(@Param('id') id: string) {
    return this.service.listCustomerMaterials(id);
  }
}

@Controller('customer-materials')
export class CustomerMaterialsController {
  constructor(private readonly service: SalesService) {}

  @Post()
  @RequirePermissions(PERMISSIONS.CUSTOMER_UPDATE)
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.createCustomerMaterial(
      createCustomerMaterialRequestSchema.parse(body),
      req.user.id,
    );
  }
}

@Controller('price-lists')
export class PriceListsController {
  constructor(private readonly service: SalesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.SALES_READ)
  list(): Promise<PriceList[]> {
    return this.service.listPriceLists();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idem?: string,
  ): Promise<PriceList> {
    return this.service.createPriceList(
      createPriceListRequestSchema.parse(body),
      req.user.id,
      idem,
    );
  }
}

@Controller('sales-orders')
export class SalesOrdersController {
  constructor(private readonly service: SalesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.SALES_READ)
  list(): Promise<SalesOrder[]> {
    return this.service.listSalesOrders();
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.SALES_READ)
  get(@Param('id') id: string): Promise<SalesOrder> {
    return this.service.getSalesOrder(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idem?: string,
  ): Promise<SalesOrder> {
    return this.service.createSalesOrder(
      createSalesOrderRequestSchema.parse(body),
      req.user.id,
      idem,
    );
  }

  @Post(':id/submit')
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  submit(@Param('id') id: string): Promise<SalesOrder> {
    return this.service.submitSalesOrder(id);
  }

  @Post(':id/confirm')
  @RequirePermissions(PERMISSIONS.SALES_APPROVE)
  confirm(@Param('id') id: string): Promise<SalesOrder> {
    return this.service.confirmSalesOrder(id);
  }
}

@Controller('delivery-notes')
export class DeliveryNotesController {
  constructor(private readonly service: SalesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.SALES_READ)
  list(): Promise<DeliveryNote[]> {
    return this.service.listDeliveryNotes();
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.SALES_READ)
  get(@Param('id') id: string): Promise<DeliveryNote> {
    return this.service.getDeliveryNote(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.DELIVERY_CREATE)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idem?: string,
  ): Promise<DeliveryNote> {
    return this.service.createDeliveryNote(
      createDeliveryNoteRequestSchema.parse(body),
      req.user.id,
      idem,
    );
  }

  @Post(':id/confirm')
  @RequirePermissions(PERMISSIONS.DELIVERY_CREATE)
  confirm(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<DeliveryNote> {
    return this.service.confirmDeliveryNote(id, req.user.id);
  }
}

@Controller('sales-returns')
export class SalesReturnsController {
  constructor(private readonly service: SalesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.SALES_READ)
  list(): Promise<SalesReturn[]> {
    return this.service.listSalesReturns();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.SALES_RETURN)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idem?: string,
  ): Promise<SalesReturn> {
    return this.service.createSalesReturn(
      createSalesReturnRequestSchema.parse(body),
      req.user.id,
      idem,
    );
  }

  @Post(':id/confirm')
  @RequirePermissions(PERMISSIONS.SALES_RETURN)
  confirm(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<SalesReturn> {
    return this.service.confirmSalesReturn(id, req.user.id);
  }
}

@Controller('material-price-history')
export class PriceHistoryController {
  constructor(private readonly service: SalesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.COST_VIEW)
  list(@Query('materialId') materialId?: string) {
    return this.service.listPriceHistory(materialId);
  }
}

@Controller('work-order-costs')
export class WorkOrderCostsController {
  constructor(private readonly service: SalesService) {}

  @Get(':workOrderId')
  @RequirePermissions(PERMISSIONS.COST_VIEW)
  get(@Param('workOrderId') workOrderId: string): Promise<WorkOrderCost> {
    return this.service.getWorkOrderCost(workOrderId);
  }

  @Post(':workOrderId/calculate')
  @RequirePermissions(PERMISSIONS.COST_VIEW)
  calculate(@Param('workOrderId') workOrderId: string): Promise<WorkOrderCost> {
    return this.service.calculateWorkOrderCost(workOrderId);
  }
}
