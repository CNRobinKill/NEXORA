import { z } from 'zod';

/**
 * Standard version (2026-12-14) shared contracts: foundation, inventory &
 * lots, receiving, production, quality, sales & production cost. Follows
 * the house conventions — quantities are decimal strings on the wire,
 * statuses are server-driven enums, create and approve stay separate.
 */

const qty = z.string().regex(/^-?\d+(\.\d+)?$/, '数量必须是数字字符串');
const optQty = qty.optional().nullable();
const optText = z.string().trim().max(500).optional().nullable();
const uuid = z.string().uuid();

// ---------- Batch 1: foundation ----------

export const plantStatusSchema = z.enum(['enabled', 'disabled']);
export type PlantStatus = z.infer<typeof plantStatusSchema>;

export interface Plant {
  id: string;
  plantCode: string;
  name: string;
  address: string | null;
  status: PlantStatus;
  createdAt: string;
}

export const createPlantRequestSchema = z.object({
  plantCode: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(128),
  address: optText,
});
export type CreatePlantRequest = z.infer<typeof createPlantRequestSchema>;

export const updatePlantRequestSchema = createPlantRequestSchema.partial().extend({
  status: plantStatusSchema.optional(),
});
export type UpdatePlantRequest = z.infer<typeof updatePlantRequestSchema>;

export interface StockLocation {
  id: string;
  locationCode: string;
  warehouseId: string;
  warehouseName: string | null;
  plantId: string | null;
  zone: string | null;
  name: string | null;
  status: PlantStatus;
  createdAt: string;
}

export const createLocationRequestSchema = z.object({
  locationCode: z.string().trim().min(1).max(32),
  warehouseId: uuid,
  plantId: uuid.optional().nullable(),
  zone: optText,
  name: optText,
});
export type CreateLocationRequest = z.infer<typeof createLocationRequestSchema>;

export const updateLocationRequestSchema = createLocationRequestSchema.partial().extend({
  status: plantStatusSchema.optional(),
});
export type UpdateLocationRequest = z.infer<typeof updateLocationRequestSchema>;

export interface NumberingRule {
  docType: string;
  prefix: string;
  seqLength: number;
  description: string | null;
}

export interface Attachment {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType: string | null;
  bizType: string;
  bizId: string | null;
  uploadedBy: string | null;
  createdAt: string;
}

export const uploadAttachmentRequestSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().max(128).optional().nullable(),
  contentBase64: z.string().min(1),
  bizType: z.string().trim().min(1).max(64),
  bizId: uuid.optional().nullable(),
});
export type UploadAttachmentRequest = z.infer<typeof uploadAttachmentRequestSchema>;

// ---------- Batch 2: lots & inventory ----------

export const lotQcStatusSchema = z.enum(['pending', 'passed', 'frozen', 'concession', 'rejected']);
export type LotQcStatus = z.infer<typeof lotQcStatusSchema>;
export const lotStatusSchema = z.enum(['normal', 'depleted', 'expired_frozen', 'scrapped']);
export type LotStatus = z.infer<typeof lotStatusSchema>;

export interface Lot {
  id: string;
  lotNo: string;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  sourceType: string;
  sourceDocNo: string | null;
  supplierId: string | null;
  supplierBatchNo: string | null;
  manufacturerId: string | null;
  productionDate: string | null;
  expiryDate: string | null;
  retestDate: string | null;
  openedAt: string | null;
  openedExpiry: string | null;
  storageCondition: string | null;
  qcStatus: LotQcStatus;
  lotStatus: LotStatus;
  qtyOnHand: string;
  createdAt: string;
}

export const createLotRequestSchema = z.object({
  materialId: uuid,
  sourceType: z.string().trim().min(1).max(32).default('opening'),
  sourceDocNo: optText,
  supplierId: uuid.optional().nullable(),
  supplierBatchNo: optText,
  manufacturerId: uuid.optional().nullable(),
  productionDate: z.string().optional().nullable(),
  expiryDate: z.string().optional().nullable(),
  storageCondition: optText,
  qcStatus: lotQcStatusSchema.default('passed'),
  warehouseId: uuid,
  locationId: uuid.optional().nullable(),
  plantId: uuid.optional().nullable(),
  qty: qty,
  uom: z.string().trim().min(1).max(16),
});
export type CreateLotRequest = z.infer<typeof createLotRequestSchema>;

export const updateLotRequestSchema = z.object({
  qcStatus: lotQcStatusSchema.optional(),
  lotStatus: lotStatusSchema.optional(),
  retestDate: z.string().optional().nullable(),
  expiryDate: z.string().optional().nullable(),
  openedAt: z.string().optional().nullable(),
  openedExpiry: z.string().optional().nullable(),
});
export type UpdateLotRequest = z.infer<typeof updateLotRequestSchema>;

export interface InventoryBalance {
  id: string;
  plantId: string | null;
  warehouseId: string;
  warehouseName: string | null;
  locationId: string | null;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  lotId: string | null;
  lotNo: string | null;
  expiryDate: string | null;
  stockStatus: string;
  qtyOnHand: string;
  qtyReserved: string;
  qtyAvailable: string;
  uom: string;
}

export interface InventoryTransaction {
  id: string;
  txnNo: string;
  txnType: string;
  materialId: string;
  materialCode: string | null;
  lotId: string | null;
  lotNo: string | null;
  warehouseId: string;
  locationId: string | null;
  qty: string;
  uom: string;
  sourceDocType: string | null;
  sourceDocNo: string | null;
  reversalOfId: string | null;
  createdAt: string;
}

export const adjustStockRequestSchema = z.object({
  materialId: uuid,
  lotId: uuid.optional().nullable(),
  warehouseId: uuid,
  locationId: uuid.optional().nullable(),
  plantId: uuid.optional().nullable(),
  qty: qty,
  uom: z.string().trim().min(1).max(16),
  reason: z.string().trim().min(1).max(500),
});
export type AdjustStockRequest = z.infer<typeof adjustStockRequestSchema>;

export interface TransferOrder {
  id: string;
  transferNo: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  transferDate: string;
  status: string;
  remarks: string | null;
  items: TransferOrderItem[];
}
export interface TransferOrderItem {
  id: string;
  materialId: string;
  materialCode: string | null;
  lotId: string | null;
  lotNo: string | null;
  qty: string;
  uom: string;
}

export const createTransferRequestSchema = z.object({
  fromWarehouseId: uuid,
  toWarehouseId: uuid,
  remarks: optText,
  items: z
    .array(
      z.object({
        materialId: uuid,
        lotId: uuid.optional().nullable(),
        qty: qty,
        uom: z.string().trim().min(1).max(16),
      }),
    )
    .min(1),
});
export type CreateTransferRequest = z.infer<typeof createTransferRequestSchema>;

export interface StockCount {
  id: string;
  countNo: string;
  warehouseId: string;
  countDate: string;
  status: string;
  remarks: string | null;
  items: StockCountItem[];
}
export interface StockCountItem {
  id: string;
  materialId: string;
  materialCode: string | null;
  lotId: string | null;
  lotNo: string | null;
  bookQty: string;
  actualQty: string | null;
  diffQty: string | null;
  diffReason: string | null;
}

export const createStockCountRequestSchema = z.object({
  warehouseId: uuid,
  remarks: optText,
});
export type CreateStockCountRequest = z.infer<typeof createStockCountRequestSchema>;

export const submitStockCountRequestSchema = z.object({
  items: z.array(
    z.object({
      itemId: uuid,
      actualQty: qty,
      diffReason: optText,
    }),
  ),
});
export type SubmitStockCountRequest = z.infer<typeof submitStockCountRequestSchema>;

// ---------- Batch 3: receiving, purchase returns, supplier extras ----------

export interface GoodsReceipt {
  id: string;
  grNo: string;
  poId: string;
  poNo: string | null;
  supplierId: string | null;
  receiptDate: string;
  deliveryNoteNo: string | null;
  warehouseId: string;
  status: string;
  remarks: string | null;
  items: GoodsReceiptItem[];
}
export interface GoodsReceiptItem {
  id: string;
  poItemId: string | null;
  materialId: string | null;
  materialCode: string | null;
  productName: string;
  qtyReceived: string;
  supplierBatchNo: string | null;
  productionDate: string | null;
  expiryDate: string | null;
  lotId: string | null;
  lotNo: string | null;
  qcStatus: string;
  acceptedQty: string;
  rejectedQty: string;
  rejectReason: string | null;
  uom: string;
}

export const createGoodsReceiptRequestSchema = z.object({
  poId: uuid,
  warehouseId: uuid,
  deliveryNoteNo: optText,
  remarks: optText,
  items: z
    .array(
      z.object({
        poItemId: uuid,
        qtyReceived: qty,
        supplierBatchNo: optText,
        productionDate: z.string().optional().nullable(),
        expiryDate: z.string().optional().nullable(),
      }),
    )
    .min(1),
});
export type CreateGoodsReceiptRequest = z.infer<typeof createGoodsReceiptRequestSchema>;

export const acceptGoodsReceiptRequestSchema = z.object({
  items: z
    .array(
      z.object({
        itemId: uuid,
        acceptedQty: qty,
        rejectedQty: qty,
        rejectReason: optText,
      }),
    )
    .min(1),
});
export type AcceptGoodsReceiptRequest = z.infer<typeof acceptGoodsReceiptRequestSchema>;

export interface PurchaseReturn {
  id: string;
  returnNo: string;
  supplierId: string;
  receiptId: string | null;
  returnDate: string;
  reason: string | null;
  status: string;
  items: PurchaseReturnItem[];
}
export interface PurchaseReturnItem {
  id: string;
  materialId: string;
  materialCode: string | null;
  lotId: string | null;
  lotNo: string | null;
  qty: string;
  unitPrice: string;
  amount: string;
  uom: string;
}

export const createPurchaseReturnRequestSchema = z.object({
  supplierId: uuid,
  receiptId: uuid.optional().nullable(),
  reason: optText,
  items: z
    .array(
      z.object({
        materialId: uuid,
        lotId: uuid.optional().nullable(),
        qty: qty,
        unitPrice: qty,
        uom: z.string().trim().min(1).max(16),
      }),
    )
    .min(1),
});
export type CreatePurchaseReturnRequest = z.infer<typeof createPurchaseReturnRequestSchema>;

export interface SupplierContact {
  id: string;
  supplierId: string;
  name: string;
  role: string | null;
  phone: string | null;
  email: string | null;
  isPrimary: boolean;
}

export const createSupplierContactRequestSchema = z.object({
  name: z.string().trim().min(1).max(64),
  role: optText,
  phone: optText,
  email: optText,
  isPrimary: z.boolean().default(false),
});
export type CreateSupplierContactRequest = z.infer<typeof createSupplierContactRequestSchema>;

export interface SupplierCertificate {
  id: string;
  supplierId: string;
  certType: string;
  certNo: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  attachmentId: string | null;
  daysUntilExpiry: number | null;
  expiringSoon: boolean;
}

export const createSupplierCertificateRequestSchema = z.object({
  certType: z.string().trim().min(1).max(64),
  certNo: optText,
  issueDate: z.string().optional().nullable(),
  expiryDate: z.string().optional().nullable(),
  attachmentId: uuid.optional().nullable(),
});
export type CreateSupplierCertificateRequest = z.infer<
  typeof createSupplierCertificateRequestSchema
>;

export interface SupplierMaterial {
  id: string;
  supplierId: string;
  materialId: string;
  materialCode: string | null;
  manufacturerId: string | null;
  brand: string | null;
  supplierMaterialCode: string | null;
  certStatus: string;
  leadTimeDays: number | null;
  minOrderQty: string | null;
  validFrom: string | null;
  validTo: string | null;
}

export const createSupplierMaterialRequestSchema = z.object({
  supplierId: uuid,
  materialId: uuid,
  manufacturerId: uuid.optional().nullable(),
  brand: optText,
  supplierMaterialCode: optText,
  certStatus: z.enum(['certifying', 'certified', 'expired']).default('certified'),
  leadTimeDays: z.number().int().optional().nullable(),
  minOrderQty: optQty,
  validFrom: z.string().optional().nullable(),
  validTo: z.string().optional().nullable(),
});
export type CreateSupplierMaterialRequest = z.infer<typeof createSupplierMaterialRequestSchema>;

// ---------- Batch 4: BOM, recipes, production ----------

export interface Bom {
  id: string;
  bomNo: string;
  productMaterialId: string;
  productCode: string | null;
  bomLevel: string;
  version: string;
  baseQty: string;
  baseUom: string;
  status: string;
  validFrom: string | null;
  validTo: string | null;
  items: BomItem[];
}
export interface BomItem {
  id: string;
  componentMaterialId: string;
  componentCode: string | null;
  componentName: string | null;
  qtyPer: string;
  uom: string;
  calcType: string;
  targetRc: string | null;
  grossLength: string | null;
  grossWidth: string | null;
  netLength: string | null;
  netWidth: string | null;
  lossRateCut: string;
  lossRateProcess: string;
  lossRateLamination: string;
  isKeyMaterial: boolean;
  substituteGroup: string | null;
  issueMethod: string;
  remarks: string | null;
}

export const bomItemInputSchema = z.object({
  componentMaterialId: uuid,
  qtyPer: qty,
  uom: z.string().trim().min(1).max(16),
  calcType: z.enum(['fixed', 'rc_reverse']).default('fixed'),
  targetRc: optQty,
  grossLength: optQty,
  grossWidth: optQty,
  netLength: optQty,
  netWidth: optQty,
  lossRateCut: optQty,
  lossRateProcess: optQty,
  lossRateLamination: optQty,
  isKeyMaterial: z.boolean().default(false),
  substituteGroup: optText,
  issueMethod: z.string().trim().max(32).default('picking'),
  remarks: optText,
});
export type BomItemInput = z.infer<typeof bomItemInputSchema>;

export const createBomRequestSchema = z.object({
  productMaterialId: uuid,
  bomLevel: z.enum(['RESIN_MIX', 'PP', 'CCL']),
  version: z.string().trim().min(1).max(16).default('A'),
  baseQty: qty.default('1'),
  baseUom: z.string().trim().min(1).max(16),
  validFrom: z.string().optional().nullable(),
  validTo: z.string().optional().nullable(),
  items: z.array(bomItemInputSchema).default([]),
});
export type CreateBomRequest = z.infer<typeof createBomRequestSchema>;

export interface Recipe {
  id: string;
  recipeNo: string;
  productMaterialId: string;
  productCode: string | null;
  version: string;
  status: string;
  batchQty: string;
  targetViscosity: string | null;
  targetGelTime: string | null;
  targetSolidContent: string | null;
  potLifeMinutes: number | null;
  items: RecipeItem[];
}
export interface RecipeItem {
  id: string;
  componentMaterialId: string;
  componentCode: string | null;
  ratioPct: string | null;
  qtyPerBatch: string;
  tolerancePct: string | null;
  addSequence: number;
  remarks: string | null;
}

export const createRecipeRequestSchema = z.object({
  productMaterialId: uuid,
  version: z.string().trim().min(1).max(16).default('A'),
  batchQty: qty.default('100'),
  targetViscosity: optQty,
  targetGelTime: optQty,
  targetSolidContent: optQty,
  potLifeMinutes: z.number().int().optional().nullable(),
  items: z
    .array(
      z.object({
        componentMaterialId: uuid,
        ratioPct: optQty,
        qtyPerBatch: qty,
        tolerancePct: optQty,
        addSequence: z.number().int().default(1),
        remarks: optText,
      }),
    )
    .default([]),
});
export type CreateRecipeRequest = z.infer<typeof createRecipeRequestSchema>;

export interface WorkOrder {
  id: string;
  moNo: string;
  moType: string;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  planQty: string;
  completedQty: string;
  scrapQty: string;
  uom: string;
  bomId: string | null;
  bomVersion: string | null;
  recipeId: string | null;
  routingId: string | null;
  plantId: string | null;
  warehouseId: string | null;
  planStartDate: string | null;
  planEndDate: string | null;
  actualStartDate: string | null;
  actualEndDate: string | null;
  priority: number;
  salesOrderRef: string | null;
  status: string;
  picking: PickingSheet | null;
}

export interface PickingSheet {
  id: string;
  pickingNo: string;
  workOrderId: string;
  status: string;
  signedAttachmentId: string | null;
  pickerName: string | null;
  confirmedBy: string | null;
  confirmedAt: string | null;
  items: PickingItem[];
}
export interface PickingItem {
  id: string;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  qtyEstimated: string;
  qtyRequested: string;
  lossFactor: string;
  lotRecommendedId: string | null;
  lotRecommendedNo: string | null;
  lotActualId: string | null;
  qtyIssued: string;
  returnQty: string;
  uom: string;
  /** Trial version: PMC-designated lot/roll and the approval deduction. */
  designatedLotId: string | null;
  designatedLotNo: string | null;
  qtyTheoretical: string | null;
  qtyDeducted: string | null;
  packageQty: string | null;
}

export const createWorkOrderRequestSchema = z.object({
  materialId: uuid,
  moType: z.string().trim().max(32).default('standard'),
  planQty: qty,
  uom: z.string().trim().min(1).max(16),
  bomId: uuid.optional().nullable(),
  recipeId: uuid.optional().nullable(),
  routingId: uuid.optional().nullable(),
  plantId: uuid.optional().nullable(),
  warehouseId: uuid,
  planStartDate: z.string().optional().nullable(),
  planEndDate: z.string().optional().nullable(),
  priority: z.number().int().default(5),
  salesOrderRef: optText,
});
export type CreateWorkOrderRequest = z.infer<typeof createWorkOrderRequestSchema>;

export const modifyPickingRequestSchema = z.object({
  items: z.array(
    z.object({
      itemId: uuid,
      qtyRequested: qty,
      lotActualId: uuid.optional().nullable(),
    }),
  ),
});
export type ModifyPickingRequest = z.infer<typeof modifyPickingRequestSchema>;

export const completeWorkOrderRequestSchema = z.object({
  qty: qty,
  warehouseId: uuid.optional().nullable(),
  productionDate: z.string().optional().nullable(),
});
export type CompleteWorkOrderRequest = z.infer<typeof completeWorkOrderRequestSchema>;

export interface PlanSheet {
  id: string;
  planNo: string;
  workOrderId: string;
  moNo: string | null;
  createdAt: string;
}

export interface MixBatch {
  id: string;
  recipeId: string;
  recipeNo: string | null;
  workOrderId: string | null;
  mixLotId: string | null;
  mixLotNo: string | null;
  warehouseId: string;
  batchQty: string;
  actualViscosity: string | null;
  actualGelTime: string | null;
  actualSolidContent: string | null;
  ambientTemp: string | null;
  ambientHumidity: string | null;
  status: string;
  createdAt: string;
}

export const createMixBatchRequestSchema = z.object({
  recipeId: uuid,
  workOrderId: uuid.optional().nullable(),
  warehouseId: uuid,
  batchQty: qty,
  actualViscosity: optQty,
  actualGelTime: optQty,
  actualSolidContent: optQty,
  ambientTemp: optQty,
  ambientHumidity: optQty,
});
export type CreateMixBatchRequest = z.infer<typeof createMixBatchRequestSchema>;

export interface WorkCenter {
  id: string;
  code: string;
  name: string;
  plantId: string | null;
  centerType: string | null;
  status: string;
}
export interface Equipment {
  id: string;
  code: string;
  name: string;
  workCenterId: string | null;
  model: string | null;
  status: string;
  nextMaintenanceDate: string | null;
}

export const createWorkCenterRequestSchema = z.object({
  code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(128),
  plantId: uuid.optional().nullable(),
  centerType: optText,
});
export type CreateWorkCenterRequest = z.infer<typeof createWorkCenterRequestSchema>;

export const createEquipmentRequestSchema = z.object({
  code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(128),
  workCenterId: uuid.optional().nullable(),
  model: optText,
  nextMaintenanceDate: z.string().optional().nullable(),
});
export type CreateEquipmentRequest = z.infer<typeof createEquipmentRequestSchema>;

export interface Routing {
  id: string;
  routingNo: string;
  materialId: string | null;
  materialCode: string | null;
  version: string;
  status: string;
  validFrom: string | null;
  validTo: string | null;
  operations: RoutingOperation[];
}
export interface RoutingOperation {
  id: string;
  operationSeq: number;
  operationCode: string;
  operationName: string;
  workCenterId: string | null;
  standardTime: string | null;
  setupTime: string | null;
  isKeyOperation: boolean;
  qcGate: boolean;
  standardYield: string | null;
}

export const createRoutingRequestSchema = z.object({
  materialId: uuid.optional().nullable(),
  version: z.string().trim().min(1).max(16).default('A'),
  validFrom: z.string().optional().nullable(),
  validTo: z.string().optional().nullable(),
  operations: z
    .array(
      z.object({
        operationSeq: z.number().int(),
        operationCode: z.string().trim().min(1).max(32),
        operationName: z.string().trim().min(1).max(64),
        workCenterId: uuid.optional().nullable(),
        standardTime: optQty,
        setupTime: optQty,
        isKeyOperation: z.boolean().default(false),
        qcGate: z.boolean().default(false),
        standardYield: optQty,
      }),
    )
    .default([]),
});
export type CreateRoutingRequest = z.infer<typeof createRoutingRequestSchema>;

export interface ProcessRecord {
  id: string;
  workOrderId: string;
  operationId: string | null;
  operationCode: string | null;
  equipmentId: string | null;
  shiftCode: string | null;
  inputLotId: string | null;
  outputLotId: string | null;
  params: Record<string, unknown>;
  createdAt: string;
}

export const createProcessRecordRequestSchema = z.object({
  workOrderId: uuid,
  operationId: uuid.optional().nullable(),
  operationCode: optText,
  equipmentId: uuid.optional().nullable(),
  shiftCode: optText,
  inputLotId: uuid.optional().nullable(),
  outputLotId: uuid.optional().nullable(),
  params: z.record(z.unknown()).default({}),
});
export type CreateProcessRecordRequest = z.infer<typeof createProcessRecordRequestSchema>;

export const createShiftReportRequestSchema = z.object({
  workOrderId: uuid,
  operationId: uuid.optional().nullable(),
  shiftDate: z.string().optional().nullable(),
  shiftCode: optText,
  goodQty: optQty,
  scrapQty: optQty,
  scrapReason: optText,
  downtimeMinutes: z.number().int().optional().nullable(),
  downtimeReason: optText,
});
export type CreateShiftReportRequest = z.infer<typeof createShiftReportRequestSchema>;

export interface GenealogyEntry {
  outputLotId: string;
  outputLotNo: string | null;
  inputLotId: string;
  inputLotNo: string | null;
  workOrderId: string | null;
  moNo: string | null;
  qtyConsumed: string;
}

// ---------- Batch 5: quality ----------

export interface InspectionStandard {
  id: string;
  standardNo: string;
  name: string;
  scopeType: string;
  materialId: string | null;
  category: string | null;
  inspectionType: string;
  methodDefault: string;
  version: string;
  status: string;
  items: InspectionStandardItem[];
}
export interface InspectionStandardItem {
  id: string;
  itemCode: string;
  itemName: string;
  unit: string | null;
  specMin: string | null;
  specMax: string | null;
  targetValue: string | null;
  testFrequency: string;
  method: string | null;
  isRequired: boolean;
}

export const inspectionStandardItemInputSchema = z.object({
  itemCode: z.string().trim().min(1).max(64),
  itemName: z.string().trim().min(1).max(128),
  unit: optText,
  specMin: optQty,
  specMax: optQty,
  targetValue: optQty,
  testFrequency: z.string().trim().max(32).default('per_lot'),
  method: optText,
  isRequired: z.boolean().default(true),
});
export type InspectionStandardItemInput = z.infer<
  typeof inspectionStandardItemInputSchema
>;

export const createInspectionStandardRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  scopeType: z.enum(['material', 'category']).default('category'),
  materialId: uuid.optional().nullable(),
  category: optText,
  inspectionType: z.enum(['incoming', 'process', 'finished']),
  methodDefault: z.string().trim().max(64).default('IPC-TM-650'),
  version: z.string().trim().max(16).default('A'),
  items: z.array(inspectionStandardItemInputSchema).default([]),
});
export type CreateInspectionStandardRequest = z.infer<
  typeof createInspectionStandardRequestSchema
>;

export interface InspectionOrder {
  id: string;
  inspNo: string;
  inspectionType: string;
  sourceType: string | null;
  sourceId: string | null;
  materialId: string;
  materialCode: string | null;
  lotId: string | null;
  lotNo: string | null;
  standardId: string | null;
  sampleQty: string | null;
  status: string;
  conclusion: string | null;
  inspectorId: string | null;
  results: InspectionResult[];
  createdAt: string;
}
export interface InspectionResult {
  id: string;
  itemCode: string;
  itemName: string;
  measuredValue: string | null;
  unit: string | null;
  specMin: string | null;
  specMax: string | null;
  result: string | null;
  method: string | null;
}

export const createInspectionOrderRequestSchema = z.object({
  inspectionType: z.enum(['incoming', 'process', 'finished', 'retest']),
  sourceType: optText,
  sourceId: uuid.optional().nullable(),
  materialId: uuid,
  lotId: uuid.optional().nullable(),
  standardId: uuid.optional().nullable(),
  sampleQty: optQty,
});
export type CreateInspectionOrderRequest = z.infer<
  typeof createInspectionOrderRequestSchema
>;

export const submitInspectionResultsRequestSchema = z.object({
  conclusion: z.enum(['passed', 'concession', 'rejected']),
  results: z.array(
    z.object({
      itemCode: z.string().trim().min(1).max(64),
      measuredValue: optQty,
    }),
  ),
});
export type SubmitInspectionResultsRequest = z.infer<
  typeof submitInspectionResultsRequestSchema
>;

export interface NcrRecord {
  id: string;
  ncrNo: string;
  inspectionOrderId: string | null;
  lotId: string | null;
  materialId: string | null;
  defectDescription: string;
  disposition: string | null;
  status: string;
  createdAt: string;
}

export const createNcrRequestSchema = z.object({
  inspectionOrderId: uuid.optional().nullable(),
  lotId: uuid.optional().nullable(),
  materialId: uuid.optional().nullable(),
  defectDescription: z.string().trim().min(1).max(1000),
  disposition: z
    .enum(['return', 'scrap', 'rework', 'concession'])
    .optional()
    .nullable(),
});
export type CreateNcrRequest = z.infer<typeof createNcrRequestSchema>;

export interface RetestRequest {
  id: string;
  lotId: string;
  lotNo: string | null;
  reason: string | null;
  status: string;
  inspectionOrderId: string | null;
  newExpiryDate: string | null;
  createdAt: string;
}

export const createRetestRequestSchema = z.object({
  lotId: uuid,
  reason: optText,
});
export type CreateRetestRequest = z.infer<typeof createRetestRequestSchema>;

export const approveRetestRequestSchema = z.object({
  newExpiryDate: z.string().min(1),
});
export type ApproveRetestRequest = z.infer<typeof approveRetestRequestSchema>;

export interface CoaRecord {
  id: string;
  coaNo: string;
  lotId: string;
  lotNo: string | null;
  materialId: string;
  inspectionOrderId: string | null;
  deliveryNoteId: string | null;
  createdAt: string;
}

export const createCoaRequestSchema = z.object({
  lotId: uuid,
  inspectionOrderId: uuid.optional().nullable(),
  deliveryNoteId: uuid.optional().nullable(),
});
export type CreateCoaRequest = z.infer<typeof createCoaRequestSchema>;

// ---------- Batch 6: sales, customers, production cost ----------

export interface Customer {
  id: string;
  customerNo: string;
  name: string;
  shortName: string | null;
  unifiedCreditCode: string | null;
  region: string | null;
  industry: string | null;
  level: string | null;
  status: string;
  contacts: CustomerContact[];
  addresses: CustomerAddress[];
}
export interface CustomerContact {
  id: string;
  name: string;
  title: string | null;
  phone: string | null;
  email: string | null;
  isPrimary: boolean;
}
export interface CustomerAddress {
  id: string;
  addressType: string;
  address: string;
  contactName: string | null;
  contactPhone: string | null;
}

export const createCustomerRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  shortName: optText,
  unifiedCreditCode: optText,
  region: optText,
  industry: optText,
  level: optText,
  contacts: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(64),
        title: optText,
        phone: optText,
        email: optText,
        isPrimary: z.boolean().default(false),
      }),
    )
    .default([]),
  addresses: z
    .array(
      z.object({
        addressType: z.string().trim().max(32).default('delivery'),
        address: z.string().trim().min(1).max(300),
        contactName: optText,
        contactPhone: optText,
      }),
    )
    .default([]),
});
export type CreateCustomerRequest = z.infer<typeof createCustomerRequestSchema>;

export const createCustomerMaterialRequestSchema = z.object({
  customerId: uuid,
  materialId: uuid,
  customerMaterialCode: optText,
  customerMaterialName: optText,
});
export type CreateCustomerMaterialRequest = z.infer<
  typeof createCustomerMaterialRequestSchema
>;

export interface PriceList {
  id: string;
  priceNo: string;
  customerId: string | null;
  customerName: string | null;
  validFrom: string | null;
  validTo: string | null;
  status: string;
  items: PriceListItem[];
}
export interface PriceListItem {
  id: string;
  materialId: string;
  materialCode: string | null;
  unitPrice: string;
  currency: string;
  taxRate: string;
}

export const createPriceListRequestSchema = z.object({
  customerId: uuid.optional().nullable(),
  validFrom: z.string().optional().nullable(),
  validTo: z.string().optional().nullable(),
  items: z.array(
    z.object({
      materialId: uuid,
      unitPrice: qty,
      currency: z.string().trim().max(8).default('RMB'),
      taxRate: qty.default('13'),
    }),
  ),
});
export type CreatePriceListRequest = z.infer<typeof createPriceListRequestSchema>;

export interface SalesOrder {
  id: string;
  soNo: string;
  customerId: string;
  customerName: string | null;
  orderDate: string;
  deliveryDate: string | null;
  currency: string;
  taxRate: string;
  totalAmount: string;
  status: string;
  items: SalesOrderItem[];
}
export interface SalesOrderItem {
  id: string;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  qty: string;
  uom: string;
  unitPrice: string;
  amount: string;
  deliveredQty: string;
}

export const createSalesOrderRequestSchema = z.object({
  customerId: uuid,
  orderDate: z.string().optional().nullable(),
  deliveryDate: z.string().optional().nullable(),
  currency: z.string().trim().max(8).default('RMB'),
  taxRate: qty.default('13'),
  priceListId: uuid.optional().nullable(),
  items: z.array(
    z.object({
      materialId: uuid,
      qty: qty,
      uom: z.string().trim().min(1).max(16),
      unitPrice: qty.optional(),
    }),
  ),
});
export type CreateSalesOrderRequest = z.infer<typeof createSalesOrderRequestSchema>;

export interface DeliveryNote {
  id: string;
  dnNo: string;
  salesOrderId: string;
  soNo: string | null;
  customerId: string;
  warehouseId: string;
  deliveryDate: string;
  status: string;
  items: DeliveryNoteItem[];
}
export interface DeliveryNoteItem {
  id: string;
  salesOrderItemId: string | null;
  materialId: string;
  materialCode: string | null;
  lotId: string;
  lotNo: string | null;
  qty: string;
  coaRecordId: string | null;
}

export const createDeliveryNoteRequestSchema = z.object({
  salesOrderId: uuid,
  warehouseId: uuid,
  deliveryDate: z.string().optional().nullable(),
  items: z.array(
    z.object({
      salesOrderItemId: uuid.optional().nullable(),
      materialId: uuid,
      lotId: uuid,
      qty: qty,
      coaRecordId: uuid.optional().nullable(),
    }),
  ),
});
export type CreateDeliveryNoteRequest = z.infer<
  typeof createDeliveryNoteRequestSchema
>;

export interface SalesReturn {
  id: string;
  srNo: string;
  deliveryNoteId: string | null;
  customerId: string;
  warehouseId: string;
  status: string;
  items: Array<{
    id: string;
    materialId: string;
    lotId: string | null;
    qty: string;
    reason: string | null;
  }>;
}

export const createSalesReturnRequestSchema = z.object({
  deliveryNoteId: uuid.optional().nullable(),
  customerId: uuid,
  warehouseId: uuid,
  items: z.array(
    z.object({
      materialId: uuid,
      lotId: uuid.optional().nullable(),
      qty: qty,
      reason: optText,
    }),
  ),
});
export type CreateSalesReturnRequest = z.infer<
  typeof createSalesReturnRequestSchema
>;

export interface WorkOrderCost {
  workOrderId: string;
  moNo: string | null;
  materialCost: string;
  laborCost: string;
  overheadCost: string;
  totalCost: string;
  unitCost: string | null;
  lines: Array<{
    materialId: string;
    materialCode: string | null;
    lotId: string | null;
    qtyConsumed: string;
    unitPrice: string;
    amount: string;
    priceSource: string;
  }>;
}

// ---------- Trial version (2026-12-15): roll-PP glue rules, PMC, picking approval ----------

export interface GlueVariant {
  id: string;
  clothType: string;
  basisWeightG: string;
  rcPercent: string;
}

export interface GlueRecipeItem {
  seq: number;
  materialName: string;
  batchQty: string;
}

export interface GlueProduct {
  id: string;
  code: string;
  name: string;
  glueSystemName: string;
  solidContent: string;
  widthM: string;
  version: number;
  status: string;
  variants: GlueVariant[];
  recipeItems: GlueRecipeItem[];
  recipeTotal: string;
}

export const createTrialWorkOrderRequestSchema = z.object({
  productCode: z.string().trim().min(1).max(64),
  clothType: z.string().trim().min(1).max(32),
  rcPercent: qty,
  meters: qty,
  warehouseId: uuid,
  planStartDate: z.string().trim().max(10).optional().nullable(),
  planEndDate: z.string().trim().max(10).optional().nullable(),
  salesOrderRef: optText,
});
export type CreateTrialWorkOrderRequest = z.infer<typeof createTrialWorkOrderRequestSchema>;

export interface TrialWorkOrderLine {
  materialId: string;
  materialCode: string | null;
  materialName: string;
  kind: 'glass_cloth' | 'recipe';
  qty: string;
  qtySecondary: string | null;
  secondaryUom: string | null;
  uom: string;
}

export const designatePickingRequestSchema = z.object({
  items: z.array(
    z.object({
      itemId: uuid,
      lotId: uuid,
    }),
  ).min(1),
});
export type DesignatePickingRequest = z.infer<typeof designatePickingRequestSchema>;

export interface MaterialAttributeField {
  id: string;
  materialGroupId: string | null;
  category: string;
  fieldKey: string;
  label: string;
  fieldType: string;
  required: boolean;
  sortOrder: number;
}

export interface TrialWorkOrderResult {
  workOrder: WorkOrder;
  productCode: string;
  clothType: string;
  rcPercent: string;
  meters: string;
  glueTotalKg: string;
  ruleVersion: number;
  lines: TrialWorkOrderLine[];
}

export interface PurchaseHistoryCombo {
  supplierId: string | null;
  supplierName: string | null;
  materialId: string | null;
  materialCode: string | null;
  materialName: string;
  manufacturerId: string | null;
  manufacturerName: string | null;
  lastOrderDate: string | null;
  orderCount: number;
}
