import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { hash, Algorithm } from '@node-rs/argon2';
import { DatabaseService } from './database.service';
import { MIGRATIONS } from './migrations';
import { DELIVERY_WAREHOUSE_SEEDS, PERMISSION_SEEDS, ROLE_SEEDS, SUPPLIER_SEEDS } from './seed';

/**
 * Runs migrations and the idempotent seed at API startup (design §6: the api
 * container auto-runs migration + seed). Seed inserts use ON CONFLICT DO
 * NOTHING / DO UPDATE only for descriptive fields, so restarts never reset
 * passwords, role assignments made from the UI, or business data.
 */
@Injectable()
export class MigrationService implements OnModuleInit {
  private readonly logger = new Logger(MigrationService.name);

  constructor(private readonly db: DatabaseService) {}

  async onModuleInit(): Promise<void> {
    await this.waitForDatabase();
    await this.runMigrations();
    await this.runSeed();
  }

  private async waitForDatabase(): Promise<void> {
    for (let attempt = 1; attempt <= 30; attempt += 1) {
      try {
        await this.db.query('SELECT 1');
        return;
      } catch (err) {
        if (attempt === 30) throw err;
        this.logger.warn(`database not ready (attempt ${attempt}/30), retrying in 2s`);
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }

  private async runMigrations(): Promise<void> {
    await this.db.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         id TEXT PRIMARY KEY,
         applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
       )`,
    );
    for (const migration of MIGRATIONS) {
      const existing = await this.db.queryOne('SELECT id FROM schema_migrations WHERE id = $1', [
        migration.id,
      ]);
      if (existing) continue;
      await this.db.transaction(async (client) => {
        await client.query(migration.sql);
        await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [migration.id]);
      });
      this.logger.log(`applied migration ${migration.id}`);
    }
  }

  private async runSeed(): Promise<void> {
    // Permissions: insert all codes; refresh name/module on conflict.
    for (const perm of PERMISSION_SEEDS) {
      await this.db.query(
        `INSERT INTO permissions (code, name, module) VALUES ($1, $2, $3)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, module = EXCLUDED.module,
           updated_at = now()`,
        [perm.code, perm.name, perm.module],
      );
    }

    // Roles + their seeded permission sets. Only applied when the role has
    // no role_permissions rows yet, so UI-made assignments survive restarts.
    for (const role of ROLE_SEEDS) {
      const row = await this.db.queryOne<{ id: string }>(
        `INSERT INTO roles (code, name, description) VALUES ($1, $2, $3)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name,
           description = EXCLUDED.description, updated_at = now()
         RETURNING id`,
        [role.code, role.name, role.description],
      );
      if (!row) continue;
      const assigned = await this.db.queryOne<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM role_permissions WHERE role_id = $1',
        [row.id],
      );
      if (assigned && Number(assigned.count) > 0) continue;
      const codes =
        role.permissions === 'ALL' ? PERMISSION_SEEDS.map((p) => p.code) : role.permissions;
      for (const code of codes) {
        await this.db.query(
          `INSERT INTO role_permissions (role_id, permission_id)
           SELECT $1, id FROM permissions WHERE code = $2
           ON CONFLICT DO NOTHING`,
          [row.id, code],
        );
      }
    }

    await this.seedPurchaseMasterData();
    await this.seedAdmin();
  }

  /**
   * Purchasing master data (suppliers + delivery warehouses) from the PO
   * design seeds. Idempotent: keyed on the unique name, existing rows —
   * including any later edits — are left untouched.
   */
  private async seedPurchaseMasterData(): Promise<void> {
    for (const supplier of SUPPLIER_SEEDS) {
      await this.db.query(
        `INSERT INTO suppliers (name, address, contact_name, contact_email, manufacturer_name)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT (name) DO NOTHING`,
        [supplier.name, supplier.address, supplier.contactName, supplier.contactEmail, supplier.manufacturerName],
      );
    }
    for (const warehouse of DELIVERY_WAREHOUSE_SEEDS) {
      await this.db.query(
        `INSERT INTO delivery_warehouses (name, address, consignee_company, consignee_name, consignee_phone)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT (name) DO NOTHING`,
        [warehouse.name, warehouse.address, warehouse.consigneeCompany, warehouse.consigneeName, warehouse.consigneePhone],
      );
    }
  }

  /**
   * Seed the initial administrator. The password comes from the
   * SEED_ADMIN_PASSWORD environment variable (set only in the deployment's
   * untracked .env); it is never logged and never stored in the repo.
   * If the admin already exists its password is left untouched.
   */
  private async seedAdmin(): Promise<void> {
    const existing = await this.db.queryOne('SELECT id FROM users WHERE username = $1', ['admin']);
    if (existing) return;
    const password = process.env.SEED_ADMIN_PASSWORD;
    if (!password) {
      throw new Error(
        'SEED_ADMIN_PASSWORD is not set: refusing to create the initial admin with an unknown password',
      );
    }
    const passwordHash = await hash(password, { algorithm: Algorithm.Argon2id });
    const admin = await this.db.queryOne<{ id: string }>(
      `INSERT INTO users (username, password_hash, display_name, status, must_change_password)
       VALUES ($1, $2, $3, 'enabled', true) RETURNING id`,
      ['admin', passwordHash, '系统管理员'],
    );
    if (admin) {
      await this.db.query(
        `INSERT INTO user_roles (user_id, role_id)
         SELECT $1, id FROM roles WHERE code = 'admin' ON CONFLICT DO NOTHING`,
        [admin.id],
      );
    }
    this.logger.log('seeded initial admin user (password taken from SEED_ADMIN_PASSWORD env)');
  }
}
