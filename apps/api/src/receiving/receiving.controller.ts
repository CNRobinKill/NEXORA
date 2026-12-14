import { Body, Controller, Get, Headers, Param, Post, Query, Req } from '@nestjs/common';
import {
  PERMISSIONS,
  type AcceptGoodsReceiptRequest,
  type CreateGoodsReceiptRequest,
  type CreatePurchaseReturnRequest,
  type CreateSupplierCertificateRequest,
  type CreateSupplierContactRequest,
  type CreateSupplierMaterialRequest,
  type GoodsReceipt,
  type Paginated,
  type PaginationQuery,
  type PurchaseReturn,
  type SupplierCertificate,
  type SupplierContact,
  type SupplierMaterial,
} from '@nexora/shared';
import { ReceivingService } from './receiving.service';
import { RequirePermissions } from '../auth/decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';

@Controller('goods-receipts')
export class GoodsReceiptsController {
  constructor(private readonly service: ReceivingService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PURCHASE_VIEW)
  async list(@Query() query: PaginationQuery): Promise<Paginated<GoodsReceipt>> {
    return this.service.listReceipts(query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.PURCHASE_VIEW)
  async get(@Param('id') id: string): Promise<GoodsReceipt> {
    return this.service.getReceipt(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.RECEIPT_CREATE)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateGoodsReceiptRequest,
    @Headers('idempotency-key') idem?: string,
  ): Promise<GoodsReceipt> {
    return this.service.createReceipt(body, req.user.id, idem);
  }

  @Post(':id/accept')
  @RequirePermissions(PERMISSIONS.RECEIPT_ACCEPT)
  async accept(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: AcceptGoodsReceiptRequest,
  ): Promise<GoodsReceipt> {
    return this.service.acceptReceipt(id, body, req.user.id);
  }

  /** Trial version: register receipt → stock in directly, no inspection. */
  @Post(':id/direct-stock-in')
  @RequirePermissions(PERMISSIONS.RECEIPT_ACCEPT)
  async directStockIn(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<GoodsReceipt> {
    return this.service.directStockIn(id, req.user.id);
  }
}

@Controller('purchase-returns')
export class PurchaseReturnsController {
  constructor(private readonly service: ReceivingService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PURCHASE_VIEW)
  async list(@Query() query: PaginationQuery): Promise<Paginated<PurchaseReturn>> {
    return this.service.listReturns(query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.PURCHASE_VIEW)
  async get(@Param('id') id: string): Promise<PurchaseReturn> {
    return this.service.getReturn(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PURCHASE_RETURN)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreatePurchaseReturnRequest,
    @Headers('idempotency-key') idem?: string,
  ): Promise<PurchaseReturn> {
    return this.service.createReturn(body, req.user.id, idem);
  }

  @Post(':id/confirm')
  @RequirePermissions(PERMISSIONS.PURCHASE_RETURN)
  async confirm(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<PurchaseReturn> {
    return this.service.confirmReturn(id, req.user.id);
  }
}

@Controller('suppliers/:supplierId/contacts')
export class SupplierContactsController {
  constructor(private readonly service: ReceivingService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.SUPPLIER_READ)
  async list(@Param('supplierId') supplierId: string): Promise<SupplierContact[]> {
    return this.service.listContacts(supplierId);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.SUPPLIER_UPDATE)
  async create(
    @Req() req: AuthenticatedRequest,
    @Param('supplierId') supplierId: string,
    @Body() body: CreateSupplierContactRequest,
  ): Promise<SupplierContact> {
    return this.service.createContact(supplierId, body, req.user.id);
  }
}

@Controller('suppliers/:supplierId/certificates')
export class SupplierCertificatesController {
  constructor(private readonly service: ReceivingService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.SUPPLIER_READ)
  async list(@Param('supplierId') supplierId: string): Promise<SupplierCertificate[]> {
    return this.service.listCertificates(supplierId);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.SUPPLIER_UPDATE)
  async create(
    @Req() req: AuthenticatedRequest,
    @Param('supplierId') supplierId: string,
    @Body() body: CreateSupplierCertificateRequest,
  ): Promise<SupplierCertificate> {
    return this.service.createCertificate(supplierId, body, req.user.id);
  }
}

@Controller('supplier-materials')
export class SupplierMaterialsController {
  constructor(private readonly service: ReceivingService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.SUPPLIER_READ)
  async list(
    @Query() query: PaginationQuery & { supplierId?: string },
  ): Promise<Paginated<SupplierMaterial>> {
    return this.service.listSupplierMaterials(query);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.SUPPLIER_UPDATE)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateSupplierMaterialRequest,
  ): Promise<SupplierMaterial> {
    return this.service.createSupplierMaterial(body, req.user.id);
  }
}
