import { Body, Controller, Get, Headers, Param, Post, Put, Query, Req } from '@nestjs/common';
import {
  PERMISSIONS,
  type AdjustStockRequest,
  type CreateLotRequest,
  type CreateStockCountRequest,
  type CreateTransferRequest,
  type InventoryBalance,
  type InventoryTransaction,
  type Lot,
  type Paginated,
  type PaginationQuery,
  type StockCount,
  type SubmitStockCountRequest,
  type TransferOrder,
  type UpdateLotRequest,
} from '@nexora/shared';
import { InventoryService } from './inventory.service';
import { RequirePermissions } from '../auth/decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';

@Controller('lots')
export class LotsController {
  constructor(private readonly service: InventoryService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.LOT_VIEW)
  async list(
    @Query() query: PaginationQuery & { materialId?: string; qcStatus?: string },
  ): Promise<Paginated<Lot>> {
    return this.service.listLots(query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.LOT_VIEW)
  async get(@Param('id') id: string): Promise<Lot> {
    return this.service.getLot(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.STOCK_ADJUST)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateLotRequest,
  ): Promise<Lot> {
    return this.service.createLot(body, req.user.id);
  }

  @Put(':id')
  @RequirePermissions(PERMISSIONS.STOCK_ADJUST)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateLotRequest,
  ): Promise<Lot> {
    return this.service.updateLot(id, body, req.user.id);
  }
}

@Controller('inventory')
export class InventoryController {
  constructor(private readonly service: InventoryService) {}

  @Get('balances')
  @RequirePermissions(PERMISSIONS.STOCK_VIEW)
  async balances(
    @Query() query: PaginationQuery & { materialId?: string; warehouseId?: string },
  ): Promise<Paginated<InventoryBalance>> {
    return this.service.listBalances(query);
  }

  @Get('transactions')
  @RequirePermissions(PERMISSIONS.STOCK_VIEW)
  async transactions(
    @Query() query: PaginationQuery & { materialId?: string; lotId?: string },
  ): Promise<Paginated<InventoryTransaction>> {
    return this.service.listTransactions(query);
  }

  @Post('adjust')
  @RequirePermissions(PERMISSIONS.STOCK_ADJUST)
  async adjust(
    @Req() req: AuthenticatedRequest,
    @Body() body: AdjustStockRequest,
  ): Promise<{ txnNo: string }> {
    return this.service.adjust(body, req.user.id);
  }

  @Post('scrap')
  @RequirePermissions(PERMISSIONS.STOCK_SCRAP)
  async scrap(
    @Req() req: AuthenticatedRequest,
    @Body() body: AdjustStockRequest,
  ): Promise<{ txnNo: string }> {
    return this.service.adjust({ ...body, txnType: 'scrap' }, req.user.id);
  }

  @Post('transactions/:id/reverse')
  @RequirePermissions(PERMISSIONS.STOCK_ADJUST)
  async reverse(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<{ txnNo: string }> {
    return this.service.reverseTxn(id, req.user.id);
  }

  @Get('reservations')
  @RequirePermissions(PERMISSIONS.STOCK_VIEW)
  async reservations(
    @Query() query: PaginationQuery,
  ): Promise<Paginated<Record<string, unknown>>> {
    return this.service.listReservations(query);
  }

  @Post('reservations/:id/release')
  @RequirePermissions(PERMISSIONS.STOCK_ADJUST)
  async release(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<{ ok: boolean }> {
    await this.service.releaseReservation(id, req.user.id);
    return { ok: true };
  }
}

@Controller('transfer-orders')
export class TransferOrdersController {
  constructor(private readonly service: InventoryService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.STOCK_VIEW)
  async list(@Query() query: PaginationQuery): Promise<Paginated<TransferOrder>> {
    return this.service.listTransfers(query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.STOCK_VIEW)
  async get(@Param('id') id: string): Promise<TransferOrder> {
    return this.service.getTransfer(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.STOCK_TRANSFER)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateTransferRequest,
    @Headers('idempotency-key') idem?: string,
  ): Promise<TransferOrder> {
    return this.service.createTransfer(body, req.user.id, idem);
  }

  @Post(':id/confirm')
  @RequirePermissions(PERMISSIONS.STOCK_TRANSFER)
  async confirm(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<TransferOrder> {
    return this.service.confirmTransfer(id, req.user.id);
  }
}

@Controller('stock-counts')
export class StockCountsController {
  constructor(private readonly service: InventoryService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.STOCK_VIEW)
  async list(@Query() query: PaginationQuery): Promise<Paginated<StockCount>> {
    return this.service.listStockCounts(query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.STOCK_VIEW)
  async get(@Param('id') id: string): Promise<StockCount> {
    return this.service.getStockCount(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.STOCK_COUNT)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateStockCountRequest,
    @Headers('idempotency-key') idem?: string,
  ): Promise<StockCount> {
    return this.service.createStockCount(body, req.user.id, idem);
  }

  @Post(':id/submit')
  @RequirePermissions(PERMISSIONS.STOCK_COUNT)
  async submit(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: SubmitStockCountRequest,
  ): Promise<StockCount> {
    return this.service.submitStockCount(id, body, req.user.id);
  }
}
