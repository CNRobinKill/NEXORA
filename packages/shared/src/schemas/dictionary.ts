import { z } from 'zod';
import { entityStatusSchema } from '../common';

/**
 * Generic option categories (design 2026-12-04 §2). Two kinds share one
 * maintenance framework and one `allowInlineCreate` switch per category:
 *  - 'dictionary': the value itself is the whole information (currency,
 *    payment terms, incoterms, unit, packaging…) — stored as options of a
 *    dictionary type.
 *  - 'archive': the option stands for a full master record (supplier,
 *    manufacturer, warehouse, product) in its own table; the settings row
 *    only carries the category's name, switch and create-permission code.
 */

export const optionTypeSchema = z.object({
  code: z.string(),
  name: z.string(),
  kind: z.enum(['dictionary', 'archive']),
  allowInlineCreate: z.boolean(),
  /** Permission code an inline (or maintenance) creation must hold. */
  createPermission: z.string().nullable(),
});
export type OptionType = z.infer<typeof optionTypeSchema>;

export const updateOptionTypeRequestSchema = z.object({
  allowInlineCreate: z.boolean(),
});
export type UpdateOptionTypeRequest = z.infer<typeof updateOptionTypeRequestSchema>;

export const dictionaryOptionSchema = z.object({
  id: z.string().uuid(),
  typeCode: z.string(),
  code: z.string().nullable(),
  label: z.string(),
  sortOrder: z.number().int(),
  status: entityStatusSchema,
  remarks: z.string().nullable(),
  /** 'maintenance' = created in the maintenance UI, 'inline' = quick-created from a dropdown. */
  createdFrom: z.string(),
  createdAt: z.string(),
});
export type DictionaryOption = z.infer<typeof dictionaryOptionSchema>;

export const createDictionaryOptionRequestSchema = z.object({
  label: z.string().trim().min(1).max(200),
  code: z.string().trim().max(64).optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  remarks: z.string().trim().max(500).optional(),
  createdFrom: z.enum(['maintenance', 'inline']).default('maintenance'),
});
export type CreateDictionaryOptionRequest = z.infer<typeof createDictionaryOptionRequestSchema>;

export const updateDictionaryOptionRequestSchema = z.object({
  label: z.string().trim().min(1).max(200).optional(),
  code: z.string().trim().max(64).nullable().optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  remarks: z.string().trim().max(500).nullable().optional(),
  status: entityStatusSchema.optional(),
});
export type UpdateDictionaryOptionRequest = z.infer<typeof updateDictionaryOptionRequestSchema>;

/** Result of creating a dictionary option: an exact duplicate is returned, not re-created. */
export interface CreateDictionaryOptionResult {
  option: DictionaryOption;
  alreadyExists: boolean;
}

/** Pre-creation check used by the confirm dialog: exact hit + near matches to show first. */
export interface DictionaryOptionCheckResult {
  exact: DictionaryOption | null;
  similar: DictionaryOption[];
}
