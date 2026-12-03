import { z } from 'zod';

/** Common columns every business table carries (design §2). */
export interface BaseEntity {
  id: string; // uuid
  createdAt: string; // ISO timestamp (created_at)
  updatedAt: string; // ISO timestamp (updated_at)
  deletedAt: string | null; // soft delete (deleted_at)
  createdBy: string | null;
}

/** Document tables additionally carry a generated doc_no and a status (design §2). */
export interface BaseDocument extends BaseEntity {
  docNo: string; // e.g. PO20261126-0001
  status: string; // state-machine field; transitions only via service methods
}

export const entityStatusSchema = z.enum(['enabled', 'disabled']);
export type EntityStatus = z.infer<typeof entityStatusSchema>;

/**
 * Normalized form of a dropdown option / master-data name, used for the
 * duplicate check before an inline creation (design 2026-12-04 §2.2):
 * trims, converts full-width ASCII to half-width, collapses whitespace and
 * lowercases Latin letters — so "ＲＭＢ", " RMB " and "rmb" are one option.
 */
export function normalizeOptionName(value: string): string {
  return value
    .trim()
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/　/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}
