import { Body, Controller, Get, Headers, Param, Post, Req, StreamableFile } from '@nestjs/common';
import {
  PERMISSIONS,
  completeWorkOrderRequestSchema,
  createBomRequestSchema,
  createEquipmentRequestSchema,
  createMixBatchRequestSchema,
  createProcessRecordRequestSchema,
  createRecipeRequestSchema,
  createRoutingRequestSchema,
  createShiftReportRequestSchema,
  createWorkCenterRequestSchema,
  createWorkOrderRequestSchema,
  createTrialWorkOrderRequestSchema,
  designatePickingRequestSchema,
  modifyPickingRequestSchema,
  type Bom,
  type Equipment,
  type GenealogyEntry,
  type GlueProduct,
  type MixBatch,
  type PickingSheet,
  type PlanSheet,
  type ProcessRecord,
  type Recipe,
  type Routing,
  type TrialWorkOrderResult,
  type WorkCenter,
  type WorkOrder,
} from '@nexora/shared';
import { z } from 'zod';
import { RequirePermissions } from '../auth/decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { ProductionService } from './production.service';
import { PickingPdfService } from './picking-pdf.service';

const qtyBody = z.object({ qty: z.string().trim().min(1) });
const signedBody = z.object({ attachmentId: z.string().uuid() });

@Controller('boms')
export class BomsController {
  constructor(private readonly service: ProductionService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.BOM_VIEW)
  list(): Promise<Bom[]> {
    return this.service.listBoms();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.BOM_MANAGE)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idem?: string,
  ): Promise<Bom> {
    return this.service.createBom(
      createBomRequestSchema.parse(body),
      req.user.id,
      idem,
    );
  }

  @Post(':id/publish')
  @RequirePermissions(PERMISSIONS.BOM_MANAGE)
  publish(@Param('id') id: string): Promise<Bom> {
    return this.service.publishBom(id);
  }
}

@Controller('recipes')
export class RecipesController {
  constructor(private readonly service: ProductionService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.RECIPE_VIEW)
  list(): Promise<Recipe[]> {
    return this.service.listRecipes();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.RECIPE_MANAGE)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idem?: string,
  ): Promise<Recipe> {
    return this.service.createRecipe(
      createRecipeRequestSchema.parse(body),
      req.user.id,
      idem,
    );
  }

  @Post(':id/publish')
  @RequirePermissions(PERMISSIONS.RECIPE_MANAGE)
  publish(@Param('id') id: string): Promise<Recipe> {
    return this.service.publishRecipe(id);
  }
}

@Controller('work-centers')
export class WorkCentersController {
  constructor(private readonly service: ProductionService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.EQUIPMENT_VIEW)
  list(): Promise<WorkCenter[]> {
    return this.service.listWorkCenters();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.EQUIPMENT_MANAGE)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<WorkCenter> {
    return this.service.createWorkCenter(
      createWorkCenterRequestSchema.parse(body),
      req.user.id,
    );
  }
}

@Controller('equipment')
export class EquipmentController {
  constructor(private readonly service: ProductionService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.EQUIPMENT_VIEW)
  list(): Promise<Equipment[]> {
    return this.service.listEquipment();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.EQUIPMENT_MANAGE)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<Equipment> {
    return this.service.createEquipment(
      createEquipmentRequestSchema.parse(body),
      req.user.id,
    );
  }
}

@Controller('routings')
export class RoutingsController {
  constructor(private readonly service: ProductionService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ROUTING_VIEW)
  list(): Promise<Routing[]> {
    return this.service.listRoutings();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.ROUTING_MANAGE)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idem?: string,
  ): Promise<Routing> {
    return this.service.createRouting(
      createRoutingRequestSchema.parse(body),
      req.user.id,
      idem,
    );
  }

  @Post(':id/publish')
  @RequirePermissions(PERMISSIONS.ROUTING_MANAGE)
  publish(@Param('id') id: string): Promise<Routing> {
    return this.service.publishRouting(id);
  }
}

@Controller('work-orders')
export class WorkOrdersController {
  constructor(private readonly service: ProductionService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.WORKORDER_VIEW)
  list(): Promise<WorkOrder[]> {
    return this.service.listWorkOrders();
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.WORKORDER_VIEW)
  get(@Param('id') id: string): Promise<WorkOrder> {
    return this.service.getWorkOrder(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.WORKORDER_CREATE)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idem?: string,
  ): Promise<WorkOrder> {
    return this.service.createWorkOrder(
      createWorkOrderRequestSchema.parse(body),
      req.user.id,
      idem,
    );
  }

  /** Trial version: glue-rule work order (product + cloth + RC + meters). */
  @Post('trial')
  @RequirePermissions(PERMISSIONS.WORKORDER_CREATE)
  createTrial(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idem?: string,
  ): Promise<TrialWorkOrderResult> {
    return this.service.createTrialWorkOrder(
      createTrialWorkOrderRequestSchema.parse(body),
      req.user.id,
      idem,
    );
  }

  @Post(':id/release')
  @RequirePermissions(PERMISSIONS.WORKORDER_RELEASE)
  release(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<WorkOrder> {
    return this.service.releaseWorkOrder(id, req.user.id);
  }

  @Post(':id/complete')
  @RequirePermissions(PERMISSIONS.WORKORDER_COMPLETE)
  complete(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const parsed = completeWorkOrderRequestSchema.parse(body);
    return this.service.completeWorkOrder(
      id,
      parsed.qty,
      parsed.warehouseId ?? null,
      parsed.productionDate ?? null,
      req.user.id,
    );
  }

  @Post(':id/close')
  @RequirePermissions(PERMISSIONS.WORKORDER_COMPLETE)
  close(@Param('id') id: string): Promise<WorkOrder> {
    return this.service.closeWorkOrder(id);
  }

  @Get(':id/plan-sheets')
  @RequirePermissions(PERMISSIONS.WORKORDER_VIEW)
  planSheets(@Param('id') id: string): Promise<PlanSheet[]> {
    return this.service.listPlanSheets(id);
  }

  @Post(':id/plan-sheets')
  @RequirePermissions(PERMISSIONS.WORKORDER_RELEASE)
  generatePlan(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<PlanSheet> {
    return this.service.generatePlanSheet(id, req.user.id);
  }

  @Get(':id/process-records')
  @RequirePermissions(PERMISSIONS.PRODUCTION_RECORD)
  records(@Param('id') id: string): Promise<ProcessRecord[]> {
    return this.service.listProcessRecords(id);
  }
}

@Controller('glue-products')
export class GlueProductsController {
  constructor(private readonly service: ProductionService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.WORKORDER_VIEW)
  list(): Promise<GlueProduct[]> {
    return this.service.listGlueProducts();
  }
}

@Controller('picking')
export class PickingController {
  constructor(
    private readonly service: ProductionService,
    private readonly pickingPdf: PickingPdfService,
  ) {}

  @Get(':id')
  @RequirePermissions(PERMISSIONS.PICKING_VIEW)
  get(@Param('id') id: string): Promise<PickingSheet> {
    return this.service.getPicking(id);
  }

  /** Server-generated PDF of the picking sheet (internal codes only). */
  @Get(':id/pdf')
  @RequirePermissions(PERMISSIONS.PICKING_VIEW)
  async pdf(@Param('id') id: string): Promise<StreamableFile> {
    const { filename, buffer } = await this.pickingPdf.pickingPdf(id);
    return new StreamableFile(buffer, {
      type: 'application/pdf',
      disposition: `attachment; filename="${filename}"`,
    });
  }

  /** Trial version, small PMC: designate lot / roll number per line. */
  @Post(':id/designate')
  @RequirePermissions(PERMISSIONS.PICKING_DESIGNATE)
  designate(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<PickingSheet> {
    return this.service.designatePicking(
      id,
      designatePickingRequestSchema.parse(body),
      req.user.id,
    );
  }

  /** Trial version: approval deducts stock directly. */
  @Post(':id/approve')
  @RequirePermissions(PERMISSIONS.PICKING_APPROVE)
  approve(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<PickingSheet> {
    return this.service.approvePicking(id, req.user.id);
  }

  @Post(':id/modify')
  @RequirePermissions(PERMISSIONS.PICKING_MODIFY_QTY)
  modify(@Param('id') id: string, @Body() body: unknown): Promise<PickingSheet> {
    return this.service.modifyPicking(id, modifyPickingRequestSchema.parse(body));
  }

  @Post(':id/signed-upload')
  @RequirePermissions(PERMISSIONS.PICKING_UPLOAD_SIGNED)
  signedUpload(
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<PickingSheet> {
    const parsed = signedBody.parse(body);
    return this.service.uploadSignedPicking(id, parsed.attachmentId);
  }

  @Post(':id/confirm')
  @RequirePermissions(PERMISSIONS.PICKING_CONFIRM)
  confirm(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<PickingSheet> {
    return this.service.confirmPicking(id, req.user.id);
  }

  @Post(':id/items/:itemId/return')
  @RequirePermissions(PERMISSIONS.PICKING_CONFIRM)
  returnItem(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
  ): Promise<PickingSheet> {
    const parsed = qtyBody.parse(body);
    return this.service.returnPickingItem(id, itemId, parsed.qty, req.user.id);
  }
}

@Controller('mix-batches')
export class MixBatchesController {
  constructor(private readonly service: ProductionService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PRODUCTION_RECORD)
  list(): Promise<MixBatch[]> {
    return this.service.listMixBatches();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PRODUCTION_RECORD)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<MixBatch> {
    return this.service.createMixBatch(
      createMixBatchRequestSchema.parse(body),
      req.user.id,
    );
  }
}

@Controller('process-records')
export class ProcessRecordsController {
  constructor(private readonly service: ProductionService) {}

  @Post()
  @RequirePermissions(PERMISSIONS.PRODUCTION_RECORD)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<ProcessRecord> {
    return this.service.createProcessRecord(
      createProcessRecordRequestSchema.parse(body),
      req.user.id,
    );
  }
}

@Controller('shift-reports')
export class ShiftReportsController {
  constructor(private readonly service: ProductionService) {}

  @Post()
  @RequirePermissions(PERMISSIONS.PRODUCTION_RECORD)
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.createShiftReport(
      createShiftReportRequestSchema.parse(body),
      req.user.id,
    );
  }
}

@Controller('lots')
export class GenealogyController {
  constructor(private readonly service: ProductionService) {}

  @Get(':id/genealogy')
  @RequirePermissions(PERMISSIONS.LOT_VIEW)
  genealogy(@Param('id') id: string): Promise<GenealogyEntry[]> {
    return this.service.genealogyOf(id);
  }

  @Get(':id/where-used')
  @RequirePermissions(PERMISSIONS.LOT_VIEW)
  whereUsed(@Param('id') id: string): Promise<GenealogyEntry[]> {
    return this.service.whereUsed(id);
  }
}
