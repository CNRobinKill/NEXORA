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
  {
    // Standard version batch 4 (design §6): three-level BOM with segmented
    // loss + RC reverse calculation, recipes, work orders with a frozen
    // BOM snapshot, the gated picking sheet (signed upload -> confirm =
    // sole stock-deduction point -> plan sheet unlock), lot genealogy,
    // mix batches, routings / work centers / equipment, process records
    // and shift reports.
    id: '0010_bom_production',
    sql: /* sql */ `
CREATE TABLE IF NOT EXISTS bom_headers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bom_no TEXT NOT NULL UNIQUE,
  product_material_id UUID NOT NULL REFERENCES materials(id),
  bom_level TEXT NOT NULL CHECK (bom_level IN ('RESIN_MIX', 'PP', 'CCL')),
  version TEXT NOT NULL DEFAULT 'A',
  base_qty NUMERIC(18,4) NOT NULL DEFAULT 1,
  base_uom TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'obsolete')),
  valid_from DATE,
  valid_to DATE,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID,
  UNIQUE (product_material_id, bom_level, version)
);

CREATE TABLE IF NOT EXISTS bom_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bom_id UUID NOT NULL REFERENCES bom_headers(id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL,
  component_material_id UUID NOT NULL REFERENCES materials(id),
  component_code TEXT,
  qty_per NUMERIC(18,6) NOT NULL,
  uom TEXT NOT NULL,
  calc_type TEXT NOT NULL DEFAULT 'fixed' CHECK (calc_type IN ('fixed', 'rc_reverse')),
  target_rc NUMERIC(8,4),
  gross_length NUMERIC(12,2),
  gross_width NUMERIC(12,2),
  net_length NUMERIC(12,2),
  net_width NUMERIC(12,2),
  loss_rate_cut NUMERIC(8,4) NOT NULL DEFAULT 0,
  loss_rate_process NUMERIC(8,4) NOT NULL DEFAULT 0,
  loss_rate_lamination NUMERIC(8,4) NOT NULL DEFAULT 0,
  is_key_material BOOLEAN NOT NULL DEFAULT false,
  substitute_group TEXT,
  issue_method TEXT NOT NULL DEFAULT 'picking',
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (bom_id, line_no)
);

CREATE TABLE IF NOT EXISTS recipes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_no TEXT NOT NULL UNIQUE,
  product_material_id UUID NOT NULL REFERENCES materials(id),
  version TEXT NOT NULL DEFAULT 'A',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'obsolete')),
  batch_qty NUMERIC(18,4) NOT NULL DEFAULT 100,
  target_viscosity NUMERIC(12,2),
  target_gel_time NUMERIC(12,2),
  target_solid_content NUMERIC(8,2),
  pot_life_minutes INTEGER,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID,
  UNIQUE (product_material_id, version)
);

CREATE TABLE IF NOT EXISTS recipe_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id UUID NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  component_material_id UUID NOT NULL REFERENCES materials(id),
  component_code TEXT,
  ratio_pct NUMERIC(8,2),
  qty_per_batch NUMERIC(18,4) NOT NULL,
  tolerance_pct NUMERIC(8,2),
  add_sequence INTEGER NOT NULL DEFAULT 1,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS work_centers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  plant_id UUID REFERENCES plants(id),
  center_type TEXT,
  status TEXT NOT NULL DEFAULT 'enabled' CHECK (status IN ('enabled', 'disabled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS equipment (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  work_center_id UUID REFERENCES work_centers(id),
  model TEXT,
  status TEXT NOT NULL DEFAULT 'running',
  next_maintenance_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS routings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  routing_no TEXT NOT NULL UNIQUE,
  material_id UUID REFERENCES materials(id),
  version TEXT NOT NULL DEFAULT 'A',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'obsolete')),
  valid_from DATE,
  valid_to DATE,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS operations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  routing_id UUID NOT NULL REFERENCES routings(id) ON DELETE CASCADE,
  operation_seq INTEGER NOT NULL,
  operation_code TEXT NOT NULL,
  operation_name TEXT NOT NULL,
  work_center_id UUID REFERENCES work_centers(id),
  standard_time NUMERIC(10,2),
  setup_time NUMERIC(10,2),
  is_key_operation BOOLEAN NOT NULL DEFAULT false,
  qc_gate BOOLEAN NOT NULL DEFAULT false,
  standard_yield NUMERIC(8,4),
  params_template JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (routing_id, operation_seq)
);

CREATE TABLE IF NOT EXISTS work_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mo_no TEXT NOT NULL UNIQUE,
  mo_type TEXT NOT NULL DEFAULT 'standard',
  material_id UUID NOT NULL REFERENCES materials(id),
  plan_qty NUMERIC(18,4) NOT NULL,
  completed_qty NUMERIC(18,4) NOT NULL DEFAULT 0,
  scrap_qty NUMERIC(18,4) NOT NULL DEFAULT 0,
  uom TEXT NOT NULL,
  bom_id UUID REFERENCES bom_headers(id),
  bom_version TEXT,
  bom_snapshot JSONB,
  recipe_id UUID REFERENCES recipes(id),
  routing_id UUID REFERENCES routings(id),
  plant_id UUID REFERENCES plants(id),
  warehouse_id UUID REFERENCES delivery_warehouses(id),
  plan_start_date DATE,
  plan_end_date DATE,
  actual_start_date DATE,
  actual_end_date DATE,
  priority INTEGER NOT NULL DEFAULT 5,
  sales_order_ref TEXT,
  status TEXT NOT NULL DEFAULT 'created'
    CHECK (status IN ('created', 'released', 'picking', 'in_production', 'completed', 'closed', 'cancelled')),
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS work_order_picking (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  picking_no TEXT NOT NULL UNIQUE,
  work_order_id UUID NOT NULL REFERENCES work_orders(id),
  status TEXT NOT NULL DEFAULT 'generated'
    CHECK (status IN ('generated', 'signed_uploaded', 'confirmed')),
  signed_attachment_id UUID REFERENCES attachments(id),
  picker_name TEXT,
  confirmed_by UUID,
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS work_order_picking_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  picking_id UUID NOT NULL REFERENCES work_order_picking(id) ON DELETE CASCADE,
  material_id UUID NOT NULL REFERENCES materials(id),
  material_code TEXT,
  material_name TEXT,
  qty_estimated NUMERIC(18,4) NOT NULL,
  qty_requested NUMERIC(18,4) NOT NULL,
  loss_factor NUMERIC(10,6) NOT NULL DEFAULT 1,
  lot_recommended_id UUID REFERENCES lots(id),
  lot_actual_id UUID REFERENCES lots(id),
  qty_issued NUMERIC(18,4) NOT NULL DEFAULT 0,
  return_qty NUMERIC(18,4) NOT NULL DEFAULT 0,
  uom TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_picking_items_picking ON work_order_picking_items (picking_id);

CREATE TABLE IF NOT EXISTS production_plan_sheets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_no TEXT NOT NULL UNIQUE,
  work_order_id UUID NOT NULL REFERENCES work_orders(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS lot_genealogy (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  output_lot_id UUID NOT NULL REFERENCES lots(id),
  input_lot_id UUID NOT NULL REFERENCES lots(id),
  work_order_id UUID REFERENCES work_orders(id),
  qty_consumed NUMERIC(18,4) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_genealogy_output ON lot_genealogy (output_lot_id);
CREATE INDEX IF NOT EXISTS idx_genealogy_input ON lot_genealogy (input_lot_id);

CREATE TABLE IF NOT EXISTS mix_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id UUID NOT NULL REFERENCES recipes(id),
  work_order_id UUID REFERENCES work_orders(id),
  mix_lot_id UUID REFERENCES lots(id),
  warehouse_id UUID NOT NULL REFERENCES delivery_warehouses(id),
  batch_qty NUMERIC(18,4) NOT NULL,
  actual_viscosity NUMERIC(12,2),
  actual_gel_time NUMERIC(12,2),
  actual_solid_content NUMERIC(8,2),
  ambient_temp NUMERIC(8,2),
  ambient_humidity NUMERIC(8,2),
  status TEXT NOT NULL DEFAULT 'completed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS process_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id UUID NOT NULL REFERENCES work_orders(id),
  operation_id UUID REFERENCES operations(id),
  operation_code TEXT,
  equipment_id UUID REFERENCES equipment(id),
  shift_code TEXT,
  operator_id UUID,
  start_time TIMESTAMPTZ,
  end_time TIMESTAMPTZ,
  input_lot_id UUID REFERENCES lots(id),
  output_lot_id UUID REFERENCES lots(id),
  params JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS shift_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id UUID NOT NULL REFERENCES work_orders(id),
  operation_id UUID REFERENCES operations(id),
  shift_date DATE NOT NULL DEFAULT CURRENT_DATE,
  shift_code TEXT,
  operator_id UUID,
  good_qty NUMERIC(18,4),
  scrap_qty NUMERIC(18,4),
  scrap_reason TEXT,
  downtime_minutes INTEGER,
  downtime_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);

INSERT INTO numbering_rules (doc_type, prefix, description) VALUES
  ('bom', 'BOM', 'BOM 编号'),
  ('recipe', 'RCP', '配方编号'),
  ('work_order', 'MO', '生产工单号'),
  ('picking', 'PK', '领料表号'),
  ('production_plan', 'PL', '生产计划表号'),
  ('routing', 'RT', '工艺路线编号')
ON CONFLICT (doc_type) DO NOTHING;
`,
  },
  {
    // Standard version batch 5 (design §7): inspection standards (wide
    // attribute table converted to seeded line items; Dk/Df dual
    // frequency 1GHz mainstream / 10GHz for low-loss Df<=0.010, method
    // default IPC-TM-650), inspection orders + results (incoming links
    // goods receipts, process/finished link work orders, retest links
    // lots), NCR, retest requests (pass restores lot with a new expiry),
    // COA records assembled from inspection results.
    id: '0011_quality',
    sql: /* sql */ `
CREATE TABLE IF NOT EXISTS inspection_standards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  standard_no TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  scope_type TEXT NOT NULL DEFAULT 'category' CHECK (scope_type IN ('material', 'category')),
  material_id UUID REFERENCES materials(id),
  category TEXT,
  inspection_type TEXT NOT NULL CHECK (inspection_type IN ('incoming', 'process', 'finished')),
  method_default TEXT NOT NULL DEFAULT 'IPC-TM-650',
  version TEXT NOT NULL DEFAULT 'A',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS inspection_standard_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  standard_id UUID NOT NULL REFERENCES inspection_standards(id) ON DELETE CASCADE,
  item_code TEXT NOT NULL,
  item_name TEXT NOT NULL,
  unit TEXT,
  spec_min NUMERIC(18,6),
  spec_max NUMERIC(18,6),
  target_value NUMERIC(18,6),
  test_frequency TEXT NOT NULL DEFAULT 'per_lot',
  method TEXT,
  is_required BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (standard_id, item_code)
);

CREATE TABLE IF NOT EXISTS inspection_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  insp_no TEXT NOT NULL UNIQUE,
  inspection_type TEXT NOT NULL CHECK (inspection_type IN ('incoming', 'process', 'finished', 'retest')),
  source_type TEXT,
  source_id UUID,
  material_id UUID NOT NULL REFERENCES materials(id),
  lot_id UUID REFERENCES lots(id),
  standard_id UUID REFERENCES inspection_standards(id),
  sample_qty NUMERIC(18,4),
  inspector_id UUID,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'in_progress', 'submitted', 'approved', 'closed')),
  conclusion TEXT CHECK (conclusion IN ('passed', 'concession', 'rejected')),
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);
CREATE INDEX IF NOT EXISTS idx_insp_orders_lot ON inspection_orders (lot_id);

CREATE TABLE IF NOT EXISTS inspection_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES inspection_orders(id) ON DELETE CASCADE,
  item_code TEXT NOT NULL,
  item_name TEXT NOT NULL,
  measured_value NUMERIC(18,6),
  unit TEXT,
  spec_min NUMERIC(18,6),
  spec_max NUMERIC(18,6),
  result TEXT CHECK (result IN ('pass', 'fail')),
  method TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (order_id, item_code)
);

CREATE TABLE IF NOT EXISTS ncr_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ncr_no TEXT NOT NULL UNIQUE,
  inspection_order_id UUID REFERENCES inspection_orders(id),
  lot_id UUID REFERENCES lots(id),
  material_id UUID REFERENCES materials(id),
  defect_description TEXT NOT NULL,
  disposition TEXT CHECK (disposition IN ('return', 'scrap', 'rework', 'concession')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS retest_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_id UUID NOT NULL REFERENCES lots(id),
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  inspection_order_id UUID REFERENCES inspection_orders(id),
  new_expiry_date DATE,
  approved_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS coa_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  coa_no TEXT NOT NULL UNIQUE,
  lot_id UUID NOT NULL REFERENCES lots(id),
  material_id UUID NOT NULL REFERENCES materials(id),
  inspection_order_id UUID REFERENCES inspection_orders(id),
  delivery_note_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);

INSERT INTO numbering_rules (doc_type, prefix, description) VALUES
  ('inspection', 'QC', '检验单号'),
  ('ncr', 'NCR', '不合格处理单号'),
  ('coa', 'COA', 'COA 报告编号'),
  ('inspection_standard', 'QSTD', '检验标准编号')
ON CONFLICT (doc_type) DO NOTHING;

-- Seeded PP finished-goods standard: the design's wide indicator table
-- converted to line items. Dk/Df: 1GHz primary for mainstream FR-4/PP;
-- 10GHz items included for low-loss grades (Df<=0.010 keeps 1GHz too).
INSERT INTO inspection_standards (standard_no, name, scope_type, category, inspection_type, method_default, version)
VALUES ('QSTD-SEED-PP-FIN', 'PP 成品检验标准（种子）', 'category', 'PP', 'finished', 'IPC-TM-650', 'A')
ON CONFLICT (standard_no) DO NOTHING;

INSERT INTO inspection_standard_items (standard_id, item_code, item_name, unit, spec_min, spec_max, test_frequency, method)
SELECT s.id, v.item_code, v.item_name, v.unit, v.spec_min, v.spec_max, v.test_frequency, 'IPC-TM-650'
FROM inspection_standards s
JOIN (VALUES
  ('thickness', '厚度', 'mm', 0.090, 0.110, 'per_lot'),
  ('rc', '树脂含量 RC', '%', 45, 55, 'per_lot'),
  ('gel_time', '凝胶时间', 's', 100, 160, 'per_lot'),
  ('volatile_content', '挥发份', '%', NULL, 0.50, 'per_lot'),
  ('resin_flow', '树脂流动度', '%', 15, 30, 'per_lot'),
  ('tg', '玻璃化温度 Tg', '℃', 140, NULL, 'periodic'),
  ('dk_1ghz', '介电常数 Dk @1GHz', '', 4.20, 4.60, 'periodic'),
  ('df_1ghz', '损耗因子 Df @1GHz', '', NULL, 0.020, 'periodic'),
  ('dk_10ghz', '介电常数 Dk @10GHz（低损耗牌号）', '', 3.80, 4.20, 'periodic'),
  ('df_10ghz', '损耗因子 Df @10GHz（低损耗牌号）', '', NULL, 0.010, 'periodic'),
  ('peel_strength', '剥离强度', 'N/mm', 1.00, NULL, 'periodic')
) AS v(item_code, item_name, unit, spec_min, spec_max, test_frequency) ON true
WHERE s.standard_no = 'QSTD-SEED-PP-FIN'
ON CONFLICT (standard_id, item_code) DO NOTHING;
`,
  },
  {
    // Standard version batch 6 (design §3/§8): customers (+contacts/
    // addresses/customer material codes), price lists, sales orders,
    // delivery notes (lot selection is mandatory, COA linkable), sales
    // returns, material price history (PO transaction prices settle at
    // receipt acceptance) and work-order material cost + summary (labor
    // and overhead stay placeholders — no finance module).
    id: '0012_sales_cost',
    sql: /* sql */ `
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_no TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  short_name TEXT,
  unified_credit_code TEXT,
  region TEXT,
  industry TEXT,
  level TEXT,
  status TEXT NOT NULL DEFAULT 'enabled' CHECK (status IN ('enabled', 'disabled')),
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS customer_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  title TEXT,
  phone TEXT,
  email TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS customer_addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  address_type TEXT NOT NULL DEFAULT 'delivery',
  address TEXT NOT NULL,
  contact_name TEXT,
  contact_phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS customer_materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id),
  material_id UUID NOT NULL REFERENCES materials(id),
  customer_material_code TEXT,
  customer_material_name TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID,
  UNIQUE (customer_id, material_id)
);

CREATE TABLE IF NOT EXISTS price_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  price_no TEXT NOT NULL UNIQUE,
  customer_id UUID REFERENCES customers(id),
  valid_from DATE,
  valid_to DATE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS price_list_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  price_list_id UUID NOT NULL REFERENCES price_lists(id) ON DELETE CASCADE,
  material_id UUID NOT NULL REFERENCES materials(id),
  material_code TEXT,
  unit_price NUMERIC(18,4) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'RMB',
  tax_rate NUMERIC(8,2) NOT NULL DEFAULT 13,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (price_list_id, material_id)
);

CREATE TABLE IF NOT EXISTS sales_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  so_no TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES customers(id),
  order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  delivery_date DATE,
  currency TEXT NOT NULL DEFAULT 'RMB',
  tax_rate NUMERIC(8,2) NOT NULL DEFAULT 13,
  total_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'confirmed', 'partially_delivered', 'completed', 'cancelled')),
  price_list_id UUID REFERENCES price_lists(id),
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID
);

CREATE TABLE IF NOT EXISTS sales_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sales_order_id UUID NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL,
  material_id UUID NOT NULL REFERENCES materials(id),
  material_code TEXT,
  qty NUMERIC(18,4) NOT NULL,
  uom TEXT NOT NULL,
  unit_price NUMERIC(18,4) NOT NULL,
  amount NUMERIC(18,2) NOT NULL,
  delivered_qty NUMERIC(18,4) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (sales_order_id, line_no)
);

CREATE TABLE IF NOT EXISTS delivery_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dn_no TEXT NOT NULL UNIQUE,
  sales_order_id UUID NOT NULL REFERENCES sales_orders(id),
  customer_id UUID NOT NULL REFERENCES customers(id),
  warehouse_id UUID NOT NULL REFERENCES delivery_warehouses(id),
  delivery_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'cancelled')),
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS delivery_note_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_note_id UUID NOT NULL REFERENCES delivery_notes(id) ON DELETE CASCADE,
  sales_order_item_id UUID REFERENCES sales_order_items(id),
  material_id UUID NOT NULL REFERENCES materials(id),
  lot_id UUID NOT NULL REFERENCES lots(id),
  qty NUMERIC(18,4) NOT NULL,
  coa_record_id UUID REFERENCES coa_records(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sales_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sr_no TEXT NOT NULL UNIQUE,
  delivery_note_id UUID REFERENCES delivery_notes(id),
  customer_id UUID NOT NULL REFERENCES customers(id),
  warehouse_id UUID NOT NULL REFERENCES delivery_warehouses(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'cancelled')),
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS sales_return_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sales_return_id UUID NOT NULL REFERENCES sales_returns(id) ON DELETE CASCADE,
  material_id UUID NOT NULL REFERENCES materials(id),
  lot_id UUID REFERENCES lots(id),
  qty NUMERIC(18,4) NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS material_price_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id UUID NOT NULL REFERENCES materials(id),
  supplier_id UUID REFERENCES suppliers(id),
  purchase_order_id UUID REFERENCES purchase_orders(id),
  goods_receipt_id UUID REFERENCES goods_receipts(id),
  unit_price NUMERIC(18,4) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'RMB',
  uom TEXT,
  effective_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_price_history_material ON material_price_history (material_id, effective_at DESC);

CREATE TABLE IF NOT EXISTS work_order_material_costs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id UUID NOT NULL REFERENCES work_orders(id),
  material_id UUID NOT NULL REFERENCES materials(id),
  lot_id UUID REFERENCES lots(id),
  qty_consumed NUMERIC(18,4) NOT NULL,
  unit_price NUMERIC(18,4) NOT NULL DEFAULT 0,
  amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  price_source TEXT NOT NULL DEFAULT 'none',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (work_order_id, material_id, lot_id)
);

CREATE TABLE IF NOT EXISTS work_order_cost_summary (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id UUID NOT NULL UNIQUE REFERENCES work_orders(id),
  material_cost NUMERIC(18,2) NOT NULL DEFAULT 0,
  labor_cost NUMERIC(18,2) NOT NULL DEFAULT 0,
  overhead_cost NUMERIC(18,2) NOT NULL DEFAULT 0,
  total_cost NUMERIC(18,2) NOT NULL DEFAULT 0,
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO numbering_rules (doc_type, prefix, description) VALUES
  ('customer', 'CUS', '客户编号'),
  ('price_list', 'PL', '价格表编号'),
  ('sales_order', 'SO', '销售订单号'),
  ('delivery_note', 'DN', '发货单号'),
  ('sales_return', 'SR', '销售退货单号')
ON CONFLICT (doc_type) DO NOTHING;
`,
  },
  {
    // Trial version (Robin 2026-12-15, 8-point ruling): roll-PP glue
    // calculation rules as data, minimum-package deduction, restricted
    // original-factory numbers, category-driven material attribute fields,
    // PMC lot designation on picking lines. Standard-version tables and
    // flows are NOT removed — the trial flow simply does not walk them.
    id: '0013_trial_version',
    sql: /* sql */ `
ALTER TABLE materials ADD COLUMN IF NOT EXISTS min_package_qty NUMERIC(18,4);
ALTER TABLE materials ADD COLUMN IF NOT EXISTS original_factory_no TEXT;

CREATE TABLE IF NOT EXISTS material_attribute_fields (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  material_group_id UUID REFERENCES material_groups(id),
  category TEXT NOT NULL,
  field_key TEXT NOT NULL,
  label TEXT NOT NULL,
  field_type TEXT NOT NULL DEFAULT 'text',
  required BOOLEAN NOT NULL DEFAULT false,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (material_group_id, field_key)
);
CREATE INDEX IF NOT EXISTS idx_attr_fields_group ON material_attribute_fields (material_group_id);

CREATE TABLE IF NOT EXISTS glue_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  glue_system_name TEXT NOT NULL,
  solid_content NUMERIC(8,4) NOT NULL,
  width_m NUMERIC(8,4) NOT NULL DEFAULT 1.28,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS glue_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES glue_products(id) ON DELETE CASCADE,
  cloth_type TEXT NOT NULL,
  basis_weight_g NUMERIC(10,2) NOT NULL,
  rc_percent NUMERIC(6,2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (product_id, cloth_type, rc_percent)
);
CREATE INDEX IF NOT EXISTS idx_glue_variants_product ON glue_variants (product_id);

CREATE TABLE IF NOT EXISTS glue_recipe_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES glue_products(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  material_name TEXT NOT NULL,
  batch_qty NUMERIC(18,6) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (product_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_glue_recipe_product ON glue_recipe_items (product_id);

INSERT INTO glue_products (code, name, glue_system_name, solid_content, width_m, version) VALUES
  ('FG170PP', 'FG170PP 卷装PP', 'FG170PP', 0.685, 1.28, 1),
  ('FG150PP', 'FG150PP 卷装PP', 'H-150PP', 0.686, 1.28, 1)
ON CONFLICT (code) DO NOTHING;

INSERT INTO glue_variants (product_id, cloth_type, basis_weight_g, rc_percent)
SELECT p.id, v.cloth, v.bw, v.rc FROM glue_products p
JOIN (VALUES
  ('FG170PP','7628',210,43),('FG170PP','7628',210,45),('FG170PP','7628',210,48),('FG170PP','7628',210,50),
  ('FG170PP','2116',105,53),('FG170PP','2116',105,56),('FG170PP','2116',105,58),('FG170PP','2116',105,60),
  ('FG170PP','1080',48,65),('FG170PP','1080',48,68),('FG170PP','1080',48,70),
  ('FG150PP','7628',210,45),('FG150PP','7628',210,48),('FG150PP','7628',210,50),
  ('FG150PP','2116',105,53),('FG150PP','2116',105,55),('FG150PP','2116',105,56),('FG150PP','2116',105,58),('FG150PP','2116',105,60),
  ('FG150PP','1080',48,65),('FG150PP','1080',48,68),('FG150PP','1080',48,70)
) AS v(code, cloth, bw, rc) ON v.code = p.code
ON CONFLICT (product_id, cloth_type, rc_percent) DO NOTHING;

INSERT INTO glue_recipe_items (product_id, seq, material_name, batch_qty)
SELECT p.id, r.seq, r.mname, r.qty FROM glue_products p
JOIN (VALUES
  ('FG170PP',1,'PM/MCS',590.756273124685),
  ('FG170PP',2,'稀释剂',204.492556081622),
  ('FG170PP',3,'固体Z-58',72.7084643845766),
  ('FG170PP',4,'液体YT-300',908.8558048072073),
  ('FG170PP',5,'P溶液',58.807514850050346),
  ('FG170PP',6,'Z溶液',16.40484727677009),
  ('FG170PP',7,'Y溶液',29.278789751864185),
  ('FG170PP',8,'固体YT-04',547.585622396343),
  ('FG170PP',9,'固体RA-6108',511.231390204054),
  ('FG170PP',10,'液体HJ-09',112.63320152432176),
  ('FG170PP',11,'液体128K90',175.40917032779103),
  ('FG170PP',12,'液体8211',10.635546651999235),
  ('FG170PP',13,'G-301',10.792662682085586),
  ('FG170PP',14,'氢氧化铝',295.3781365623424),
  ('FG170PP',15,'二氧化硅M15',454.42790240360364),
  ('FG170PP',16,'ZE4MZ',0.5908),
  ('FG150PP',1,'PM/MCS',430),
  ('FG150PP',2,'稀释剂',650),
  ('FG150PP',3,'固体Z-58',556),
  ('FG150PP',4,'固体RA-6108',357.8),
  ('FG150PP',5,'环氧树脂YT-200',621),
  ('FG150PP',6,'环氧树脂200A90',574),
  ('FG150PP',7,'环氧树脂HJ-09',85.5),
  ('FG150PP',8,'二氧化硅M15',715),
  ('FG150PP',9,'ZE4MZ',0.9)
) AS r(code, seq, mname, qty) ON r.code = p.code
ON CONFLICT (product_id, seq) DO NOTHING;

ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS trial_product_code TEXT;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS trial_cloth_type TEXT;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS trial_rc NUMERIC(6,2);
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS trial_meters NUMERIC(18,4);
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS glue_total_kg NUMERIC(18,6);

ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS manufacturer_name TEXT;

ALTER TABLE work_order_picking_items ADD COLUMN IF NOT EXISTS designated_lot_id UUID REFERENCES lots(id);
ALTER TABLE work_order_picking_items ADD COLUMN IF NOT EXISTS qty_theoretical NUMERIC(18,4);
ALTER TABLE work_order_picking_items ADD COLUMN IF NOT EXISTS qty_deducted NUMERIC(18,4);
ALTER TABLE work_order_picking_items ADD COLUMN IF NOT EXISTS package_qty NUMERIC(18,4);
CREATE INDEX IF NOT EXISTS idx_picking_items_designated ON work_order_picking_items (designated_lot_id);
`,
  },
];
