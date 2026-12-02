import { Injectable } from '@nestjs/common';
import type { AuditActorType, AuditLogEntry } from './audit.types';

/**
 * STUB — audit log writer (design §3, §8). Not implemented in the skeleton:
 * no database is wired up yet, so entries are accepted and dropped.
 *
 * Planned behaviour: append one row to `audit_logs` for every business
 * write, inside the same transaction as the write itself. The actor may be
 * a human user or the future AI service account — both are recorded the
 * same way so AI execution stays traceable and reviewable.
 */
@Injectable()
export class AuditService {
  async record(entry: AuditLogEntry): Promise<void> {
    void entry;
    // TODO(module-1): INSERT INTO audit_logs (...) within the caller's transaction.
  }

  /** Convenience helper until call sites adopt the full entry shape. */
  async recordAction(
    actorId: string,
    actorType: AuditActorType,
    action: string,
    entity: string,
    entityId: string | null,
  ): Promise<void> {
    await this.record({ actorId, actorType, action, entity, entityId, before: null, after: null });
  }
}
