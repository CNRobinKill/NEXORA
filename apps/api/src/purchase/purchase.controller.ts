import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  StreamableFile,
} from '@nestjs/common';
import {
  PERMISSIONS,
  type ApproveMaterialRequest,
  type ApprovePurchaseRequisitionRequest,
  type AvailablePrLine,
  type ActivateEnterpriseEntityRequest,
  type BillingProfile,
  type CreateArchiveResult,
  type CreateBillingProfileRequest,
  type CreateDeliveryWarehouseRequest,
  type CreateDictionaryOptionRequest,
  type CreateDictionaryOptionResult,
  type CreateEnterpriseEntityRequest,
  type CreateManufacturerRequest,
  type CreateMaterialGroupRequest,
  type CreateMaterialRequest,
  type CreatePurchaseOrderRequest,
  type CreatePurchaseRequisitionRequest,
  type CreateSupplierRequest,
  type DeliveryWarehouse,
  type DictionaryOption,
  type DictionaryOptionCheckResult,
  type EnterpriseEntity,
  type Manufacturer,
  type Material,
  type MaterialAttributeField,
  type MaterialDuplicateCheckResult,
  type MaterialGroup,
  type OptionType,
  type Paginated,
  type PaginationQuery,
  type PurchaseCategoryProfile,
  type PurchaseHistoryCombo,
  type PurchaseOrder,
  type PurchaseOrderListItem,
  type PurchaseRequisition,
  type PurchaseRequisitionListItem,
  type Supplier,
  type UpdateBillingProfileRequest,
  type UpdateCategoryProfileRequest,
  type UpdateDeliveryWarehouseRequest,
  type UpdateDictionaryOptionRequest,
  type UpdateEnterpriseEntityRequest,
  type UpdateManufacturerRequest,
  type UpdateMaterialGroupRequest,
  type UpdateMaterialRequest,
  type UpdateOptionTypeRequest,
  type UpdateSupplierRequest,
} from '@nexora/shared';
import { PurchaseOrdersService } from './purchase-orders.service';
import { DocumentPdfService } from './document-pdf.service';
import { PurchaseMasterDataService } from './purchase-master-data.service';
import { PurchaseRequisitionsService } from './purchase-requisitions.service';
import { DictionariesService } from './dictionaries.service';
import { MaterialsService } from './materials.service';
import { RequirePermissions } from '../auth/decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';

/**
 * Thin controllers (design §8): parsing + delegation only. Permission
 * enforcement is done by the global RBAC guard with the codes declared
 * here; `Idempotency-Key` is forwarded on creates, same as products.
 * Dictionary option writes are the one exception: which code applies
 * depends on the category in the URL, so DictionariesService enforces the
 * category's own create/update code per request.
 */
@Controller('purchase-orders')
export class PurchaseOrdersController {
  constructor(
    private readonly purchaseOrdersService: PurchaseOrdersService,
    private readonly documentPdfService: DocumentPdfService,
  ) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PURCHASE_VIEW)
  async list(@Query() query: PaginationQuery): Promise<Paginated<PurchaseOrderListItem>> {
    return this.purchaseOrdersService.list(query);
  }

  /**
   * Trial version: supplier × material × manufacturer combinations seen in
   * purchase history — selecting any one of the three on the PO form pulls
   * the other two from these combos.
   */
  @Get('history-combos')
  @RequirePermissions(PERMISSIONS.PURCHASE_VIEW)
  async historyCombos(
    @Query('supplierId') supplierId?: string,
    @Query('materialId') materialId?: string,
    @Query('manufacturerId') manufacturerId?: string,
  ): Promise<PurchaseHistoryCombo[]> {
    return this.purchaseOrdersService.historyCombos({ supplierId, materialId, manufacturerId });
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.PURCHASE_VIEW)
  async getById(@Param('id') id: string): Promise<PurchaseOrder> {
    return this.purchaseOrdersService.getById(id);
  }

  /** Server-generated A4 PDF of the persisted order (design 2026-12-06 §3). */
  @Get(':id/pdf')
  @RequirePermissions(PERMISSIONS.PURCHASE_VIEW)
  async pdf(@Param('id') id: string): Promise<StreamableFile> {
    const { filename, buffer } = await this.documentPdfService.purchaseOrderPdf(id);
    return new StreamableFile(buffer, {
      type: 'application/pdf',
      disposition: `attachment; filename="${filename}"`,
    });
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

  @Post(':id/submit')
  @RequirePermissions(PERMISSIONS.PURCHASE_CREATE)
  async submit(@Req() req: AuthenticatedRequest, @Param('id') id: string): Promise<PurchaseOrder> {
    return this.purchaseOrdersService.submitDraft(id, req.user.id);
  }

  @Post(':id/cancel')
  @RequirePermissions(PERMISSIONS.PURCHASE_CANCEL)
  async cancel(@Req() req: AuthenticatedRequest, @Param('id') id: string): Promise<PurchaseOrder> {
    return this.purchaseOrdersService.cancel(id, req.user.id);
  }
}

@Controller('purchase-requisitions')
export class PurchaseRequisitionsController {
  constructor(
    private readonly requisitionsService: PurchaseRequisitionsService,
    private readonly documentPdfService: DocumentPdfService,
  ) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PURCHASE_REQUISITION_VIEW)
  async list(
    @Query() query: PaginationQuery,
  ): Promise<Paginated<PurchaseRequisitionListItem>> {
    return this.requisitionsService.list(query);
  }

  /** Server-generated A4 PDF of the persisted requisition (design 2026-12-06 §3). */
  @Get(':id/pdf')
  @RequirePermissions(PERMISSIONS.PURCHASE_REQUISITION_VIEW)
  async pdf(@Param('id') id: string): Promise<StreamableFile> {
    const { filename, buffer } = await this.documentPdfService.purchaseRequisitionPdf(id);
    return new StreamableFile(buffer, {
      type: 'application/pdf',
      disposition: `attachment; filename="${filename}"`,
    });
  }

  /** Approved lines with remaining quantity — the PO create page's step 0. */
  @Get('available-lines')
  @RequirePermissions(PERMISSIONS.PURCHASE_REQUISITION_VIEW)
  async availableLines(): Promise<AvailablePrLine[]> {
    return this.requisitionsService.listAvailableLines();
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.PURCHASE_REQUISITION_VIEW)
  async getById(@Param('id') id: string): Promise<PurchaseRequisition> {
    return this.requisitionsService.getById(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PURCHASE_REQUISITION_CREATE)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreatePurchaseRequisitionRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<PurchaseRequisition> {
    return this.requisitionsService.create(body, req.user.id, idempotencyKey);
  }

  @Post(':id/submit')
  @RequirePermissions(PERMISSIONS.PURCHASE_REQUISITION_SUBMIT)
  async submit(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<PurchaseRequisition> {
    return this.requisitionsService.submit(id, req.user.id);
  }

  @Post(':id/approve')
  @RequirePermissions(PERMISSIONS.PURCHASE_REQUISITION_APPROVE)
  async approve(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: ApprovePurchaseRequisitionRequest,
  ): Promise<PurchaseRequisition> {
    return this.requisitionsService.approve(id, body, req.user.id);
  }

  @Post(':id/items/:itemId/close-remaining')
  @RequirePermissions(PERMISSIONS.PURCHASE_REQUISITION_APPROVE)
  async closeRemaining(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ): Promise<PurchaseRequisition> {
    return this.requisitionsService.closeRemaining(id, itemId, req.user.id);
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

  @Post()
  @RequirePermissions(PERMISSIONS.SUPPLIER_CREATE)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateSupplierRequest,
  ): Promise<CreateArchiveResult<Supplier>> {
    return this.masterDataService.createSupplier(body, req.user.id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.SUPPLIER_UPDATE)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateSupplierRequest,
  ): Promise<Supplier> {
    return this.masterDataService.updateSupplier(id, body, req.user.id);
  }
}

@Controller('manufacturers')
export class ManufacturersController {
  constructor(private readonly masterDataService: PurchaseMasterDataService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.MANUFACTURER_READ)
  async list(@Query() query: PaginationQuery): Promise<Paginated<Manufacturer>> {
    return this.masterDataService.listManufacturers(query);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.MANUFACTURER_CREATE)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateManufacturerRequest,
  ): Promise<CreateArchiveResult<Manufacturer>> {
    return this.masterDataService.createManufacturer(body, req.user.id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.MANUFACTURER_UPDATE)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateManufacturerRequest,
  ): Promise<Manufacturer> {
    return this.masterDataService.updateManufacturer(id, body, req.user.id);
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

  @Post()
  @RequirePermissions(PERMISSIONS.WAREHOUSE_CREATE)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateDeliveryWarehouseRequest,
  ): Promise<CreateArchiveResult<DeliveryWarehouse>> {
    return this.masterDataService.createDeliveryWarehouse(body, req.user.id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.WAREHOUSE_UPDATE)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateDeliveryWarehouseRequest,
  ): Promise<DeliveryWarehouse> {
    return this.masterDataService.updateDeliveryWarehouse(id, body, req.user.id);
  }
}

@Controller('enterprise-entities')
export class EnterpriseEntitiesController {
  constructor(private readonly masterDataService: PurchaseMasterDataService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ENTERPRISE_READ)
  async list(@Query() query: PaginationQuery): Promise<Paginated<EnterpriseEntity>> {
    return this.masterDataService.listEnterpriseEntities(query);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.ENTERPRISE_CREATE)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateEnterpriseEntityRequest,
  ): Promise<CreateArchiveResult<EnterpriseEntity>> {
    return this.masterDataService.createEnterpriseEntity(body, req.user.id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.ENTERPRISE_UPDATE)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateEnterpriseEntityRequest,
  ): Promise<EnterpriseEntity> {
    return this.masterDataService.updateEnterpriseEntity(id, body, req.user.id);
  }

  /**
   * Switch the single active （可用） enterprise entity (design 2026-12-11).
   * Guarded by enterprise:update; the service additionally requires the
   * body's confirmName to match the entity's full name exactly.
   */
  @Post(':id/activate')
  @RequirePermissions(PERMISSIONS.ENTERPRISE_UPDATE)
  async activate(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: ActivateEnterpriseEntityRequest,
  ): Promise<EnterpriseEntity> {
    return this.masterDataService.activateEnterpriseEntity(id, body, req.user.id);
  }
}

@Controller('billing-profiles')
export class BillingProfilesController {
  constructor(private readonly masterDataService: PurchaseMasterDataService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.BILLING_READ)
  async list(@Query() query: PaginationQuery): Promise<Paginated<BillingProfile>> {
    return this.masterDataService.listBillingProfiles(query);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.BILLING_CREATE)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateBillingProfileRequest,
  ): Promise<CreateArchiveResult<BillingProfile>> {
    return this.masterDataService.createBillingProfile(body, req.user.id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.BILLING_UPDATE)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateBillingProfileRequest,
  ): Promise<BillingProfile> {
    return this.masterDataService.updateBillingProfile(id, body, req.user.id);
  }
}

/**
 * Material master data (design 2026-12-14): profiles and groups are the
 * category scaffolding; materials themselves run the draft → pending →
 * active approval lifecycle plus the pending-change approval for major
 * edits. One permission code per action, approve separate from create.
 */
@Controller('materials')
export class MaterialsController {
  constructor(private readonly materialsService: MaterialsService) {}

  @Get('profiles')
  @RequirePermissions(PERMISSIONS.MATERIAL_VIEW)
  async profiles(): Promise<PurchaseCategoryProfile[]> {
    return this.materialsService.listProfiles();
  }

  @Patch('profiles/:category')
  @RequirePermissions(PERMISSIONS.DICTIONARY_UPDATE)
  async updateProfile(
    @Req() req: AuthenticatedRequest,
    @Param('category') category: string,
    @Body() body: UpdateCategoryProfileRequest,
  ): Promise<PurchaseCategoryProfile> {
    return this.materialsService.updateProfile(category, body, req.user.id);
  }

  @Get('groups')
  @RequirePermissions(PERMISSIONS.MATERIAL_VIEW)
  async groups(@Query('category') category?: string): Promise<MaterialGroup[]> {
    return this.materialsService.listGroups(category);
  }

  @Post('groups')
  @RequirePermissions(PERMISSIONS.MATERIAL_EDIT)
  async createGroup(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateMaterialGroupRequest,
  ): Promise<MaterialGroup> {
    return this.materialsService.createGroup(body, req.user.id);
  }

  @Patch('groups/:id')
  @RequirePermissions(PERMISSIONS.MATERIAL_EDIT)
  async updateGroup(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateMaterialGroupRequest,
  ): Promise<MaterialGroup> {
    return this.materialsService.updateGroup(id, body, req.user.id);
  }

  /** Selector source for PR/PO line editors: active materials only. */
  @Get('active')
  @RequirePermissions(PERMISSIONS.MATERIAL_VIEW)
  async active(): Promise<Material[]> {
    return this.materialsService.listActive();
  }

  @Get('check-duplicate')
  @RequirePermissions(PERMISSIONS.MATERIAL_VIEW)
  async checkDuplicate(
    @Query('name') name: string,
    @Query('specModel') specModel?: string,
    @Query('manufacturerId') manufacturerId?: string,
    @Query('excludeId') excludeId?: string,
  ): Promise<MaterialDuplicateCheckResult> {
    return this.materialsService.checkDuplicate(name ?? '', specModel, manufacturerId, excludeId);
  }

  @Get()
  @RequirePermissions(PERMISSIONS.MATERIAL_VIEW)
  async list(
    @Query() query: PaginationQuery & { category?: string },
  ): Promise<Paginated<Material>> {
    return this.materialsService.list(query);
  }

  /** Trial version: category attribute field set driving the material form. */
  @Get('attribute-fields')
  @RequirePermissions(PERMISSIONS.MATERIAL_VIEW)
  async attributeFields(
    @Query('groupId') groupId?: string,
  ): Promise<MaterialAttributeField[]> {
    return this.materialsService.listAttributeFields(groupId);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.MATERIAL_VIEW)
  async getById(@Param('id') id: string): Promise<Material> {
    return this.materialsService.getById(id);
  }

  /**
   * Secret mapping view: the original factory material number. Gated by its
   * own permission code and audit-logged on every read.
   */
  @Get(':id/original-factory-no')
  @RequirePermissions(PERMISSIONS.MATERIAL_VIEW_ORIGINAL_NO)
  async originalFactoryNo(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<{ materialId: string; materialCode: string; originalFactoryNo: string | null }> {
    return this.materialsService.getOriginalFactoryNo(id, req.user.id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.MATERIAL_CREATE)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateMaterialRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<Material> {
    return this.materialsService.create(body, req.user.id, idempotencyKey);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.MATERIAL_EDIT)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateMaterialRequest,
  ): Promise<Material> {
    return this.materialsService.update(id, body, req.user.id);
  }

  @Post(':id/submit')
  @RequirePermissions(PERMISSIONS.MATERIAL_SUBMIT)
  async submit(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<Material> {
    return this.materialsService.submit(id, req.user.id);
  }

  @Post(':id/approve')
  @RequirePermissions(PERMISSIONS.MATERIAL_APPROVE)
  async approve(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: ApproveMaterialRequest,
  ): Promise<Material> {
    return this.materialsService.approve(id, body, req.user.id);
  }

  @Delete(':id')
  @RequirePermissions(PERMISSIONS.MATERIAL_EDIT)
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<{ id: string; deleted: boolean }> {
    return this.materialsService.remove(id, req.user.id);
  }
}

@Controller('option-types')
export class OptionTypesController {
  constructor(private readonly dictionariesService: DictionariesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.DICTIONARY_READ)
  async list(): Promise<OptionType[]> {
    return this.dictionariesService.listTypes();
  }

  @Patch(':code')
  @RequirePermissions(PERMISSIONS.DICTIONARY_UPDATE)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('code') code: string,
    @Body() body: UpdateOptionTypeRequest,
  ): Promise<OptionType> {
    return this.dictionariesService.updateType(code, body, req.user.id);
  }
}

@Controller('dictionaries')
export class DictionariesController {
  constructor(private readonly dictionariesService: DictionariesService) {}

  @Get(':typeCode/options')
  @RequirePermissions(PERMISSIONS.DICTIONARY_READ)
  async list(
    @Param('typeCode') typeCode: string,
    @Query() query: PaginationQuery,
  ): Promise<Paginated<DictionaryOption>> {
    return this.dictionariesService.listOptions(typeCode, query);
  }

  @Get(':typeCode/options/check')
  @RequirePermissions(PERMISSIONS.DICTIONARY_READ)
  async check(
    @Param('typeCode') typeCode: string,
    @Query('label') label: string,
  ): Promise<DictionaryOptionCheckResult> {
    return this.dictionariesService.checkOption(typeCode, label ?? '');
  }

  @Post(':typeCode/options')
  async create(
    @Req() req: AuthenticatedRequest,
    @Param('typeCode') typeCode: string,
    @Body() body: CreateDictionaryOptionRequest,
  ): Promise<CreateDictionaryOptionResult> {
    // No route-level code: the category's own create code is enforced in
    // the service (it differs per dictionary type in general).
    return this.dictionariesService.createOption(typeCode, body, req.user.id, req.user.permissions);
  }

  @Patch(':typeCode/options/:id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('typeCode') typeCode: string,
    @Param('id') id: string,
    @Body() body: UpdateDictionaryOptionRequest,
  ): Promise<DictionaryOption> {
    return this.dictionariesService.updateOption(
      typeCode,
      id,
      body,
      req.user.id,
      req.user.permissions,
    );
  }
}
