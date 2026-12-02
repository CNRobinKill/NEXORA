/**
 * Shape of an `audit_logs` row (design §3, §8 — audit from the first module).
 * `actorType` distinguishes a human user from the future AI service account;
 * both go through the same permission codes and the same log.
 */
export type AuditActorType = 'user' | 'ai_service_account' | 'system';

export interface AuditLogEntry {
  actorId: string;
  actorType: AuditActorType;
  /** e.g. 'product:create' — reuse the permission code as the action name. */
  action: string;
  entity: string;
  entityId: string | null;
  before: unknown; // JSONB snapshot before the change (null on create)
  after: unknown; // JSONB snapshot after the change (null on delete)
}

/**
 * Shape of the reserved `approvals` table (design §8): used by humans in
 * Phase 1, reused later when an AI initiates an action and a human approves.
 */
export interface Approval {
  id: string;
  entity: string; // linked document type, e.g. 'purchase_order'
  entityId: string;
  requestedBy: string; // user id or AI service account id
  requestedByType: AuditActorType;
  approverId: string | null;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  decidedAt: string | null;
}
