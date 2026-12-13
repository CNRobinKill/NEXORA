import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  Req,
  StreamableFile,
} from '@nestjs/common';
import {
  PERMISSIONS,
  type Attachment,
  type CreateLocationRequest,
  type CreatePlantRequest,
  type NumberingRule,
  type Paginated,
  type PaginationQuery,
  type Plant,
  type StockLocation,
  type UpdateLocationRequest,
  type UpdatePlantRequest,
  type UploadAttachmentRequest,
} from '@nexora/shared';
import { FoundationService } from './foundation.service';
import { RequirePermissions } from '../auth/decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';

@Controller('plants')
export class PlantsController {
  constructor(private readonly service: FoundationService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PLANT_READ)
  async list(@Query() query: PaginationQuery): Promise<Paginated<Plant>> {
    return this.service.listPlants(query);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PLANT_CREATE)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreatePlantRequest,
  ): Promise<Plant> {
    return this.service.createPlant(body, req.user.id);
  }

  @Put(':id')
  @RequirePermissions(PERMISSIONS.PLANT_UPDATE)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdatePlantRequest,
  ): Promise<Plant> {
    return this.service.updatePlant(id, body, req.user.id);
  }
}

@Controller('locations')
export class LocationsController {
  constructor(private readonly service: FoundationService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.LOCATION_READ)
  async list(@Query() query: PaginationQuery): Promise<Paginated<StockLocation>> {
    return this.service.listLocations(query);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.LOCATION_CREATE)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateLocationRequest,
  ): Promise<StockLocation> {
    return this.service.createLocation(body, req.user.id);
  }

  @Put(':id')
  @RequirePermissions(PERMISSIONS.LOCATION_UPDATE)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateLocationRequest,
  ): Promise<StockLocation> {
    return this.service.updateLocation(id, body, req.user.id);
  }
}

@Controller('numbering-rules')
export class NumberingRulesController {
  constructor(private readonly service: FoundationService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PLANT_READ)
  async list(): Promise<NumberingRule[]> {
    return this.service.listNumberingRules();
  }
}

@Controller('attachments')
export class AttachmentsController {
  constructor(private readonly service: FoundationService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ATTACHMENT_READ)
  async list(
    @Query('bizType') bizType: string,
    @Query('bizId') bizId?: string,
  ): Promise<Attachment[]> {
    return this.service.listAttachments(bizType, bizId);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.ATTACHMENT_UPLOAD)
  async upload(
    @Req() req: AuthenticatedRequest,
    @Body() body: UploadAttachmentRequest,
  ): Promise<Attachment> {
    return this.service.uploadAttachment(body, req.user.id);
  }

  @Get(':id/download')
  @RequirePermissions(PERMISSIONS.ATTACHMENT_READ)
  async download(@Param('id') id: string): Promise<StreamableFile> {
    const { fileName, buffer } = await this.service.downloadAttachment(id);
    return new StreamableFile(buffer, {
      disposition: `attachment; filename="${encodeURIComponent(fileName)}"`,
    });
  }
}
