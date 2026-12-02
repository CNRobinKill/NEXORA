import { z } from 'zod';
import { entityStatusSchema } from '../common';

/**
 * Master-data: product (design §4). First zod schema example for the
 * master-data module; money fields are decimal strings at the API boundary
 * (stored as numeric(18,2) in the database — never floats, design §2).
 */
export const productSchema = z.object({
  id: z.string().uuid(),
  sku: z.string(),
  name: z.string(),
  spec: z.string().nullable(),
  unit: z.string(),
  barcode: z.string().nullable(),
  categoryId: z.string().uuid().nullable(),
  defaultPurchasePrice: z.string().nullable(),
  defaultSalePrice: z.string().nullable(),
  status: entityStatusSchema,
});
export type Product = z.infer<typeof productSchema>;

export const createProductRequestSchema = z.object({
  sku: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(200),
  spec: z.string().trim().max(200).optional(),
  unit: z.string().trim().min(1).max(16),
  barcode: z.string().trim().max(64).optional(),
  categoryId: z.string().uuid().optional(),
  // Decimal-as-string so no float ever carries money across the API.
  defaultPurchasePrice: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'must be a decimal with at most 2 places')
    .optional(),
  defaultSalePrice: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'must be a decimal with at most 2 places')
    .optional(),
});
export type CreateProductRequest = z.infer<typeof createProductRequestSchema>;

export const updateProductRequestSchema = createProductRequestSchema.partial().omit({ sku: true });
export type UpdateProductRequest = z.infer<typeof updateProductRequestSchema>;
