import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import type { AuditActorType, AuditLogEntry } from './audit.types';

/**
 * Audit log writer (design §3, §8): appends one row to `audit_logs` for
 * every business write. The actor may be a human user or the future AI
 * service account — both are recorded the same way so AI execution stays
 * traceable and reviewable. Audit failures are logged but never break the
 * business write itself in Phase 1.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly db: DatabaseService) {}

  async record(entry: AuditLogEntry): Promise<void> {
    try {
      await this.db.query(
        `INSERT INTO audit_logs (actor_id, actor_type, action, entity, entity_id, before, after)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)`,
        [
          entry.actorId,
          entry.actorType,
          entry.action,
          entry.entity,
          entry.entityId,
          entry.before == null ? null : JSON.stringify(entry.before),
          entry.after == null ? null : JSON.stringify(entry.after),
        ],
      );
    } catch (err) {
      this.logger.error(
        `failed to write audit log (${entry.action} on ${entry.entity}): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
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
