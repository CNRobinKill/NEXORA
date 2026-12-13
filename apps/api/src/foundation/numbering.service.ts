import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../db/database.service';

type Executor = Pick<DatabaseService, 'queryOne'>;

function clientExecutor(client: PoolClient): Executor {
  return {
    queryOne: async <T extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      params: unknown[] = [],
    ): Promise<T | null> => {
      const result = await client.query(text, params as unknown[]);
      return (result.rows[0] as T) ?? null;
    },
  } as Executor;
}

/**
 * Document & lot numbering (design §9): every generated number comes from
 * numbering_rules + numbering_counters so formats are data, not code.
 * Counters are per (doc_type, segment, business date) and increment inside
 * the caller's transaction when a client is passed.
 */
@Injectable()
export class NumberingService {
  constructor(private readonly db: DatabaseService) {}

  private today(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  }

  /** Next number: PREFIX-YYYYMMDD-SEQ (prefix defaults from the rule). */
  async next(
    docType: string,
    opts: { segment?: string; prefix?: string; client?: PoolClient } = {},
  ): Promise<string> {
    const segment = opts.segment ?? '';
    const bizDate = this.today();
    const run = async (q: Executor): Promise<string> => {
      const rule = await q.queryOne<{ prefix: string; seq_length: number }>(
        'SELECT prefix, seq_length FROM numbering_rules WHERE doc_type = $1',
        [docType],
      );
      const prefix = opts.prefix ?? rule?.prefix ?? docType.toUpperCase();
      const seqLength = rule?.seq_length ?? 3;
      const counter = await q.queryOne<{ current_seq: number }>(
        `INSERT INTO numbering_counters (doc_type, segment, biz_date, current_seq)
         VALUES ($1, $2, $3, 1)
         ON CONFLICT (doc_type, segment, biz_date)
         DO UPDATE SET current_seq = numbering_counters.current_seq + 1
         RETURNING current_seq`,
        [docType, segment, bizDate],
      );
      const seq = String(counter?.current_seq ?? 1).padStart(seqLength, '0');
      return prefix ? `${prefix}-${bizDate}-${seq}` : `${bizDate}-${seq}`;
    };
    if (opts.client) return run(clientExecutor(opts.client));
    return this.db.transaction((client) => run(clientExecutor(client)));
  }

  /** Lot number: GROUPCODE-YYYYMMDD-SEQ (design §12.1). */
  async nextLotNo(groupCode: string, client?: PoolClient): Promise<string> {
    return this.next('lot', { segment: groupCode, prefix: groupCode, client });
  }
}
