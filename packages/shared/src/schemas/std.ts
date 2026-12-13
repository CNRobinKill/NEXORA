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
