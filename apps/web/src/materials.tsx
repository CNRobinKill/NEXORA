import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Select,
  Space,
  Switch,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  MATERIAL_SPECIAL_FLAG_OPTIONS,
  MATERIAL_STATUS_LABELS,
  MATERIAL_TYPE_OPTIONS,
  PURCHASE_CATEGORY_LABELS,
  VALUATION_METHOD_LABELS,
  type CreateMaterialRequest,
  type Material,
  type MaterialAttributeField,
  type MaterialGroup,
  type PurchaseCategory,
  type PurchaseCategoryProfile,
  type UpdateMaterialRequest,
} from '@nexora/shared';
import {
  approveMaterial,
  checkMaterialDuplicate,
  createMaterial,
  createMaterialGroup,
  deleteMaterial,
  fetchMaterialAttributeFields,
  fetchMaterialGroups,
  fetchMaterialProfiles,
  fetchMaterials,
  submitMaterial,
  updateMaterial,
  updateMaterialGroup,
  updateMaterialProfile,
  type SessionUser,
} from './api';
import { ArchiveSelect, CreatableSelect } from './creatable-select';
import { DataTable } from './table-editor';
import { hasPerm } from './purchase';

const { Text } = Typography;

const STATUS_COLORS: Record<string, string> = {
  draft: 'default',
  pending: 'orange',
  active: 'green',
  frozen: 'blue',
  disabled: 'red',
};

const FLAG_FIELDS: { name: string; label: string }[] = [
  { name: 'isStockManaged', label: '库存管理' },
  { name: 'isMrp', label: 'MRP' },
  { name: 'isBomAllowed', label: '进入BOM' },
  { name: 'isBatchManaged', label: '批次管理' },
  { name: 'isSerialManaged', label: '序列号管理' },
  { name: 'isQualityInspection', label: '质量检验' },
  { name: 'isAsset', label: '资产化' },
];

const PROCESS_LABELS: Record<string, string> = {
  requisition: '请购',
  purchaseOrder: '采购订单',
  receiving: '收货/验收',
  stockIn: '入库',
  issue: '领用',
  expensePosting: '费用入账',
  assetCapitalization: '资产转固',
  returns: '退货',
};

interface MaterialFormValues {
  purchaseCategory: PurchaseCategory;
  materialGroupId: string;
  materialName: string;
  specModel?: string;
  manufacturerModel?: string;
  manufacturerId?: string;
  materialType?: string;
  sourceType: 'purchased' | 'self_made' | 'both';
  specialFlags: string[];
  remarks?: string;
  baseUnit: string;
  procurementUnit?: string;
  productionUnit?: string;
  procurementConversionFactor?: string;
  productionConversionFactor?: string;
  packageSpec?: string;
  minPackageQty?: string;
  originalFactoryNo?: string;
  dynAttrs?: Record<string, string>;
  isStockManaged: boolean;
  isMrp: boolean;
  isBomAllowed: boolean;
  isBatchManaged: boolean;
  isSerialManaged: boolean;
  isQualityInspection: boolean;
  isAsset: boolean;
  defaultWarehouseId?: string;
  safetyStock?: string;
  minStock?: string;
  maxStock?: string;
  shelfLifeDays?: number;
  storageCondition?: string;
  defaultSupplierId?: string;
  leadTimeDays?: number;
  moq?: string;
  orderMultiple?: string;
  valuationMethod: string;
  taxRate: string;
  defaultGlAccount?: string;
  defaultCostCenter?: string;
  pricingUnit?: string;
  assetCategory?: string;
  usefulLifeYears?: number;
  attributesText?: string;
}

const EMPTY_VALUES: MaterialFormValues = {
  purchaseCategory: 'raw_material',
  materialGroupId: '',
  materialName: '',
  sourceType: 'purchased',
  specialFlags: [],
  baseUnit: 'kg',
  isStockManaged: true,
  isMrp: true,
  isBomAllowed: true,
  isBatchManaged: true,
  isSerialManaged: false,
  isQualityInspection: true,
  isAsset: false,
  valuationMethod: 'moving_average',
  taxRate: '13',
};

/**
 * Form-driven wiring for the CreatableSelect / ArchiveSelect controls:
 * they require explicit value+onChange (antd Form.Item injection does not
 * satisfy their prop types), so each one reads/writes the form directly.
 */
function useFieldControl<T>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  form: any,
  name: string,
) {
  const value = Form.useWatch(name, form) as T | undefined;
  return {
    value,
    onChange: (v: T | undefined) => {
      form.setFieldValue(name, v);
    },
  };
}

function toValues(m: Material): MaterialFormValues {
  return {
    purchaseCategory: m.purchaseCategory,
    materialGroupId: m.materialGroupId,
    materialName: m.materialName,
    specModel: m.specModel ?? undefined,
    manufacturerModel: m.manufacturerModel ?? undefined,
    manufacturerId: m.manufacturerId ?? undefined,
    materialType: m.materialType ?? undefined,
    sourceType: m.sourceType,
    specialFlags: m.specialFlags,
    remarks: m.remarks ?? undefined,
    baseUnit: m.baseUnit,
    procurementUnit: m.procurementUnit ?? undefined,
    productionUnit: m.productionUnit ?? undefined,
    procurementConversionFactor: m.procurementConversionFactor ?? undefined,
    productionConversionFactor: m.productionConversionFactor ?? undefined,
    packageSpec: m.packageSpec ?? undefined,
    minPackageQty: m.minPackageQty ?? undefined,
    dynAttrs: Object.fromEntries(
      Object.entries(m.attributes ?? {}).map(([k, v]) => [k, String(v ?? '')]),
    ),
    isStockManaged: m.isStockManaged,
    isMrp: m.isMrp,
    isBomAllowed: m.isBomAllowed,
    isBatchManaged: m.isBatchManaged,
    isSerialManaged: m.isSerialManaged,
    isQualityInspection: m.isQualityInspection,
    isAsset: m.isAsset,
    defaultWarehouseId: m.defaultWarehouseId ?? undefined,
    safetyStock: m.safetyStock ?? undefined,
    minStock: m.minStock ?? undefined,
    maxStock: m.maxStock ?? undefined,
    shelfLifeDays: m.shelfLifeDays ?? undefined,
    storageCondition: m.storageCondition ?? undefined,
    defaultSupplierId: m.defaultSupplierId ?? undefined,
    leadTimeDays: m.leadTimeDays ?? undefined,
    moq: m.moq ?? undefined,
    orderMultiple: m.orderMultiple ?? undefined,
    valuationMethod: m.valuationMethod,
    taxRate: m.taxRate,
    defaultGlAccount: m.defaultGlAccount ?? undefined,
    defaultCostCenter: m.defaultCostCenter ?? undefined,
    pricingUnit: m.pricingUnit ?? undefined,
    assetCategory: m.assetCategory ?? undefined,
    usefulLifeYears: m.usefulLifeYears ?? undefined,
    attributesText:
      m.attributes && Object.keys(m.attributes).length > 0
        ? JSON.stringify(m.attributes, null, 2)
        : '',
  };
}

function clean<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === '' || v === undefined) continue;
    out[k] = v;
  }
  return out as T;
}

/**
 * 物料主数据 (design 2026-12-14): editor above + read-only selectable table
 * below (the 2026-12-06 TableEditor pattern). Category drives the control
 * flag defaults from the server-side profile; the lifecycle is
 * 草稿 → 提交 → 审批启用； major changes on an active material go through
 * the pending-change approval and never touch the live values first.
 */
export function MaterialsPage({ user }: { user: SessionUser }) {
  const [rows, setRows] = useState<Material[]>([]);
  const [profiles, setProfiles] = useState<PurchaseCategoryProfile[]>([]);
  const [groups, setGroups] = useState<MaterialGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Material | null>(null);
  const [dirty, setDirty] = useState(false);
  const [form] = Form.useForm<MaterialFormValues>();
  const category = Form.useWatch('purchaseCategory', form) as PurchaseCategory | undefined;
  const manufacturerCtl = useFieldControl<string>(form, 'manufacturerId');
  const baseUnitCtl = useFieldControl<string>(form, 'baseUnit');
  const procurementUnitCtl = useFieldControl<string>(form, 'procurementUnit');
  const productionUnitCtl = useFieldControl<string>(form, 'productionUnit');
  const warehouseCtl = useFieldControl<string>(form, 'defaultWarehouseId');
  const supplierCtl = useFieldControl<string>(form, 'defaultSupplierId');
  const taxRateCtl = useFieldControl<string>(form, 'taxRate');
  const glAccountCtl = useFieldControl<string>(form, 'defaultGlAccount');
  const costCenterCtl = useFieldControl<string>(form, 'defaultCostCenter');
  const pricingUnitCtl = useFieldControl<string>(form, 'pricingUnit');

  const canCreate = hasPerm(user, 'material:create');
  const canEdit = hasPerm(user, 'material:edit');
  const canSubmit = hasPerm(user, 'material:submit');
  const canApprove = hasPerm(user, 'material:approve');

  // Trial version: the attribute fields shown for a material come from the
  // selected group's field set (e.g. glass cloth shows 等级, glue does not).
  const groupIdWatch = Form.useWatch('materialGroupId', form) as string | undefined;
  const [attrFields, setAttrFields] = useState<MaterialAttributeField[]>([]);
  useEffect(() => {
    if (!groupIdWatch) {
      setAttrFields([]);
      return;
    }
    let cancelled = false;
    fetchMaterialAttributeFields(groupIdWatch)
      .then((fields) => {
        if (!cancelled) setAttrFields(fields);
      })
      .catch(() => {
        if (!cancelled) setAttrFields([]);
      });
    return () => {
      cancelled = true;
    };
  }, [groupIdWatch]);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [m, p, g] = await Promise.all([
        fetchMaterials(),
        fetchMaterialProfiles(),
        fetchMaterialGroups(),
      ]);
      setRows(m.list);
      setProfiles(p);
      setGroups(g);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    form.setFieldsValue(EMPTY_VALUES);
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload]);

  const profile = useMemo(
    () => profiles.find((p) => p.category === category),
    [profiles, category],
  );
  const categoryGroups = useMemo(
    () => groups.filter((g) => g.category === category && g.isActive),
    [groups, category],
  );

  const resetEditor = useCallback(() => {
    form.resetFields();
    form.setFieldsValue(EMPTY_VALUES);
    setSelected(null);
    setDirty(false);
  }, [form]);

  const fillRow = (row: Material) => {
    form.resetFields();
    form.setFieldsValue(toValues(row));
    setSelected(row);
    setDirty(false);
  };

  const selectRow = (row: Material) => {
    if (selected?.id === row.id) return;
    if (dirty) {
      Modal.confirm({
        title: '有未保存的修改',
        content: '有未保存的修改，是否放弃？放弃后将加载所选行。',
        okText: '放弃并切换',
        cancelText: '继续编辑',
        onOk: () => fillRow(row),
      });
      return;
    }
    fillRow(row);
  };

  /** In create mode, picking a category applies its profile defaults. */
  const onCategoryChange = (next: PurchaseCategory) => {
    if (selected) return;
    const p = profiles.find((x) => x.category === next);
    if (!p) return;
    form.setFieldsValue({
      purchaseCategory: next,
      materialGroupId: undefined,
      isStockManaged: p.defaults.isStockManaged,
      isMrp: p.defaults.isMrp,
      isBomAllowed: p.defaults.isBomAllowed,
      isBatchManaged: p.defaults.isBatchManaged,
      isSerialManaged: p.defaults.isSerialManaged,
      isQualityInspection: p.defaults.isQualityInspection,
      isAsset: p.defaults.isAsset,
      valuationMethod: p.defaultValuationMethod,
      taxRate: p.defaultTaxRate,
    });
  };

  const buildPayload = (values: MaterialFormValues) => {
    let attributes: Record<string, unknown> = {};
    if (values.attributesText?.trim()) {
      try {
        attributes = JSON.parse(values.attributesText) as Record<string, unknown>;
      } catch {
        throw new Error('类别专属属性必须是合法的 JSON');
      }
    }
    // Category-defined fields (rendered dynamically) merge over the JSON.
    for (const [k, v] of Object.entries(values.dynAttrs ?? {})) {
      if (v !== undefined && v !== '') attributes[k] = v;
    }
    const { attributesText: _ignored, dynAttrs: _dyn, ...rest } = values;
    // The tax-rate dictionary stores labels like "13%"; the material field
    // itself is the bare percent number.
    const taxRate = String(values.taxRate ?? '').replace('%', '');
    return clean({ ...rest, taxRate, attributes }) as unknown as CreateMaterialRequest;
  };

  const doCreate = async (values: MaterialFormValues) => {
    const payload = buildPayload(values);
    const dup = await checkMaterialDuplicate({
      name: values.materialName,
      specModel: values.specModel,
      manufacturerId: values.manufacturerId,
    });
    const hits = [...dup.exact, ...dup.similar];
    if (hits.length > 0) {
      await new Promise<void>((resolve, reject) => {
        Modal.confirm({
          title: '发现疑似重复物料',
          width: 560,
          content: (
            <Space direction="vertical">
              <Text>以下物料与本次新建的名称+规格+制造工厂相同或相近，请确认不是一物多码：</Text>
              {hits.map((h) => (
                <Text key={h.id}>
                  {h.materialCode} · {h.materialName} · {h.specModel ?? '无规格'} ·{' '}
                  {h.manufacturerName ?? '无工厂'}（{MATERIAL_STATUS_LABELS[h.status]}）
                </Text>
              ))}
            </Space>
          ),
          okText: '仍要新建',
          cancelText: '取消新建',
          onOk: () => resolve(),
          onCancel: () => reject(new Error('cancelled')),
        });
      });
    }
    const created = await createMaterial(payload);
    void message.success(`物料已创建（草稿）：${created.materialCode}`);
    for (const w of created.warnings) void message.warning(w);
    resetEditor();
    await reload();
  };

  const doUpdate = async (row: Material, values: MaterialFormValues) => {
    const payload = buildPayload(values) as unknown as UpdateMaterialRequest;
    const updated = await updateMaterial(row.id, payload);
    if (updated.hasPendingChange) {
      void message.success('重大变更已提交审批，审批通过前仍按原值执行');
    } else {
      void message.success('物料已保存');
    }
    for (const w of updated.warnings) void message.warning(w);
    resetEditor();
    await reload();
  };

  const onFinish = (values: MaterialFormValues) => {
    const row = selected;
    Modal.confirm({
      title: row ? `是否保存对物料「${row.materialName}」的修改？` : '是否保存新建的物料？',
      content: row
        ? `${row.materialCode} · ${row.materialName}`
        : `${values.materialName}（${PURCHASE_CATEGORY_LABELS[values.purchaseCategory]}）`,
      okText: '保存',
      cancelText: '取消',
      onOk: async () => {
        try {
          if (row) await doUpdate(row, values);
          else await doCreate(values);
        } catch (err) {
          if (err instanceof Error && err.message === 'cancelled') return;
          void message.error(err instanceof Error ? err.message : '保存失败');
          throw err;
        }
      },
    });
  };

  const confirmAction = (
    title: string,
    content: string,
    run: () => Promise<Material>,
    okText = '确认',
  ) => {
    Modal.confirm({
      title,
      content,
      okText,
      cancelText: '取消',
      onOk: async () => {
        try {
          await run();
          void message.success('操作完成');
          resetEditor();
          await reload();
        } catch (err) {
          void message.error(err instanceof Error ? err.message : '操作失败');
          throw err;
        }
      },
    });
  };

  const selectedIndex = selected ? rows.findIndex((r) => r.id === selected.id) : null;

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card title="物料主数据">
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <div
            style={{
              border: '1px solid var(--nx-border)',
              borderRadius: 12,
              padding: 12,
              background: 'var(--nx-surface-muted)',
            }}
          >
            <Space style={{ marginBottom: 12, width: '100%', justifyContent: 'space-between' }}>
              <Space>
                <Text strong>
                  {selected
                    ? `编辑中：${selected.materialCode} · ${selected.materialName}`
                    : '新建物料（草稿）'}
                </Text>
                {selected && (
                  <Tag color={STATUS_COLORS[selected.status]}>
                    {MATERIAL_STATUS_LABELS[selected.status]} · v{selected.version}
                  </Tag>
                )}
                {selected?.incomplete && <Tag color="orange">待补全</Tag>}
                {selected?.hasPendingChange && <Tag color="purple">有待审批变更</Tag>}
                {dirty && <Tag color="orange">有未保存的修改</Tag>}
              </Space>
            </Space>
            {selected?.hasPendingChange && selected.pendingChange && (
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 12 }}
                message="该物料有一项待审批的重大变更（或停用申请），审批通过前单据仍按当前值执行。"
                description={
                  (selected.pendingChange.disable ? '申请停用；' : '') +
                  `变更字段：${Object.keys(selected.pendingChange.fields).join('、') || '无'}` +
                  (selected.pendingChange.note ? `；说明：${selected.pendingChange.note}` : '')
                }
              />
            )}
            <Form
              form={form}
              layout="vertical"
              onFinish={onFinish}
              onValuesChange={() => setDirty(true)}
            >
              <Row gutter={12}>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="采购类别" name="purchaseCategory" rules={[{ required: true }]}>
                    <Select
                      options={profiles.map((p) => ({
                        label: `${p.categoryName}（${p.codePrefix}）`,
                        value: p.category,
                      }))}
                      onChange={(v) => onCategoryChange(v as PurchaseCategory)}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="物料组" name="materialGroupId" rules={[{ required: true }]}>
                    <Select
                      placeholder="先选类别"
                      options={categoryGroups.map((g) => ({
                        label: `${g.name}（${g.code}）`,
                        value: g.id,
                      }))}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="物料名称" name="materialName" rules={[{ required: true }]}>
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="规格型号" name="specModel">
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="制造工厂">
                    <ArchiveSelect kind="manufacturer" placeholder="选择或快速建档" style={{ width: '100%' }} value={manufacturerCtl.value} onChange={(id) => manufacturerCtl.onChange(id)} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="原厂型号" name="manufacturerModel">
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="物料类型" name="materialType">
                    <Select
                      allowClear
                      options={MATERIAL_TYPE_OPTIONS.map((t) => ({ label: t, value: t }))}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="来源" name="sourceType">
                    <Select
                      options={[
                        { label: '外购', value: 'purchased' },
                        { label: '自制', value: 'self_made' },
                        { label: '外购+自制', value: 'both' },
                      ]}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={8} lg={4}>
                  <Form.Item label="基本单位" required>
                    <CreatableSelect typeCode="unit" value={baseUnitCtl.value} onChange={baseUnitCtl.onChange} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={8} lg={4}>
                  <Form.Item label="采购单位">
                    <CreatableSelect typeCode="unit" value={procurementUnitCtl.value} onChange={procurementUnitCtl.onChange} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={8} lg={4}>
                  <Form.Item label="采购换算系数" name="procurementConversionFactor">
                    <Input placeholder="采购单位≠基本单位时必填" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={8} lg={4}>
                  <Form.Item label="生产单位">
                    <CreatableSelect typeCode="unit" value={productionUnitCtl.value} onChange={productionUnitCtl.onChange} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={8} lg={4}>
                  <Form.Item label="生产换算系数" name="productionConversionFactor">
                    <Input placeholder="进BOM时必填" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={8} lg={4}>
                  <Form.Item label="包装规格" name="packageSpec">
                    <Input placeholder="如 220kg/桶" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={8} lg={4}>
                  <Form.Item label="最小包装单位（kg）" name="minPackageQty">
                    <Input placeholder="胶水/溶剂类填，如 25" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={8} lg={4}>
                  <Form.Item label="原厂物料编号（保密）" name="originalFactoryNo">
                    <Input placeholder="仅有权限者可查看，不上对外单据" />
                  </Form.Item>
                </Col>
                {attrFields.map((f) => (
                  <Col key={f.fieldKey} xs={24} sm={8} lg={4}>
                    <Form.Item
                      label={f.label}
                      name={['dynAttrs', f.fieldKey]}
                      rules={f.required ? [{ required: true, message: `${f.label}必填` }] : undefined}
                    >
                      <Input placeholder={f.required ? '必填' : '可空'} />
                    </Form.Item>
                  </Col>
                ))}
                <Col xs={24}>
                  <Form.Item label="控制参数（按类别自动带出，可改；启用后改动走审批）">
                    <Space wrap>
                      {FLAG_FIELDS.map((f) => (
                        <Form.Item key={f.name} name={f.name} valuePropName="checked" style={{ marginBottom: 0 }}>
                          <Switch checkedChildren={f.label} unCheckedChildren={f.label} />
                        </Form.Item>
                      ))}
                    </Space>
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="默认仓库">
                    <ArchiveSelect kind="warehouse" placeholder="开库存时必填" style={{ width: '100%' }} value={warehouseCtl.value} onChange={(id) => warehouseCtl.onChange(id)} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={6} lg={3}>
                  <Form.Item label="安全库存" name="safetyStock">
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={6} lg={3}>
                  <Form.Item label="最低库存" name="minStock">
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={6} lg={3}>
                  <Form.Item label="最高库存" name="maxStock">
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={6} lg={3}>
                  <Form.Item label="保质期（天）" name="shelfLifeDays">
                    <InputNumber style={{ width: '100%' }} min={1} placeholder="开批次必填" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="存储条件" name="storageCondition">
                    <Input placeholder="如 <23℃ / <50%RH" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="默认供应商">
                    <ArchiveSelect kind="supplier" placeholder="可选" style={{ width: '100%' }} value={supplierCtl.value} onChange={(id) => supplierCtl.onChange(id)} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={6} lg={3}>
                  <Form.Item label="提前期（天）" name="leadTimeDays">
                    <InputNumber style={{ width: '100%' }} min={0} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={6} lg={3}>
                  <Form.Item label="最小订购量" name="moq">
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={6} lg={3}>
                  <Form.Item label="订购倍数" name="orderMultiple">
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="估价方式" name="valuationMethod">
                    <Select
                      options={Object.entries(VALUATION_METHOD_LABELS).map(([v, l]) => ({
                        label: l,
                        value: v,
                      }))}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={6} lg={3}>
                  <Form.Item label="税率" required>
                    <CreatableSelect typeCode="tax_rate" value={taxRateCtl.value} onChange={taxRateCtl.onChange} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={5}>
                  <Form.Item label="默认会计科目">
                    <CreatableSelect typeCode="gl_account" value={glAccountCtl.value} onChange={glAccountCtl.onChange} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={5}>
                  <Form.Item label="默认成本中心">
                    <CreatableSelect typeCode="cost_center" value={costCenterCtl.value} onChange={costCenterCtl.onChange} />
                  </Form.Item>
                </Col>
                {category === 'service' && (
                  <Col xs={24} sm={6} lg={3}>
                    <Form.Item label="计价单位">
                      <CreatableSelect typeCode="unit" value={pricingUnitCtl.value} onChange={pricingUnitCtl.onChange} />
                    </Form.Item>
                  </Col>
                )}
                {category === 'fixed_asset' && (
                  <>
                    <Col xs={24} sm={12} lg={5}>
                      <Form.Item label="资产类别" name="assetCategory">
                        <Input placeholder="固定资产必填" />
                      </Form.Item>
                    </Col>
                    <Col xs={24} sm={6} lg={3}>
                      <Form.Item label="预计使用年限" name="usefulLifeYears">
                        <InputNumber style={{ width: '100%' }} min={1} />
                      </Form.Item>
                    </Col>
                  </>
                )}
                <Col xs={24} sm={12} lg={8}>
                  <Form.Item label="特殊标记" name="specialFlags">
                    <Select
                      mode="multiple"
                      options={MATERIAL_SPECIAL_FLAG_OPTIONS.map((f) => ({ label: f, value: f }))}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={8}>
                  <Form.Item label="备注" name="remarks">
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={24} lg={8}>
                  <Form.Item label="类别专属属性（JSON，可空）" name="attributesText">
                    <Input.TextArea rows={1} placeholder='如 {"克重":"7628"}' />
                  </Form.Item>
                </Col>
              </Row>
              <Space wrap>
                <Button type="primary" htmlType="submit" disabled={selected ? !canEdit : !canCreate}>
                  {selected ? '保存修改' : '保存'}
                </Button>
                {selected?.status === 'draft' && canSubmit && (
                  <Button
                    onClick={() =>
                      confirmAction('提交物料审批', `${selected.materialCode} · ${selected.materialName}`, () =>
                        submitMaterial(selected.id),
                      )
                    }
                  >
                    提交审批
                  </Button>
                )}
                {(selected?.status === 'pending' || selected?.hasPendingChange) && canApprove && (
                  <>
                    <Button
                      type="primary"
                      onClick={() =>
                        confirmAction('审批通过', `${selected.materialCode} · ${selected.materialName}`, () =>
                          approveMaterial(selected.id, { decision: 'approved' }),
                        )
                      }
                    >
                      审批通过
                    </Button>
                    <Button
                      danger
                      onClick={() =>
                        confirmAction('驳回', `${selected.materialCode} · ${selected.materialName}`, () =>
                          approveMaterial(selected.id, { decision: 'rejected' }),
                        )
                      }
                    >
                      驳回
                    </Button>
                  </>
                )}
                {selected && selected.status !== 'draft' && selected.status !== 'disabled' && canEdit && (
                  <Button
                    danger
                    onClick={() =>
                      confirmAction(
                        '申请停用该物料？',
                        `${selected.materialCode} · ${selected.materialName}（停用需审批通过才生效）`,
                        () => updateMaterial(selected.id, { disable: true }),
                      )
                    }
                  >
                    申请停用
                  </Button>
                )}
                {selected?.status === 'draft' && canEdit && (
                  <Button
                    danger
                    onClick={() =>
                      confirmAction(
                        '删除该草稿物料？',
                        `${selected.materialCode} · ${selected.materialName}`,
                        async () => {
                          await deleteMaterial(selected.id);
                          return selected;
                        },
                      )
                    }
                  >
                    删除草稿
                  </Button>
                )}
                {(selected || dirty) && (
                  <Button
                    onClick={() => {
                      if (dirty) {
                        Modal.confirm({
                          title: '有未保存的修改',
                          content: '有未保存的修改，是否放弃？',
                          okText: '放弃',
                          cancelText: '继续编辑',
                          onOk: resetEditor,
                        });
                      } else {
                        resetEditor();
                      }
                    }}
                  >
                    取消编辑
                  </Button>
                )}
              </Space>
            </Form>
          </div>
          <DataTable<Material>
            rowKey="id"
            loading={loading}
            dataSource={rows}
            selectedIndex={selectedIndex}
            onRowSelect={(row) => selectRow(row)}
            columns={[
              { title: '物料编码', dataIndex: 'materialCode', width: 150 },
              { title: '名称', dataIndex: 'materialName', width: 200 },
              { title: '规格型号', dataIndex: 'specModel', width: 150, render: (v: string | null) => v ?? '—' },
              {
                title: '类别',
                dataIndex: 'purchaseCategory',
                width: 100,
                render: (v: PurchaseCategory) => PURCHASE_CATEGORY_LABELS[v],
              },
              { title: '物料组', dataIndex: 'materialGroupName', width: 130 },
              { title: '基本单位', dataIndex: 'baseUnit', width: 80 },
              {
                title: '控制参数',
                width: 210,
                ellipsis: false,
                render: (_: unknown, r: Material) =>
                  [
                    r.isStockManaged && '库存',
                    r.isMrp && 'MRP',
                    r.isBomAllowed && 'BOM',
                    r.isBatchManaged && '批次',
                    r.isSerialManaged && '序列号',
                    r.isQualityInspection && '质检',
                    r.isAsset && '资产',
                  ]
                    .filter(Boolean)
                    .join(' / ') || '—',
              },
              {
                title: '状态',
                dataIndex: 'status',
                width: 110,
                ellipsis: false,
                render: (v: Material['status'], r: Material) => (
                  <Space size={4}>
                    <Tag color={STATUS_COLORS[v]}>{MATERIAL_STATUS_LABELS[v]}</Tag>
                    {r.hasPendingChange && <Tag color="purple">待批变更</Tag>}
                    {r.incomplete && <Tag color="orange">待补全</Tag>}
                  </Space>
                ),
              },
              { title: '版本', dataIndex: 'version', width: 60, render: (v: number) => `v${v}` },
            ]}
          />
        </Space>
      </Card>
      <Tabs
        items={[
          { key: 'groups', label: '物料组维护', children: <MaterialGroupsPanel user={user} /> },
          { key: 'profiles', label: '类别默认参数', children: <CategoryProfilesPanel user={user} /> },
        ]}
      />
    </Space>
  );
}

// ------------------------------------------------------------ material groups
function MaterialGroupsPanel({ user }: { user: SessionUser }) {
  const [groups, setGroups] = useState<MaterialGroup[]>([]);
  const [profiles, setProfiles] = useState<PurchaseCategoryProfile[]>([]);
  const [form] = Form.useForm();
  const canEdit = hasPerm(user, 'material:edit');

  const reload = useCallback(async () => {
    const [g, p] = await Promise.all([fetchMaterialGroups(), fetchMaterialProfiles()]);
    setGroups(g);
    setProfiles(p);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const onCreate = (values: { category: PurchaseCategory; code: string; name: string; remarks?: string }) => {
    Modal.confirm({
      title: '是否保存新建的物料组？',
      content: `${PURCHASE_CATEGORY_LABELS[values.category]} · ${values.code} · ${values.name}`,
      okText: '保存',
      cancelText: '取消',
      onOk: async () => {
        try {
          await createMaterialGroup({ ...values, sortOrder: 100 });
          void message.success('物料组已创建');
          form.resetFields();
          await reload();
        } catch (err) {
          void message.error(err instanceof Error ? err.message : '创建失败');
          throw err;
        }
      },
    });
  };

  const toggle = (group: MaterialGroup) => {
    Modal.confirm({
      title: group.isActive ? '是否停用该物料组？' : '是否启用该物料组？',
      content: `${group.name}（${group.code}）`,
      okText: group.isActive ? '停用' : '启用',
      cancelText: '取消',
      onOk: async () => {
        try {
          await updateMaterialGroup(group.id, { isActive: !group.isActive });
          void message.success('已更新');
          await reload();
        } catch (err) {
          void message.error(err instanceof Error ? err.message : '更新失败');
          throw err;
        }
      },
    });
  };

  return (
    <Card title="物料组维护（按采购类别）">
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <Form form={form} layout="inline" onFinish={onCreate}>
          <Form.Item label="类别" name="category" rules={[{ required: true }]}>
            <Select
              style={{ width: 150 }}
              options={profiles.map((p) => ({ label: p.categoryName, value: p.category }))}
            />
          </Form.Item>
          <Form.Item label="组代码" name="code" rules={[{ required: true }]}>
            <Input style={{ width: 90 }} placeholder="如 GB" />
          </Form.Item>
          <Form.Item label="组名称" name="name" rules={[{ required: true }]}>
            <Input style={{ width: 160 }} />
          </Form.Item>
          <Form.Item label="备注" name="remarks">
            <Input style={{ width: 200 }} />
          </Form.Item>
          <Button type="primary" htmlType="submit" disabled={!canEdit}>
            新建物料组
          </Button>
        </Form>
        <DataTable<MaterialGroup>
          rowKey="id"
          dataSource={groups}
          columns={[
            {
              title: '类别',
              dataIndex: 'category',
              width: 110,
              render: (v: PurchaseCategory) => PURCHASE_CATEGORY_LABELS[v],
            },
            { title: '组代码', dataIndex: 'code', width: 90 },
            { title: '组名称', dataIndex: 'name', width: 200 },
            { title: '备注', dataIndex: 'remarks', width: 260, render: (v: string | null) => v ?? '—' },
            {
              title: '状态',
              dataIndex: 'isActive',
              width: 90,
              render: (v: boolean) => <Tag color={v ? 'green' : 'red'}>{v ? '启用' : '停用'}</Tag>,
            },
            {
              title: '操作',
              width: 100,
              ellipsis: false,
              render: (_: unknown, r: MaterialGroup) =>
                canEdit ? (
                  <Button size="small" danger={r.isActive} onClick={() => toggle(r)}>
                    {r.isActive ? '停用' : '启用'}
                  </Button>
                ) : null,
            },
          ]}
        />
      </Space>
    </Card>
  );
}

// ---------------------------------------------------------- category profiles
function CategoryProfilesPanel({ user }: { user: SessionUser }) {
  const [profiles, setProfiles] = useState<PurchaseCategoryProfile[]>([]);
  const [selected, setSelected] = useState<PurchaseCategoryProfile | null>(null);
  const [form] = Form.useForm();
  const canUpdate = hasPerm(user, 'dictionary:update');
  const profileTaxCtl = useFieldControl<string>(form, 'defaultTaxRate');

  const reload = useCallback(async () => {
    setProfiles(await fetchMaterialProfiles());
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const selectProfile = (p: PurchaseCategoryProfile) => {
    setSelected(p);
    form.setFieldsValue({
      ...p.defaults,
      defaultValuationMethod: p.defaultValuationMethod,
      defaultTaxRate: p.defaultTaxRate,
      ...Object.fromEntries(
        Object.entries(p.processes).map(([k, v]) => [`process_${k}`, v]),
      ),
    });
  };

  const onSave = (values: Record<string, unknown>) => {
    if (!selected) return;
    const defaults = Object.fromEntries(FLAG_FIELDS.map((f) => [f.name, values[f.name]]));
    const processes = Object.fromEntries(
      Object.keys(PROCESS_LABELS).map((k) => [k, values[`process_${k}`]]),
    );
    Modal.confirm({
      title: `是否保存「${selected.categoryName}」的默认参数？`,
      content: '只影响之后新建的物料，不改已存在的物料。',
      okText: '保存',
      cancelText: '取消',
      onOk: async () => {
        try {
          await updateMaterialProfile(selected.category, {
            defaults: defaults as never,
            defaultValuationMethod: values.defaultValuationMethod as never,
            defaultTaxRate: String(values.defaultTaxRate).replace('%', ''),
            processes: processes as never,
          });
          void message.success('默认参数已更新');
          setSelected(null);
          await reload();
        } catch (err) {
          void message.error(err instanceof Error ? err.message : '保存失败');
          throw err;
        }
      },
    });
  };

  const selectedIndex = selected ? profiles.findIndex((p) => p.category === selected.category) : null;

  return (
    <Card title="采购类别默认参数与可用流程（点行编辑）">
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        {selected && (
          <div
            style={{
              border: '1px solid var(--nx-border)',
              borderRadius: 12,
              padding: 12,
              background: 'var(--nx-surface-muted)',
            }}
          >
            <Text strong>编辑中：{selected.categoryName}</Text>
            <Form form={form} layout="vertical" onFinish={onSave} style={{ marginTop: 12 }}>
              <Space wrap>
                {FLAG_FIELDS.map((f) => (
                  <Form.Item key={f.name} name={f.name} valuePropName="checked" style={{ marginBottom: 0 }}>
                    <Switch checkedChildren={f.label} unCheckedChildren={f.label} />
                  </Form.Item>
                ))}
              </Space>
              <Space wrap style={{ marginTop: 8 }}>
                {Object.entries(PROCESS_LABELS).map(([key, label]) => (
                  <Form.Item key={key} name={`process_${key}`} valuePropName="checked" style={{ marginBottom: 0 }}>
                    <Switch checkedChildren={label} unCheckedChildren={label} />
                  </Form.Item>
                ))}
              </Space>
              <Row gutter={12} style={{ marginTop: 12 }}>
                <Col xs={12} lg={6}>
                  <Form.Item label="默认估价方式" name="defaultValuationMethod">
                    <Select
                      options={Object.entries(VALUATION_METHOD_LABELS).map(([v, l]) => ({
                        label: l,
                        value: v,
                      }))}
                    />
                  </Form.Item>
                </Col>
                <Col xs={12} lg={6}>
                  <Form.Item label="默认税率">
                    <CreatableSelect typeCode="tax_rate" value={profileTaxCtl.value} onChange={profileTaxCtl.onChange} />
                  </Form.Item>
                </Col>
                <Col xs={24} lg={6}>
                  <Button type="primary" htmlType="submit" disabled={!canUpdate} style={{ marginTop: 30 }}>
                    保存修改
                  </Button>
                </Col>
              </Row>
            </Form>
          </div>
        )}
        <DataTable<PurchaseCategoryProfile>
          rowKey="category"
          dataSource={profiles}
          selectedIndex={selectedIndex}
          onRowSelect={(row) => selectProfile(row)}
          columns={[
            { title: '类别', dataIndex: 'categoryName', width: 120 },
            { title: '编码前缀', dataIndex: 'codePrefix', width: 90 },
            {
              title: '默认控制参数',
              width: 260,
              ellipsis: false,
              render: (_: unknown, r: PurchaseCategoryProfile) =>
                [
                  r.defaults.isStockManaged && '库存',
                  r.defaults.isMrp && 'MRP',
                  r.defaults.isBomAllowed && 'BOM',
                  r.defaults.isBatchManaged && '批次',
                  r.defaults.isSerialManaged && '序列号',
                  r.defaults.isQualityInspection && '质检',
                  r.defaults.isAsset && '资产',
                ]
                  .filter(Boolean)
                  .join(' / ') || '—',
            },
            {
              title: '默认估价',
              dataIndex: 'defaultValuationMethod',
              width: 130,
              render: (v: string) => VALUATION_METHOD_LABELS[v as keyof typeof VALUATION_METHOD_LABELS] ?? v,
            },
            { title: '默认税率', dataIndex: 'defaultTaxRate', width: 90, render: (v: string) => `${v}%` },
            {
              title: '可用流程',
              width: 320,
              ellipsis: false,
              render: (_: unknown, r: PurchaseCategoryProfile) =>
                Object.entries(r.processes)
                  .filter(([, v]) => v)
                  .map(([k]) => PROCESS_LABELS[k])
                  .join(' / ') || '—',
            },
          ]}
        />
      </Space>
    </Card>
  );
}
