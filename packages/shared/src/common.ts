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
