import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  PERMISSIONS,
  approveRetestRequestSchema,
  createCoaRequestSchema,
  createInspectionOrderRequestSchema,
  createInspectionStandardRequestSchema,
  createNcrRequestSchema,
  createRetestRequestSchema,
  submitInspectionResultsRequestSchema,
  type CoaRecord,
  type InspectionOrder,
  type InspectionStandard,
  type NcrRecord,
  type RetestRequest,
} from '@nexora/shared';
import { z } from 'zod';
import { RequirePermissions } from '../auth/decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { QualityService } from './quality.service';

const closeNcrBody = z.object({
  disposition: z.enum(['return', 'scrap', 'rework', 'concession']),
});

@Controller('inspection-standards')
export class InspectionStandardsController {
  constructor(private readonly service: QualityService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.QUALITY_VIEW)
  list(): Promise<InspectionStandard[]> {
    return this.service.listStandards();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.QUALITY_MANAGE)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idem?: string,
  ): Promise<InspectionStandard> {
    return this.service.createStandard(
      createInspectionStandardRequestSchema.parse(body),
      req.user.id,
      idem,
    );
  }
}

@Controller('inspection-orders')
export class InspectionOrdersController {
  constructor(private readonly service: QualityService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.QUALITY_VIEW)
  list(): Promise<InspectionOrder[]> {
    return this.service.listOrders();
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.QUALITY_VIEW)
  get(@Param('id') id: string): Promise<InspectionOrder> {
    return this.service.getOrder(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.QUALITY_INSPECT)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idem?: string,
  ): Promise<InspectionOrder> {
    return this.service.createOrder(
      createInspectionOrderRequestSchema.parse(body),
      req.user.id,
      idem,
    );
  }

  @Post(':id/results')
  @RequirePermissions(PERMISSIONS.QUALITY_INSPECT)
  submit(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<InspectionOrder> {
    return this.service.submitResults(
      id,
      submitInspectionResultsRequestSchema.parse(body),
      req.user.id,
    );
  }

  @Post(':id/approve')
  @RequirePermissions(PERMISSIONS.QUALITY_APPROVE)
  approve(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<InspectionOrder> {
    return this.service.approveOrder(id, req.user.id);
  }
}

@Controller('ncr-records')
export class NcrController {
  constructor(private readonly service: QualityService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.QUALITY_VIEW)
  list(): Promise<NcrRecord[]> {
    return this.service.listNcrs();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.QUALITY_INSPECT)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<NcrRecord> {
    return this.service.createNcr(createNcrRequestSchema.parse(body), req.user.id);
  }

  @Post(':id/close')
  @RequirePermissions(PERMISSIONS.QUALITY_APPROVE)
  close(@Param('id') id: string, @Body() body: unknown): Promise<NcrRecord> {
    const parsed = closeNcrBody.parse(body);
    return this.service.closeNcr(id, parsed.disposition);
  }
}

@Controller('retest-requests')
export class RetestController {
  constructor(private readonly service: QualityService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.QUALITY_VIEW)
  list(): Promise<RetestRequest[]> {
    return this.service.listRetests();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.QUALITY_INSPECT)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<RetestRequest> {
    return this.service.createRetest(
      createRetestRequestSchema.parse(body),
      req.user.id,
    );
  }

  @Post(':id/approve')
  @RequirePermissions(PERMISSIONS.QUALITY_APPROVE)
  approve(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<RetestRequest> {
    const parsed = approveRetestRequestSchema.parse(body);
    return this.service.approveRetest(id, parsed.newExpiryDate, req.user.id);
  }
}

@Controller('quality')
export class QualityActionsController {
  constructor(private readonly service: QualityService) {}

  @Post('freeze-expired')
  @RequirePermissions(PERMISSIONS.QUALITY_MANAGE)
  freeze(@Req() req: AuthenticatedRequest): Promise<{ frozen: number }> {
    return this.service.freezeExpired(req.user.id);
  }
}

@Controller('coa-records')
export class CoaController {
  constructor(private readonly service: QualityService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.QUALITY_VIEW)
  list(): Promise<CoaRecord[]> {
    return this.service.listCoas();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.QUALITY_INSPECT)
  create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<CoaRecord> {
    return this.service.createCoa(createCoaRequestSchema.parse(body), req.user.id);
  }

  @Get(':id/pdf')
  @RequirePermissions(PERMISSIONS.QUALITY_VIEW)
  async pdf(@Param('id') id: string, @Res() res: Response): Promise<void> {
    const coa = await this.service.getCoa(id);
    const buffer = await this.service.coaPdf(id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${coa.coaNo}.pdf"`,
    );
    res.send(buffer);
  }
}
