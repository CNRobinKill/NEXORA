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
});
export type DeliveryWarehouse = z.infer<typeof deliveryWarehouseSchema>;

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
  items: z.array(createPurchaseOrderItemRequestSchema).default([]),
});
export type CreatePurchaseOrderRequest = z.infer<typeof createPurchaseOrderRequestSchema>;
