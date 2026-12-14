import { z } from 'zod';
import { entityStatusSchema } from '../common';

/**
 * Purchasing: suppliers, delivery warehouses and purchase orders
 * (PO design 2026-12-04, from the real FG-20261024-1 purchase order).
 * Money/quantity fields are decimal strings at the API boundary, exactly
 * like products — quantities up to 4 dp, money up to 2 dp.
 */

const quantityString = z
  .string()
  .regex(/^\d+(\.\d{1,4})?$/, 'quantity must be a decimal with at most 4 places');
const moneyString = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'money must be a decimal with at most 2 places');
const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD');

export const supplierSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  address: z.string().nullable(),
  contactName: z.string().nullable(),
  contactPhone: z.string().nullable(),
  contactEmail: z.string().nullable(),
  manufacturerName: z.string().nullable(),
  status: entityStatusSchema,
  /** True when the record was quick-created from a dropdown with minimal fields （待补全）. */
  incomplete: z.boolean(),
  createdFrom: z.string(),
});
export type Supplier = z.infer<typeof supplierSchema>;

export const deliveryWarehouseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  address: z.string(),
  consigneeCompany: z.string().nullable(),
  consigneeName: z.string().nullable(),
  consigneePhone: z.string().nullable(),
  status: entityStatusSchema,
  incomplete: z.boolean(),
  createdFrom: z.string(),
});
export type DeliveryWarehouse = z.infer<typeof deliveryWarehouseSchema>;

export const manufacturerSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  address: z.string().nullable(),
  contactName: z.string().nullable(),
  contactPhone: z.string().nullable(),
  contactEmail: z.string().nullable(),
  status: entityStatusSchema,
  incomplete: z.boolean(),
  createdFrom: z.string(),
});
export type Manufacturer = z.infer<typeof manufacturerSchema>;

/** Archive write requests. `quickCreate` = dropdown quick-create: name only, flagged incomplete. */
export const createSupplierRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  address: z.string().trim().max(300).optional(),
  contactName: z.string().trim().max(100).optional(),
  contactPhone: z.string().trim().max(64).optional(),
  contactEmail: z.string().trim().max(200).optional(),
  manufacturerName: z.string().trim().max(200).optional(),
  quickCreate: z.boolean().default(false),
  createdFrom: z.enum(['maintenance', 'inline']).default('maintenance'),
});
export type CreateSupplierRequest = z.infer<typeof createSupplierRequestSchema>;

export const updateSupplierRequestSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  address: z.string().trim().max(300).nullable().optional(),
  contactName: z.string().trim().max(100).nullable().optional(),
  contactPhone: z.string().trim().max(64).nullable().optional(),
  contactEmail: z.string().trim().max(200).nullable().optional(),
  manufacturerName: z.string().trim().max(200).nullable().optional(),
  status: entityStatusSchema.optional(),
  /** Set false when the maintenance UI has completed a quick-created record. */
  incomplete: z.boolean().optional(),
});
export type UpdateSupplierRequest = z.infer<typeof updateSupplierRequestSchema>;

export const createManufacturerRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  address: z.string().trim().max(300).optional(),
  contactName: z.string().trim().max(100).optional(),
  contactPhone: z.string().trim().max(64).optional(),
  contactEmail: z.string().trim().max(200).optional(),
  quickCreate: z.boolean().default(false),
  createdFrom: z.enum(['maintenance', 'inline']).default('maintenance'),
});
export type CreateManufacturerRequest = z.infer<typeof createManufacturerRequestSchema>;

export const updateManufacturerRequestSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  address: z.string().trim().max(300).nullable().optional(),
  contactName: z.string().trim().max(100).nullable().optional(),
  contactPhone: z.string().trim().max(64).nullable().optional(),
  contactEmail: z.string().trim().max(200).nullable().optional(),
  status: entityStatusSchema.optional(),
  incomplete: z.boolean().optional(),
});
export type UpdateManufacturerRequest = z.infer<typeof updateManufacturerRequestSchema>;

export const createDeliveryWarehouseRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  address: z.string().trim().max(300).optional(),
  consigneeCompany: z.string().trim().max(200).optional(),
  consigneeName: z.string().trim().max(100).optional(),
  consigneePhone: z.string().trim().max(64).optional(),
  quickCreate: z.boolean().default(false),
  createdFrom: z.enum(['maintenance', 'inline']).default('maintenance'),
});
export type CreateDeliveryWarehouseRequest = z.infer<typeof createDeliveryWarehouseRequestSchema>;

export const updateDeliveryWarehouseRequestSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  address: z.string().trim().max(300).optional(),
  consigneeCompany: z.string().trim().max(200).nullable().optional(),
  consigneeName: z.string().trim().max(100).nullable().optional(),
  consigneePhone: z.string().trim().max(64).nullable().optional(),
  status: entityStatusSchema.optional(),
  incomplete: z.boolean().optional(),
});
export type UpdateDeliveryWarehouseRequest = z.infer<typeof updateDeliveryWarehouseRequestSchema>;

/** Result of creating an archive record: an exact duplicate is returned, not re-created. */
export interface CreateArchiveResult<T> {
  record: T;
  alreadyExists: boolean;
}

// ---------------------------------------------------------------------------
// Enterprise entities + billing profiles (design 2026-12-10)
// ---------------------------------------------------------------------------

/**
 * Our own enterprise entities （企业主体）: the buyer letterheads that appear
 * on purchase orders. Exactly one entity is `isActive` （当前可用主体） at
 * any time (design 2026-12-11); PO creation snapshots it as the buyer when
 * the request does not carry explicit buyer fields (BUYER_DEFAULT is the
 * last-resort fallback). The active flag is NOT settable through create or
 * update — switching goes through the dedicated activate endpoint, which
 * requires typing the entity's full name as confirmation.
 */
export const enterpriseEntitySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  address: z.string().nullable(),
  contactName: z.string().nullable(),
  contactPhone: z.string().nullable(),
  contactEmail: z.string().nullable(),
  /** Unified social credit code （统一社会信用代码）. */
  taxNo: z.string().nullable(),
  isActive: z.boolean(),
  status: entityStatusSchema,
  incomplete: z.boolean(),
  createdFrom: z.string(),
});
export type EnterpriseEntity = z.infer<typeof enterpriseEntitySchema>;

export const createEnterpriseEntityRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  address: z.string().trim().max(300).optional(),
  contactName: z.string().trim().max(100).optional(),
  contactPhone: z.string().trim().max(64).optional(),
  contactEmail: z.string().trim().max(200).optional(),
  taxNo: z.string().trim().max(64).optional(),
  quickCreate: z.boolean().default(false),
  createdFrom: z.enum(['maintenance', 'inline']).default('maintenance'),
});
export type CreateEnterpriseEntityRequest = z.infer<typeof createEnterpriseEntityRequestSchema>;

export const updateEnterpriseEntityRequestSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  address: z.string().trim().max(300).nullable().optional(),
  contactName: z.string().trim().max(100).nullable().optional(),
  contactPhone: z.string().trim().max(64).nullable().optional(),
  contactEmail: z.string().trim().max(200).nullable().optional(),
  taxNo: z.string().trim().max(64).nullable().optional(),
  status: entityStatusSchema.optional(),
  incomplete: z.boolean().optional(),
});
export type UpdateEnterpriseEntityRequest = z.infer<typeof updateEnterpriseEntityRequestSchema>;

/**
 * Activate request (design 2026-12-11): the caller must retype the entity's
 * full name; the server compares it (trimmed) against the stored name and
 * refuses with 400 on any mismatch, so activation is never a stray click.
 */
export const activateEnterpriseEntityRequestSchema = z.object({
  confirmName: z.string(),
});
export type ActivateEnterpriseEntityRequest = z.infer<typeof activateEnterpriseEntityRequestSchema>;

/** Who a billing profile belongs to: one of our entities, or a supplier. */
export const billingOwnerKindSchema = z.enum(['enterprise', 'supplier']);
export type BillingOwnerKind = z.infer<typeof billingOwnerKindSchema>;

/** 增值税专用发票 (special) vs 普通发票 (general). */
export const invoiceTypeSchema = z.enum(['special', 'general']);
export type InvoiceType = z.infer<typeof invoiceTypeSchema>;

export const billingProfileSchema = z.object({
  id: z.string().uuid(),
  ownerKind: billingOwnerKindSchema,
  ownerId: z.string().uuid(),
  /** Display snapshot of the owner's name at write time. */
  ownerName: z.string(),
  /** 开票抬头 (invoice title). */
  title: z.string(),
  /** 纳税人识别号 (mandatory since design 2026-12-11; column is NOT NULL). */
  taxNo: z.string(),
  address: z.string().nullable(),
  phone: z.string().nullable(),
  bankName: z.string().nullable(),
  bankAccount: z.string().nullable(),
  invoiceType: invoiceTypeSchema,
  recipientEmail: z.string().nullable(),
  remarks: z.string().nullable(),
  status: entityStatusSchema,
  incomplete: z.boolean(),
  createdFrom: z.string(),
});
export type BillingProfile = z.infer<typeof billingProfileSchema>;

export const createBillingProfileRequestSchema = z.object({
  ownerKind: billingOwnerKindSchema,
  ownerId: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  /** 纳税人识别号 is required on create (design 2026-12-11). */
  taxNo: z.string().trim().min(1).max(64),
  address: z.string().trim().max(300).optional(),
  phone: z.string().trim().max(64).optional(),
  bankName: z.string().trim().max(200).optional(),
  bankAccount: z.string().trim().max(64).optional(),
  invoiceType: invoiceTypeSchema.default('special'),
  recipientEmail: z.string().trim().max(200).optional(),
  remarks: z.string().trim().max(500).optional(),
  quickCreate: z.boolean().default(false),
  createdFrom: z.enum(['maintenance', 'inline']).default('maintenance'),
});
export type CreateBillingProfileRequest = z.infer<typeof createBillingProfileRequestSchema>;

export const updateBillingProfileRequestSchema = z.object({
  ownerKind: billingOwnerKindSchema.optional(),
  ownerId: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(200).optional(),
  /**
   * 纳税人识别号 on update (design 2026-12-11): omitting it leaves the stored
   * value untouched, but it can never be cleared — an empty/blank string (or
   * null) fails validation with 400 instead of blanking the column.
   */
  taxNo: z.string().trim().min(1).max(64).optional(),
  address: z.string().trim().max(300).nullable().optional(),
  phone: z.string().trim().max(64).nullable().optional(),
  bankName: z.string().trim().max(200).nullable().optional(),
  bankAccount: z.string().trim().max(64).nullable().optional(),
  invoiceType: invoiceTypeSchema.optional(),
  recipientEmail: z.string().trim().max(200).nullable().optional(),
  remarks: z.string().trim().max(500).nullable().optional(),
  status: entityStatusSchema.optional(),
  incomplete: z.boolean().optional(),
});
export type UpdateBillingProfileRequest = z.infer<typeof updateBillingProfileRequestSchema>;

/** Default buyer entity (广东复高新材料有限公司) from the real PO header. */
export const BUYER_DEFAULT = {
  buyerCompanyName: '广东复高新材料有限公司',
  buyerAddress: '广州市番禺区东环街汪波三街南3号2栋301房之二',
  buyerContactName: '龚俊辉',
  buyerContactPhone: '15002017180',
  buyerContactEmail: null as string | null,
} as const;

export const PAYMENT_TERMS_OPTIONS = [
  '票到发货',
  '款到发货',
  '先款后货',
  '当月结',
  '月结30天',
  '现金+银承',
  '银承',
] as const;

export const INCOTERMS_OPTIONS = ['DDP 买方指定仓库', 'DDP', 'DAP', 'FOB', 'EXW', 'CIF'] as const;

export const QUALITY_DOCS_OPTIONS = ['COA', 'MSDS', '检测报告'] as const;

export const purchaseOrderStatusSchema = z.enum([
  'draft',
  'submitted',
  'confirmed',
  'partially_received',
  'completed',
  'cancelled',
]);
export type PurchaseOrderStatus = z.infer<typeof purchaseOrderStatusSchema>;

export const purchaseOrderItemSchema = z.object({
  id: z.string().uuid(),
  lineNo: z.number().int(),
  productId: z.string().uuid().nullable(),
  productName: z.string(),
  specGrade: z.string().nullable(),
  casNo: z.string().nullable(),
  packaging: z.string().nullable(),
  quantity: z.string(),
  unit: z.string(),
  unitPriceTaxIncluded: z.string(),
  amountTaxIncluded: z.string(),
  lineDeliveryDate: z.string().nullable(),
  /** PR traceability (design 2026-12-04 §1.3): null for lines not sourced from a requisition. */
  sourcePrId: z.string().uuid().nullable(),
  sourcePrItemId: z.string().uuid().nullable(),
  sourcePrNo: z.string().nullable(),
  /** Material master-data link (design 2026-12-14): code is a snapshot; status is live. */
  materialId: z.string().uuid().nullable(),
  materialCode: z.string().nullable(),
  materialStatus: z.string().nullable(),
  /** Manufacturer of this line's goods (trial version: a PO-line attribute,
   * NOT a requisition or material-master attribute). */
  manufacturerId: z.string().uuid().nullable(),
  manufacturerName: z.string().nullable(),
  /** Receiving progress (batch 3): received / accepted / stocked quantities. */
  receivedQty: z.string().default('0.0000'),
  acceptedQty: z.string().default('0.0000'),
  stockedQty: z.string().default('0.0000'),
});
export type PurchaseOrderItem = z.infer<typeof purchaseOrderItemSchema>;

export const purchaseOrderSchema = z.object({
  id: z.string().uuid(),
  poNo: z.string(),
  orderDate: z.string(),
  currency: z.string(),
  incoterms: z.string().nullable(),
  paymentTerms: z.string().nullable(),
  expectedDeliveryDate: z.string().nullable(),
  taxRate: z.string(),
  totalAmount: z.string(),
  totalAmountInWords: z.string(),
  status: purchaseOrderStatusSchema,
  supplierId: z.string().uuid().nullable(),
  sellerCompanyName: z.string().nullable(),
  sellerAddress: z.string().nullable(),
  sellerContactName: z.string().nullable(),
  sellerContactPhone: z.string().nullable(),
  sellerContactEmail: z.string().nullable(),
  buyerCompanyName: z.string(),
  buyerAddress: z.string().nullable(),
  buyerContactName: z.string().nullable(),
  buyerContactPhone: z.string().nullable(),
  buyerContactEmail: z.string().nullable(),
  deliveryWarehouseId: z.string().uuid().nullable(),
  deliveryWarehouseName: z.string().nullable(),
  deliveryWarehouseAddress: z.string().nullable(),
  deliveryConsigneeCompany: z.string().nullable(),
  deliveryConsigneeName: z.string().nullable(),
  deliveryConsigneePhone: z.string().nullable(),
  remarksCustom: z.string().nullable(),
  qualityDocsRequired: z.array(z.string()),
  /** 'pr' when at least one line is sourced from an approved requisition; 'none' = direct PO. */
  sourceType: z.enum(['pr', 'none']),
  /** Required on submit when sourceType is 'none' (direct PO without a requisition). */
  noPrReason: z.string().nullable(),
  createdBy: z.string().uuid().nullable(),
  createdAt: z.string(),
  items: z.array(purchaseOrderItemSchema),
});
export type PurchaseOrder = z.infer<typeof purchaseOrderSchema>;

/** List view: same header fields, without the line items. */
export type PurchaseOrderListItem = Omit<PurchaseOrder, 'items'>;

export const createPurchaseOrderItemRequestSchema = z.object({
  productId: z.string().uuid().optional(),
  productName: z.string().trim().max(200).default(''),
  specGrade: z.string().trim().max(200).optional(),
  casNo: z.string().trim().max(64).optional(),
  packaging: z.string().trim().max(100).optional(),
  quantity: quantityString,
  unit: z.string().trim().min(1).max(16).default('kg'),
  unitPriceTaxIncluded: moneyString,
  lineDeliveryDate: dateString.optional(),
  /** When set, this line is sourced from that approved purchase-requisition line. */
  sourcePrItemId: z.string().uuid().optional(),
  /** Material master-data link (design 2026-12-14): active or draft materials only. */
  materialId: z.string().uuid().optional(),
  manufacturerId: z.string().uuid().optional(),
  manufacturerName: z.string().trim().max(200).optional(),
});
export type CreatePurchaseOrderItemRequest = z.infer<typeof createPurchaseOrderItemRequestSchema>;

/**
 * Create request. The schema is deliberately permissive: a draft may be
 * incomplete (saved wide), while `status: 'submitted'` triggers the strict
 * business validation in the service (supplier, warehouse, ≥1 valid line).
 */
export const createPurchaseOrderRequestSchema = z.object({
  status: z.enum(['draft', 'submitted']).default('draft'),
  orderDate: dateString.optional(),
  currency: z.string().trim().min(1).max(8).default('RMB'),
  incoterms: z.string().trim().max(100).optional(),
  paymentTerms: z.string().trim().max(100).optional(),
  expectedDeliveryDate: dateString.optional(),
  taxRate: moneyString.default('13'),
  supplierId: z.string().uuid().optional(),
  sellerCompanyName: z.string().trim().max(200).optional(),
  sellerAddress: z.string().trim().max(300).optional(),
  sellerContactName: z.string().trim().max(100).optional(),
  sellerContactPhone: z.string().trim().max(64).optional(),
  sellerContactEmail: z.string().trim().max(200).optional(),
  buyerCompanyName: z.string().trim().max(200).optional(),
  buyerAddress: z.string().trim().max(300).optional(),
  buyerContactName: z.string().trim().max(100).optional(),
  buyerContactPhone: z.string().trim().max(64).optional(),
  buyerContactEmail: z.string().trim().max(200).optional(),
  deliveryWarehouseId: z.string().uuid().optional(),
  deliveryWarehouseAddress: z.string().trim().max(300).optional(),
  deliveryConsigneeCompany: z.string().trim().max(200).optional(),
  deliveryConsigneeName: z.string().trim().max(100).optional(),
  deliveryConsigneePhone: z.string().trim().max(64).optional(),
  remarksCustom: z.string().trim().max(500).optional(),
  qualityDocsRequired: z.array(z.string().trim().max(32)).default([]),
  /** Required when submitting a PO whose lines carry no requisition source. */
  noPrReason: z.string().trim().max(500).optional(),
  items: z.array(createPurchaseOrderItemRequestSchema).default([]),
});
export type CreatePurchaseOrderRequest = z.infer<typeof createPurchaseOrderRequestSchema>;

// ---------------------------------------------------------------------------
// Purchase requisitions (design 2026-12-04 §1)
// ---------------------------------------------------------------------------

export const purchaseRequisitionStatusSchema = z.enum([
  'draft',
  'pending',
  'approved',
  'rejected',
  'returned',
  'cancelled',
]);
export type PurchaseRequisitionStatus = z.infer<typeof purchaseRequisitionStatusSchema>;

/** Per-line fulfilment, always computed by the server from ordered vs requested. */
export const prLineStatusSchema = z.enum([
  'not_ordered',
  'partially_ordered',
  'fully_ordered',
  'closed',
]);
export type PrLineStatus = z.infer<typeof prLineStatusSchema>;

export const prLinkedOrderSchema = z.object({
  poId: z.string().uuid(),
  poNo: z.string(),
  poStatus: purchaseOrderStatusSchema,
  quantity: z.string(),
});
export type PrLinkedOrder = z.infer<typeof prLinkedOrderSchema>;

export const purchaseRequisitionItemSchema = z.object({
  id: z.string().uuid(),
  lineNo: z.number().int(),
  productId: z.string().uuid().nullable(),
  productName: z.string(),
  specGrade: z.string().nullable(),
  manufacturerId: z.string().uuid().nullable(),
  manufacturerName: z.string().nullable(),
  quantityRequested: z.string(),
  quantityOrdered: z.string(),
  quantityRemaining: z.string(),
  unit: z.string(),
  estimatedUnitPrice: z.string().nullable(),
  suggestedSupplierId: z.string().uuid().nullable(),
  suggestedSupplierName: z.string().nullable(),
  needDate: z.string().nullable(),
  remarks: z.string().nullable(),
  lineStatus: prLineStatusSchema,
  linkedOrders: z.array(prLinkedOrderSchema),
  /** Material master-data link (design 2026-12-14): code is a snapshot; status is live. */
  materialId: z.string().uuid().nullable(),
  materialCode: z.string().nullable(),
  materialStatus: z.string().nullable(),
});
export type PurchaseRequisitionItem = z.infer<typeof purchaseRequisitionItemSchema>;

export const purchaseRequisitionSchema = z.object({
  id: z.string().uuid(),
  prNo: z.string(),
  requesterId: z.string().uuid().nullable(),
  requesterName: z.string().nullable(),
  department: z.string().nullable(),
  requestDate: z.string(),
  expectedDate: z.string().nullable(),
  purpose: z.string().nullable(),
  status: purchaseRequisitionStatusSchema,
  approverId: z.string().uuid().nullable(),
  approverName: z.string().nullable(),
  decidedAt: z.string().nullable(),
  approvalComment: z.string().nullable(),
  createdBy: z.string().uuid().nullable(),
  createdAt: z.string(),
  items: z.array(purchaseRequisitionItemSchema),
});
export type PurchaseRequisition = z.infer<typeof purchaseRequisitionSchema>;

/** List view: same header fields, without the line items. */
export type PurchaseRequisitionListItem = Omit<PurchaseRequisition, 'items'>;

export const createPurchaseRequisitionItemRequestSchema = z.object({
  productId: z.string().uuid().optional(),
  productName: z.string().trim().max(200).default(''),
  specGrade: z.string().trim().max(200).optional(),
  manufacturerId: z.string().uuid().optional(),
  manufacturerName: z.string().trim().max(200).optional(),
  quantity: quantityString,
  unit: z.string().trim().min(1).max(16).default('kg'),
  estimatedUnitPrice: moneyString.optional(),
  suggestedSupplierId: z.string().uuid().optional(),
  needDate: dateString.optional(),
  remarks: z.string().trim().max(500).optional(),
  /** Material master-data link (design 2026-12-14): active or draft materials only. */
  materialId: z.string().uuid().optional(),
});
export type CreatePurchaseRequisitionItemRequest = z.infer<
  typeof createPurchaseRequisitionItemRequestSchema
>;

/**
 * Create request. Like purchase orders, a draft may be incomplete; creating
 * with `status: 'pending'` (or submitting later) triggers strict validation
 * in the service (≥1 line, every line named with quantity > 0).
 */
export const createPurchaseRequisitionRequestSchema = z.object({
  status: z.enum(['draft', 'pending']).default('draft'),
  department: z.string().trim().max(100).optional(),
  requestDate: dateString.optional(),
  expectedDate: dateString.optional(),
  purpose: z.string().trim().max(500).optional(),
  items: z.array(createPurchaseRequisitionItemRequestSchema).default([]),
});
export type CreatePurchaseRequisitionRequest = z.infer<
  typeof createPurchaseRequisitionRequestSchema
>;

export const approvePurchaseRequisitionRequestSchema = z.object({
  decision: z.enum(['approved', 'rejected', 'returned']),
  comment: z.string().trim().max(500).optional(),
});
export type ApprovePurchaseRequisitionRequest = z.infer<
  typeof approvePurchaseRequisitionRequestSchema
>;

/** One approved, not-yet-fully-ordered requisition line, offered in the PO create page. */
export const availablePrLineSchema = z.object({
  prId: z.string().uuid(),
  prNo: z.string(),
  prItemId: z.string().uuid(),
  requestDate: z.string(),
  department: z.string().nullable(),
  purpose: z.string().nullable(),
  productId: z.string().uuid().nullable(),
  productName: z.string(),
  specGrade: z.string().nullable(),
  manufacturerName: z.string().nullable(),
  unit: z.string(),
  quantityRequested: z.string(),
  quantityOrdered: z.string(),
  quantityRemaining: z.string(),
  needDate: z.string().nullable(),
  materialId: z.string().uuid().nullable(),
  materialCode: z.string().nullable(),
  materialStatus: z.string().nullable(),
});
export type AvailablePrLine = z.infer<typeof availablePrLineSchema>;
