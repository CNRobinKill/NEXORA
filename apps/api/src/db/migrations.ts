/**
 * SQL migrations for module 1 (design §3, §6, §8). Applied in order at API
 * startup by MigrationService and recorded in `schema_migrations`.
 *
 * Conventions (design §2): every business table carries id (uuid),
 * created_at / updated_at / deleted_at (soft delete) / created_by; money is
 * numeric(18,2), quantities numeric(18,4). audit_logs is append-only, so it
 * intentionally has no updated_at / deleted_at.
 */
export interface Migration {
  id: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    id: '0001_module1_rbac',
    sql: /* sql */ `
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'enabled' CHECK (status IN ('enabled', 'disabled')),
  must_change_password BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  module TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id UUID NOT NULL REFERENCES users(id),
  role_id UUID NOT NULL REFERENCES roles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id),
  permission_id UUID NOT NULL REFERENCES permissions(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID,
  actor_type TEXT NOT NULL DEFAULT 'user',
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  before JSONB,
  after JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs (actor_id, created_at);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens (user_id);

-- Reserved for the approval workflow (design §8): humans use it in Phase 1;
-- later an AI service account initiates and a human approves, same table.
CREATE TABLE IF NOT EXISTS approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity TEXT NOT NULL,
  entity_id UUID NOT NULL,
  requested_by UUID NOT NULL,
  requested_by_type TEXT NOT NULL DEFAULT 'user',
  approver_id UUID,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

-- Minimal products table so module 1 acceptance can prove the DB write path
-- (design §6). Full master-data fields land with module 2.
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  spec TEXT,
  unit TEXT NOT NULL,
  barcode TEXT,
  category_id UUID,
  default_purchase_price NUMERIC(18,2),
  default_sale_price NUMERIC(18,2),
  status TEXT NOT NULL DEFAULT 'enabled' CHECK (status IN ('enabled', 'disabled')),
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);
`,
  },
  {
    // Purchasing (PO design 2026-12-04): supplier master data, the common
    // delivery warehouses, and the purchase-order document (header + items).
    // New tables only — module 1 tables are untouched. The order header
    // snapshots seller/buyer/warehouse fields at creation time so a later
    // master-data edit never rewrites a printed PO.
    id: '0002_purchase_orders',
    sql: /* sql */ `
CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  address TEXT,
  contact_name TEXT,
  contact_phone TEXT,
  contact_email TEXT,
  manufacturer_name TEXT,
  status TEXT NOT NULL DEFAULT 'enabled' CHECK (status IN ('enabled', 'disabled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS delivery_warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  address TEXT NOT NULL,
  consignee_company TEXT,
  consignee_name TEXT,
  consignee_phone TEXT,
  status TEXT NOT NULL DEFAULT 'enabled' CHECK (status IN ('enabled', 'disabled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  po_no TEXT NOT NULL UNIQUE,
  order_date DATE NOT NULL,
  currency TEXT NOT NULL DEFAULT 'RMB',
  incoterms TEXT,
  payment_terms TEXT,
  expected_delivery_date DATE,
  tax_rate NUMERIC(5,2) NOT NULL DEFAULT 13,
  total_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  total_amount_in_words TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'confirmed', 'partially_received', 'completed', 'cancelled')),
  supplier_id UUID REFERENCES suppliers(id),
  seller_company_name TEXT,
  seller_address TEXT,
  seller_contact_name TEXT,
  seller_contact_phone TEXT,
  seller_contact_email TEXT,
  buyer_company_name TEXT NOT NULL,
  buyer_address TEXT,
  buyer_contact_name TEXT,
  buyer_contact_phone TEXT,
  buyer_contact_email TEXT,
  delivery_warehouse_id UUID REFERENCES delivery_warehouses(id),
  delivery_warehouse_name TEXT,
  delivery_warehouse_address TEXT,
  delivery_consignee_company TEXT,
  delivery_consignee_name TEXT,
  delivery_consignee_phone TEXT,
  remarks_custom TEXT,
  quality_docs_required JSONB NOT NULL DEFAULT '[]'::jsonb,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_status ON purchase_orders (status, created_at);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_supplier ON purchase_orders (supplier_id);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL,
  product_id UUID REFERENCES products(id),
  product_name TEXT NOT NULL,
  spec_grade TEXT,
  cas_no TEXT,
  packaging TEXT,
  quantity NUMERIC(18,4) NOT NULL,
  unit TEXT NOT NULL,
  unit_price_tax_included NUMERIC(18,2) NOT NULL,
  amount_tax_included NUMERIC(18,2) NOT NULL,
  line_delivery_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID,
  UNIQUE (purchase_order_id, line_no)
);
CREATE INDEX IF NOT EXISTS idx_po_items_order ON purchase_order_items (purchase_order_id, line_no);
`,
  },
  {
    // PR + dictionaries + master-data maintenance (design 2026-12-04):
    // purchase requisitions in front of purchase orders, a generic
    // dictionary for value-only option categories, per-category
    // allow_inline_create settings for archive categories, the
    // manufacturers archive, quick-create flags on the existing archives,
    // and PR traceability columns on purchase orders. New tables/columns
    // only — 0001/0002 structures are otherwise untouched.
    id: '0003_pr_dictionaries_masterdata',
    sql: /* sql */ `
CREATE TABLE IF NOT EXISTS dictionary_types (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  allow_inline_create BOOLEAN NOT NULL DEFAULT true,
  create_permission TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS dictionary_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type_code TEXT NOT NULL REFERENCES dictionary_types(code),
  code TEXT,
  label TEXT NOT NULL,
  normalized_label TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'enabled' CHECK (status IN ('enabled', 'disabled')),
  remarks TEXT,
  created_from TEXT NOT NULL DEFAULT 'maintenance',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID,
  UNIQUE (type_code, normalized_label)
);
CREATE INDEX IF NOT EXISTS idx_dictionary_options_type ON dictionary_options (type_code, status, sort_order);

-- Per-category settings for archive option categories (supplier /
-- manufacturer / warehouse / product): their records live in their own
-- tables; this row only carries the category switch + create permission.
CREATE TABLE IF NOT EXISTS archive_type_settings (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  allow_inline_create BOOLEAN NOT NULL DEFAULT true,
  create_permission TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS manufacturers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  address TEXT,
  contact_name TEXT,
  contact_phone TEXT,
  contact_email TEXT,
  status TEXT NOT NULL DEFAULT 'enabled' CHECK (status IN ('enabled', 'disabled')),
  incomplete BOOLEAN NOT NULL DEFAULT false,
  created_from TEXT NOT NULL DEFAULT 'maintenance',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS incomplete BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS created_from TEXT NOT NULL DEFAULT 'maintenance';
ALTER TABLE delivery_warehouses ADD COLUMN IF NOT EXISTS incomplete BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE delivery_warehouses ADD COLUMN IF NOT EXISTS created_from TEXT NOT NULL DEFAULT 'maintenance';

CREATE TABLE IF NOT EXISTS purchase_requisitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pr_no TEXT NOT NULL UNIQUE,
  requester_id UUID REFERENCES users(id),
  department TEXT,
  request_date DATE NOT NULL,
  expected_date DATE,
  purpose TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending', 'approved', 'rejected', 'returned', 'cancelled')),
  approver_id UUID REFERENCES users(id),
  decided_at TIMESTAMPTZ,
  approval_comment TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);
CREATE INDEX IF NOT EXISTS idx_pr_status ON purchase_requisitions (status, created_at);

CREATE TABLE IF NOT EXISTS purchase_requisition_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_requisition_id UUID NOT NULL REFERENCES purchase_requisitions(id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL,
  product_id UUID REFERENCES products(id),
  product_name TEXT NOT NULL,
  spec_grade TEXT,
  manufacturer_id UUID REFERENCES manufacturers(id),
  manufacturer_name TEXT,
  quantity_requested NUMERIC(18,4) NOT NULL,
  quantity_ordered NUMERIC(18,4) NOT NULL DEFAULT 0,
  unit TEXT NOT NULL,
  estimated_unit_price NUMERIC(18,2),
  suggested_supplier_id UUID REFERENCES suppliers(id),
  suggested_supplier_name TEXT,
  need_date DATE,
  remarks TEXT,
  line_closed BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID,
  UNIQUE (purchase_requisition_id, line_no)
);
CREATE INDEX IF NOT EXISTS idx_pr_items_pr ON purchase_requisition_items (purchase_requisition_id, line_no);

ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'none';
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS no_pr_reason TEXT;
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS source_pr_id UUID REFERENCES purchase_requisitions(id);
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS source_pr_item_id UUID REFERENCES purchase_requisition_items(id);
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS source_pr_no TEXT;
CREATE INDEX IF NOT EXISTS idx_po_items_source_pr_item ON purchase_order_items (source_pr_item_id);

-- One-time seed grants (see MigrationService): lets a new module grant its
-- brand-new permission codes to an existing role exactly once, without
-- overriding assignments an admin later changes in the UI.
CREATE TABLE IF NOT EXISTS seed_grants (
  grant_key TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`,
  },
  {
    // Enterprise entities + billing profiles (design 2026-12-10): our own
    // companies become maintained master data (the default entity feeds
    // the PO buyer letterhead, replacing the hardcoded-only BUYER_DEFAULT),
    // and invoice （开票） information for both our entities and suppliers
    // gets its own maintained table. New tables only.
    id: '0004_enterprise_billing',
    sql: /* sql */ `
CREATE TABLE IF NOT EXISTS enterprise_entities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  address TEXT,
  contact_name TEXT,
  contact_phone TEXT,
  contact_email TEXT,
  tax_no TEXT,
  is_default BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'enabled' CHECK (status IN ('enabled', 'disabled')),
  incomplete BOOLEAN NOT NULL DEFAULT false,
  created_from TEXT NOT NULL DEFAULT 'maintenance',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);
-- At most one live default entity at a time.
CREATE UNIQUE INDEX IF NOT EXISTS uq_enterprise_entities_one_default
  ON enterprise_entities (is_default) WHERE is_default AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS billing_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_kind TEXT NOT NULL CHECK (owner_kind IN ('enterprise', 'supplier')),
  owner_id UUID NOT NULL,
  owner_name TEXT NOT NULL,
  title TEXT NOT NULL,
  tax_no TEXT,
  address TEXT,
  phone TEXT,
  bank_name TEXT,
  bank_account TEXT,
  invoice_type TEXT NOT NULL DEFAULT 'special' CHECK (invoice_type IN ('special', 'general')),
  recipient_email TEXT,
  remarks TEXT,
  status TEXT NOT NULL DEFAULT 'enabled' CHECK (status IN ('enabled', 'disabled')),
  incomplete BOOLEAN NOT NULL DEFAULT false,
  created_from TEXT NOT NULL DEFAULT 'maintenance',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);
CREATE INDEX IF NOT EXISTS idx_billing_profiles_owner ON billing_profiles (owner_kind, owner_id, status);
`,
  },
  {
    // Enterprise activation model (design 2026-12-11): exactly one entity
    // is the *active* （可用） subject at any time — `is_default` becomes
    // `is_active`, existing defaults carry over, and switching happens only
    // through POST /enterprise-entities/:id/activate. Billing tax numbers
    // （纳税人识别号） become mandatory; every live profile already has one.
    id: '0005_enterprise_active_billing_taxno',
    sql: /* sql */ `
ALTER TABLE enterprise_entities ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT false;
UPDATE enterprise_entities SET is_active = true WHERE is_default;
DROP INDEX IF EXISTS uq_enterprise_entities_one_default;
CREATE UNIQUE INDEX IF NOT EXISTS uq_enterprise_entities_one_active
  ON enterprise_entities (is_active) WHERE is_active AND deleted_at IS NULL;
ALTER TABLE enterprise_entities DROP COLUMN IF EXISTS is_default;

ALTER TABLE billing_profiles ALTER COLUMN tax_no SET NOT NULL;
`,
  },
  {
    // Material master data (design 2026-12-14): one `materials` table for
    // all eight purchase categories, dictionary-maintained material groups
    // per category, and the category profiles (default control flags +
    // process availability) stored as data so the server enforces process
    // limits from data. Category-specific attributes ride in a JSONB
    // column keyed by attribute name — the main table does not widen.
    // PR/PO line items gain a material link (code snapshot + live status).
    id: '0006_material_master_data',
    sql: /* sql */ `
CREATE TABLE IF NOT EXISTS material_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 100,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID,
  UNIQUE (category, code)
);
CREATE INDEX IF NOT EXISTS idx_material_groups_category ON material_groups (category, is_active, sort_order);

CREATE TABLE IF NOT EXISTS purchase_category_profiles (
  category TEXT PRIMARY KEY,
  category_name TEXT NOT NULL,
  code_prefix TEXT NOT NULL,
  default_is_stock_managed BOOLEAN NOT NULL DEFAULT false,
  default_is_mrp BOOLEAN NOT NULL DEFAULT false,
  default_is_bom_allowed BOOLEAN NOT NULL DEFAULT false,
  default_is_batch_managed BOOLEAN NOT NULL DEFAULT false,
  default_is_serial_managed BOOLEAN NOT NULL DEFAULT false,
  default_is_quality_inspection BOOLEAN NOT NULL DEFAULT false,
  default_is_asset BOOLEAN NOT NULL DEFAULT false,
  default_valuation_method TEXT NOT NULL DEFAULT 'moving_average',
  default_tax_rate NUMERIC(5,2) NOT NULL DEFAULT 13,
  processes JSONB NOT NULL DEFAULT '{}'::jsonb,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  material_code TEXT NOT NULL UNIQUE,
  material_name TEXT NOT NULL,
  spec_model TEXT,
  manufacturer_model TEXT,
  manufacturer_id UUID REFERENCES manufacturers(id),
  manufacturer_name TEXT,
  purchase_category TEXT NOT NULL,
  material_group_id UUID NOT NULL REFERENCES material_groups(id),
  material_type TEXT,
  source_type TEXT NOT NULL DEFAULT 'purchased'
    CHECK (source_type IN ('purchased', 'self_made', 'both')),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending', 'active', 'frozen', 'disabled')),
  incomplete BOOLEAN NOT NULL DEFAULT false,
  created_from TEXT NOT NULL DEFAULT 'maintenance',
  special_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  remarks TEXT,
  base_unit TEXT NOT NULL,
  procurement_unit TEXT,
  production_unit TEXT,
  procurement_conversion_factor NUMERIC(18,6),
  production_conversion_factor NUMERIC(18,6),
  package_spec TEXT,
  is_stock_managed BOOLEAN NOT NULL DEFAULT false,
  is_mrp BOOLEAN NOT NULL DEFAULT false,
  is_bom_allowed BOOLEAN NOT NULL DEFAULT false,
  is_batch_managed BOOLEAN NOT NULL DEFAULT false,
  is_serial_managed BOOLEAN NOT NULL DEFAULT false,
  is_quality_inspection BOOLEAN NOT NULL DEFAULT false,
  is_asset BOOLEAN NOT NULL DEFAULT false,
  default_warehouse_id UUID REFERENCES delivery_warehouses(id),
  safety_stock NUMERIC(18,4),
  min_stock NUMERIC(18,4),
  max_stock NUMERIC(18,4),
  shelf_life_days INTEGER,
  storage_condition TEXT,
  default_supplier_id UUID REFERENCES suppliers(id),
  lead_time_days INTEGER,
  moq NUMERIC(18,4),
  order_multiple NUMERIC(18,4),
  valuation_method TEXT NOT NULL DEFAULT 'moving_average',
  tax_rate NUMERIC(5,2) NOT NULL DEFAULT 13,
  default_gl_account TEXT,
  default_cost_center TEXT,
  pricing_unit TEXT,
  asset_category TEXT,
  useful_life_years INTEGER,
  attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  pending_change JSONB,
  version INTEGER NOT NULL DEFAULT 1,
  normalized_name TEXT NOT NULL DEFAULT '',
  normalized_spec TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);
CREATE INDEX IF NOT EXISTS idx_materials_status ON materials (status, purchase_category);
CREATE INDEX IF NOT EXISTS idx_materials_dup ON materials (normalized_name, normalized_spec, manufacturer_id);
CREATE INDEX IF NOT EXISTS idx_materials_group ON materials (material_group_id);

ALTER TABLE purchase_requisition_items ADD COLUMN IF NOT EXISTS material_id UUID REFERENCES materials(id);
ALTER TABLE purchase_requisition_items ADD COLUMN IF NOT EXISTS material_code TEXT;
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS material_id UUID REFERENCES materials(id);
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS material_code TEXT;
CREATE INDEX IF NOT EXISTS idx_pr_items_material ON purchase_requisition_items (material_id);
CREATE INDEX IF NOT EXISTS idx_po_items_material ON purchase_order_items (material_id);
`,
  },
  {
    // Standard version batch 1 (design 2026-12-14 §9): plants, stock
    // locations (warehouses stay in the existing delivery_warehouses
    // archive), the numbering rules/counters behind every document and
    // lot number, and the shared attachments table. Suppliers gain the
    // credit code / qualification columns from design §4.1.
    id: '0007_foundation',
    sql: /* sql */ `
CREATE TABLE IF NOT EXISTS plants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plant_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  address TEXT,
  status TEXT NOT NULL DEFAULT 'enabled' CHECK (status IN ('enabled', 'disabled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  location_code TEXT NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES delivery_warehouses(id),
  plant_id UUID REFERENCES plants(id),
  zone TEXT,
  name TEXT,
  status TEXT NOT NULL DEFAULT 'enabled' CHECK (status IN ('enabled', 'disabled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID,
  UNIQUE (warehouse_id, location_code)
);

CREATE TABLE IF NOT EXISTS numbering_rules (
  doc_type TEXT PRIMARY KEY,
  prefix TEXT NOT NULL DEFAULT '',
  seq_length INTEGER NOT NULL DEFAULT 3,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS numbering_counters (
  doc_type TEXT NOT NULL,
  segment TEXT NOT NULL DEFAULT '',
  biz_date TEXT NOT NULL DEFAULT '',
  current_seq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (doc_type, segment, biz_date)
);

CREATE TABLE IF NOT EXISTS attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  mime_type TEXT,
  biz_type TEXT NOT NULL,
  biz_id UUID,
  uploaded_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_attachments_biz ON attachments (biz_type, biz_id);

ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS unified_credit_code TEXT;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS region TEXT;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS qualification_status TEXT NOT NULL DEFAULT 'qualified';

INSERT INTO plants (plant_code, name) VALUES ('P01', '主工厂') ON CONFLICT (plant_code) DO NOTHING;
INSERT INTO numbering_rules (doc_type, prefix, seq_length, description) VALUES
  ('lot', '', 3, '批次号：物料组代码-YYYYMMDD-流水'),
  ('goods_receipt', 'GR', 3, '收货单'),
  ('purchase_return', 'PRT', 3, '采购退货单'),
  ('work_order', 'MO', 3, '生产工单'),
  ('picking', 'PK', 3, '领料表'),
  ('plan_sheet', 'PS', 3, '生产计划表'),
  ('transfer', 'TF', 3, '调拨单'),
  ('stock_count', 'SC', 3, '盘点单'),
  ('bom', 'BOM', 3, 'BOM'),
  ('recipe', 'RCP', 3, '配方'),
  ('routing', 'RT', 3, '工艺路线'),
  ('inspection', 'QC', 3, '检验单'),
  ('ncr', 'NCR', 3, '不合格处理单'),
  ('retest', 'RTST', 3, '复验单'),
  ('coa', 'COA', 3, 'COA'),
  ('sales_order', 'SO', 3, '销售订单'),
  ('delivery', 'DN', 3, '发货单'),
  ('sales_return', 'SRT', 3, '销售退货单')
ON CONFLICT (doc_type) DO NOTHING;
`,
  },
  {
    // Standard version batch 2 (design §5): lot master, append-only stock
    // transactions with reversal links, balances keyed by
    // plant/warehouse/location/material/lot/stock_status, reservations,
    // transfer orders and stock counts (differences post as transactions,
    // never as direct balance edits).
    id: '0008_inventory_lots',
    sql: /* sql */ `
CREATE TABLE IF NOT EXISTS lots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_no TEXT NOT NULL UNIQUE,
  material_id UUID NOT NULL REFERENCES materials(id),
  source_type TEXT NOT NULL DEFAULT 'opening',
  source_doc_no TEXT,
  supplier_id UUID REFERENCES suppliers(id),
  supplier_batch_no TEXT,
  manufacturer_id UUID REFERENCES manufacturers(id),
  production_date DATE,
  expiry_date DATE,
  retest_date DATE,
  opened_at TIMESTAMPTZ,
  opened_expiry TIMESTAMPTZ,
  storage_condition TEXT,
  qc_status TEXT NOT NULL DEFAULT 'passed'
    CHECK (qc_status IN ('pending', 'passed', 'frozen', 'concession', 'rejected')),
  lot_status TEXT NOT NULL DEFAULT 'normal'
    CHECK (lot_status IN ('normal', 'depleted', 'expired_frozen', 'scrapped')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);
CREATE INDEX IF NOT EXISTS idx_lots_material ON lots (material_id, qc_status);
CREATE INDEX IF NOT EXISTS idx_lots_expiry ON lots (expiry_date) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS inventory_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  txn_no TEXT NOT NULL UNIQUE,
  txn_type TEXT NOT NULL CHECK (txn_type IN (
    'opening', 'purchase_in', 'production_issue', 'production_return',
    'finished_in', 'sales_out', 'transfer_out', 'transfer_in',
    'count_gain', 'count_loss', 'purchase_return_out', 'sales_return_in',
    'scrap', 'adjustment', 'reversal'
  )),
  material_id UUID NOT NULL REFERENCES materials(id),
  lot_id UUID REFERENCES lots(id),
  plant_id UUID REFERENCES plants(id),
  warehouse_id UUID NOT NULL REFERENCES delivery_warehouses(id),
  location_id UUID REFERENCES locations(id),
  qty NUMERIC(18,4) NOT NULL,
  uom TEXT NOT NULL,
  source_doc_type TEXT,
  source_doc_no TEXT,
  source_line_id UUID,
  reversal_of_id UUID REFERENCES inventory_transactions(id),
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);
CREATE INDEX IF NOT EXISTS idx_inv_txn_material ON inventory_transactions (material_id, created_at);
CREATE INDEX IF NOT EXISTS idx_inv_txn_lot ON inventory_transactions (lot_id, created_at);
CREATE INDEX IF NOT EXISTS idx_inv_txn_source ON inventory_transactions (source_doc_type, source_doc_no);

CREATE TABLE IF NOT EXISTS inventory_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plant_id UUID REFERENCES plants(id),
  warehouse_id UUID NOT NULL REFERENCES delivery_warehouses(id),
  location_id UUID REFERENCES locations(id),
  material_id UUID NOT NULL REFERENCES materials(id),
  lot_id UUID REFERENCES lots(id),
  stock_status TEXT NOT NULL DEFAULT 'available'
    CHECK (stock_status IN ('available', 'pending_inspection', 'frozen')),
  qty_on_hand NUMERIC(18,4) NOT NULL DEFAULT 0,
  qty_reserved NUMERIC(18,4) NOT NULL DEFAULT 0,
  uom TEXT NOT NULL,
  dim_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_balances_dim ON inventory_balances (dim_key);
CREATE INDEX IF NOT EXISTS idx_inv_balances_material ON inventory_balances (material_id, warehouse_id);

CREATE TABLE IF NOT EXISTS inventory_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id UUID NOT NULL REFERENCES materials(id),
  lot_id UUID REFERENCES lots(id),
  warehouse_id UUID NOT NULL REFERENCES delivery_warehouses(id),
  qty NUMERIC(18,4) NOT NULL,
  source_doc_type TEXT,
  source_doc_id UUID,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'issued', 'released')),
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);
CREATE INDEX IF NOT EXISTS idx_inv_resv_lot ON inventory_reservations (lot_id, status);

CREATE TABLE IF NOT EXISTS transfer_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_no TEXT NOT NULL UNIQUE,
  from_warehouse_id UUID NOT NULL REFERENCES delivery_warehouses(id),
  to_warehouse_id UUID NOT NULL REFERENCES delivery_warehouses(id),
  transfer_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'completed', 'cancelled')),
  remarks TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS transfer_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_order_id UUID NOT NULL REFERENCES transfer_orders(id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL,
  material_id UUID NOT NULL REFERENCES materials(id),
  material_code TEXT,
  lot_id UUID REFERENCES lots(id),
  qty NUMERIC(18,4) NOT NULL,
  uom TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (transfer_order_id, line_no)
);

CREATE TABLE IF NOT EXISTS stock_counts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  count_no TEXT NOT NULL UNIQUE,
  warehouse_id UUID NOT NULL REFERENCES delivery_warehouses(id),
  count_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL DEFAULT 'counting' CHECK (status IN ('counting', 'posted', 'cancelled')),
  remarks TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS stock_count_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stock_count_id UUID NOT NULL REFERENCES stock_counts(id) ON DELETE CASCADE,
  material_id UUID NOT NULL REFERENCES materials(id),
  material_code TEXT,
  lot_id UUID REFERENCES lots(id),
  book_qty NUMERIC(18,4) NOT NULL DEFAULT 0,
  actual_qty NUMERIC(18,4),
  diff_qty NUMERIC(18,4),
  diff_reason TEXT,
  uom TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO numbering_rules (doc_type, prefix, seq_length, description) VALUES
  ('stock_txn', 'TXN', 4, '库存流水号')
ON CONFLICT (doc_type) DO NOTHING;
`,
  },
  {
    // Standard version batch 3 (design §4.2–4.4, §4.7–4.8): goods receipts
    // (supplier batch registered -> internal lot, pending inspection;
    // acceptance posts the purchase_in transaction and writes back the PO
    // line received/accepted/stocked quantities), purchase returns, and
    // the supplier contacts / certificates / AVL tables.
    id: '0009_receiving_supplier_extras',
    sql: /* sql */ `
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS received_qty NUMERIC(18,4) NOT NULL DEFAULT 0;
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS accepted_qty NUMERIC(18,4) NOT NULL DEFAULT 0;
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS stocked_qty NUMERIC(18,4) NOT NULL DEFAULT 0;
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS manufacturer_id UUID REFERENCES manufacturers(id);
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS coa_required BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS goods_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gr_no TEXT NOT NULL UNIQUE,
  po_id UUID NOT NULL REFERENCES purchase_orders(id),
  supplier_id UUID REFERENCES suppliers(id),
  receipt_date DATE NOT NULL DEFAULT CURRENT_DATE,
  delivery_note_no TEXT,
  warehouse_id UUID NOT NULL REFERENCES delivery_warehouses(id),
  status TEXT NOT NULL DEFAULT 'pending_inspection'
    CHECK (status IN ('pending_inspection', 'partially_accepted', 'stocked', 'rejected')),
  remarks TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS goods_receipt_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id UUID NOT NULL REFERENCES goods_receipts(id) ON DELETE CASCADE,
  po_item_id UUID REFERENCES purchase_order_items(id),
  material_id UUID REFERENCES materials(id),
  material_code TEXT,
  product_name TEXT NOT NULL,
  qty_received NUMERIC(18,4) NOT NULL,
  supplier_batch_no TEXT,
  production_date DATE,
  expiry_date DATE,
  lot_id UUID REFERENCES lots(id),
  qc_status TEXT NOT NULL DEFAULT 'pending',
  accepted_qty NUMERIC(18,4) NOT NULL DEFAULT 0,
  rejected_qty NUMERIC(18,4) NOT NULL DEFAULT 0,
  reject_reason TEXT,
  uom TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_gr_items_receipt ON goods_receipt_items (receipt_id);
CREATE INDEX IF NOT EXISTS idx_gr_items_po_item ON goods_receipt_items (po_item_id);

CREATE TABLE IF NOT EXISTS purchase_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_no TEXT NOT NULL UNIQUE,
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  receipt_id UUID REFERENCES goods_receipts(id),
  return_date DATE NOT NULL DEFAULT CURRENT_DATE,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'completed', 'cancelled')),
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS purchase_return_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id UUID NOT NULL REFERENCES purchase_returns(id) ON DELETE CASCADE,
  material_id UUID NOT NULL REFERENCES materials(id),
  material_code TEXT,
  lot_id UUID REFERENCES lots(id),
  qty NUMERIC(18,4) NOT NULL,
  unit_price NUMERIC(18,4) NOT NULL DEFAULT 0,
  amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  uom TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS supplier_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role TEXT,
  phone TEXT,
  email TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS supplier_certificates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  cert_type TEXT NOT NULL,
  cert_no TEXT,
  issue_date DATE,
  expiry_date DATE,
  attachment_id UUID REFERENCES attachments(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);
CREATE INDEX IF NOT EXISTS idx_supplier_certs_expiry ON supplier_certificates (expiry_date);

CREATE TABLE IF NOT EXISTS supplier_materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  material_id UUID NOT NULL REFERENCES materials(id),
  manufacturer_id UUID REFERENCES manufacturers(id),
  brand TEXT,
  supplier_material_code TEXT,
  cert_status TEXT NOT NULL DEFAULT 'certified'
    CHECK (cert_status IN ('certifying', 'certified', 'expired')),
  lead_time_days INTEGER,
  min_order_qty NUMERIC(18,4),
  valid_from DATE,
  valid_to DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_supplier_materials ON supplier_materials (
  supplier_id, material_id,
  COALESCE(manufacturer_id, '00000000-0000-0000-0000-000000000000'::uuid)
) WHERE deleted_at IS NULL;
`,
  },
];
