import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { hash, Algorithm } from '@node-rs/argon2';
import { normalizeOptionName } from '@nexora/shared';
import { DatabaseService } from './database.service';
import { MIGRATIONS } from './migrations';
import {
  ARCHIVE_TYPE_SEEDS,
  CATEGORY_PROFILE_SEEDS,
  DELIVERY_WAREHOUSE_SEEDS,
  DICTIONARY_OPTION_SEEDS,
  DICTIONARY_TYPE_SEEDS,
  ENTERPRISE_ENTITY_SEEDS,
  MATERIAL_GROUP_SEEDS,
  ONE_TIME_ROLE_GRANTS,
  PERMISSION_SEEDS,
  ROLE_SEEDS,
  SUPPLIER_SEEDS,
} from './seed';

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
    await this.seedDictionaries();
    await this.seedMaterialMasterData();
    await this.seedTrialAttributeFields();
    await this.syncAdminRolePermissions();
    await this.applyOneTimeRoleGrants();
    await this.seedAdmin();
  }

  /**
   * Trial version (2026-12-15): category attribute field sets. The glass
   * cloth group requires 等级 (grade) and 布种 (cloth type); glue/chemical
   * groups deliberately get NO grade field — fields not in the set are
   * neither shown on the form nor validated. Insert-only, keyed on
   * (group, field_key).
   */
  private async seedTrialAttributeFields(): Promise<void> {
    const gb = await this.db.queryOne<{ id: string }>(
      `SELECT id FROM material_groups WHERE category = 'raw_material' AND code = 'GB'`,
    );
    if (gb) {
      const fields = [
        { key: 'grade', label: '等级', required: true, sort: 1 },
        { key: 'cloth_type', label: '布种', required: true, sort: 2 },
      ];
      for (const f of fields) {
        await this.db.query(
          `INSERT INTO material_attribute_fields
             (material_group_id, category, field_key, label, required, sort_order)
           VALUES ($1, 'raw_material', $2, $3, $4, $5)
           ON CONFLICT (material_group_id, field_key) DO NOTHING`,
          [gb.id, f.key, f.label, f.required, f.sort],
        );
      }
    }
  }

  /**
   * Dictionary + archive-category seeds (design 2026-12-04 §2). Types are
   * upserted on descriptive fields only — `allow_inline_create` is an
   * admin-owned switch and is never reset by a restart. Options insert
   * only; edits/disables made in the maintenance UI survive.
   */
  private async seedDictionaries(): Promise<void> {
    for (const type of DICTIONARY_TYPE_SEEDS) {
      await this.db.query(
        `INSERT INTO dictionary_types (code, name, create_permission, sort_order)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name,
           create_permission = EXCLUDED.create_permission, sort_order = EXCLUDED.sort_order,
           updated_at = now()`,
        [type.code, type.name, type.createPermission, type.sortOrder],
      );
      const options = DICTIONARY_OPTION_SEEDS[type.code] ?? [];
      for (const [index, label] of options.entries()) {
        await this.db.query(
          `INSERT INTO dictionary_options (type_code, label, normalized_label, sort_order)
           VALUES ($1, $2, $3, $4) ON CONFLICT (type_code, normalized_label) DO NOTHING`,
          [type.code, label, normalizeOptionName(label), index + 1],
        );
      }
    }
    for (const type of ARCHIVE_TYPE_SEEDS) {
      await this.db.query(
        `INSERT INTO archive_type_settings (code, name, create_permission, sort_order)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name,
           create_permission = EXCLUDED.create_permission, sort_order = EXCLUDED.sort_order,
           updated_at = now()`,
        [type.code, type.name, type.createPermission, type.sortOrder],
      );
    }
  }

  /**
   * Material master data seeds (design 2026-12-14): category profiles and
   * material groups are insert-only — defaults an admin later edits in the
   * maintenance UI are never overwritten by a restart.
   */
  private async seedMaterialMasterData(): Promise<void> {
    for (const profile of CATEGORY_PROFILE_SEEDS) {
      await this.db.query(
        `INSERT INTO purchase_category_profiles (
           category, category_name, code_prefix,
           default_is_stock_managed, default_is_mrp, default_is_bom_allowed,
           default_is_batch_managed, default_is_serial_managed,
           default_is_quality_inspection, default_is_asset,
           default_valuation_method, default_tax_rate, processes, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14)
         ON CONFLICT (category) DO NOTHING`,
        [
          profile.category,
          profile.categoryName,
          profile.codePrefix,
          profile.defaults.stock,
          profile.defaults.mrp,
          profile.defaults.bom,
          profile.defaults.batch,
          profile.defaults.serial,
          profile.defaults.qc,
          profile.defaults.asset,
          profile.valuationMethod,
          profile.taxRate,
          JSON.stringify(profile.processes),
          profile.sortOrder,
        ],
      );
    }
    for (const group of MATERIAL_GROUP_SEEDS) {
      await this.db.query(
        `INSERT INTO material_groups (category, code, name, sort_order, remarks)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT (category, code) DO NOTHING`,
        [group.category, group.code, group.name, group.sortOrder, group.remarks ?? null],
      );
    }
  }

  /**
   * The admin role is defined as "all permissions" (seed description), so
   * codes added by later modules are granted to it on every startup —
   * otherwise a deployed admin would silently lack new modules' codes
   * because the generic role seed only applies to empty roles.
   */
  private async syncAdminRolePermissions(): Promise<void> {
    await this.db.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
       WHERE r.code = 'admin' AND r.deleted_at IS NULL
       ON CONFLICT DO NOTHING`,
    );
  }

  /**
   * One-time grants of brand-new codes to existing roles (recorded in
   * seed_grants). Runs exactly once per grant key, so permission
   * assignments an admin later changes in the UI are never overwritten.
   */
  private async applyOneTimeRoleGrants(): Promise<void> {
    for (const grant of ONE_TIME_ROLE_GRANTS) {
      const done = await this.db.queryOne('SELECT grant_key FROM seed_grants WHERE grant_key = $1', [
        grant.key,
      ]);
      if (done) continue;
      await this.db.transaction(async (client) => {
        for (const code of grant.codes) {
          await client.query(
            `INSERT INTO role_permissions (role_id, permission_id)
             SELECT r.id, p.id FROM roles r, permissions p
             WHERE r.code = $1 AND p.code = $2 AND r.deleted_at IS NULL
             ON CONFLICT DO NOTHING`,
            [grant.roleCode, code],
          );
        }
        await client.query('INSERT INTO seed_grants (grant_key) VALUES ($1)', [grant.key]);
      });
      this.logger.log(`applied one-time role grant ${grant.key}`);
    }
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
    // Active enterprise entity （广东复高， design 2026-12-10; activation
    // model 2026-12-11): the first seed starts out as the active （可用）
    // subject — the buyer letterhead for new purchase orders. Deployed
    // databases keep whatever activation state they already have
    // (migration 0005 carried is_default over to is_active).
    for (const [index, entity] of ENTERPRISE_ENTITY_SEEDS.entries()) {
      await this.db.query(
        `INSERT INTO enterprise_entities (name, address, contact_name, contact_phone, contact_email, is_active)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (name) DO NOTHING`,
        [entity.name, entity.address, entity.contactName, entity.contactPhone, entity.contactEmail, index === 0],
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
