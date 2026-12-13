import { useEffect, useState } from 'react';
import { Button, Form, Input, Modal, Select, Space, message } from 'antd';
import {
  PURCHASE_CATEGORY_LABELS,
  type Material,
  type MaterialGroup,
  type PurchaseCategory,
  type PurchaseCategoryProfile,
} from '@nexora/shared';
import {
  createMaterial,
  fetchActiveMaterials,
  fetchMaterialGroups,
  fetchMaterialProfiles,
} from './api';

const QUICK_UNITS = ['kg', 't', 'L', '张', '卷', '桶', '箱', '包', 'm', '㎡', '件', '个', '台', '套', '次', '项'];

function materialLabel(m: Material): string {
  return (
    `${m.materialCode} ${m.materialName}` +
    (m.specModel ? `（${m.specModel}）` : '') +
    (m.status === 'draft' ? '（未启用）' : '')
  );
}

/**
 * MaterialPicker (design 2026-12-14 §五): the material selector for PR/PO
 * line editors. The list comes from /materials/active — only ACTIVE
 * materials are selectable. A material quick-created here is the single
 * carve-out: it is a DRAFT （未启用） and may sit on the current document's
 * lines, visibly flagged, until it is approved in 物料主数据.
 */
export function MaterialPicker({
  value,
  onPick,
}: {
  value?: string;
  onPick: (material: Material | undefined) => void;
}) {
  const [active, setActive] = useState<Material[]>([]);
  const [drafts, setDrafts] = useState<Material[]>([]);
  const [quickOpen, setQuickOpen] = useState(false);
  const [profiles, setProfiles] = useState<PurchaseCategoryProfile[]>([]);
  const [groups, setGroups] = useState<MaterialGroup[]>([]);
  const [form] = Form.useForm();
  const quickCategory = Form.useWatch('purchaseCategory', form) as PurchaseCategory | undefined;

  useEffect(() => {
    fetchActiveMaterials().then(setActive).catch(() => undefined);
  }, []);

  const all = [...active, ...drafts];

  const openQuickCreate = () => {
    form.resetFields();
    form.setFieldsValue({ purchaseCategory: 'raw_material', baseUnit: 'kg' });
    setQuickOpen(true);
    Promise.all([fetchMaterialProfiles(), fetchMaterialGroups()])
      .then(([p, g]) => {
        setProfiles(p);
        setGroups(g);
      })
      .catch(() => undefined);
  };

  const doQuickCreate = async (values: {
    materialName: string;
    specModel?: string;
    purchaseCategory: PurchaseCategory;
    materialGroupId: string;
    baseUnit: string;
  }) => {
    try {
      const created = await createMaterial({
        ...values,
        sourceType: 'purchased',
        specialFlags: [],
        attributes: {},
        quickCreate: true,
        createdFrom: 'inline',
      });
      setDrafts((prev) => [...prev, created]);
      setQuickOpen(false);
      void message.success(`已快速新建物料（草稿，未启用）：${created.materialCode}`);
      onPick(created);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '快速新建失败');
    }
  };

  return (
    <Space.Compact style={{ width: '100%' }}>
      <Select
        allowClear
        showSearch
        placeholder="只列启用物料：编码 + 名称 + 规格"
        value={value}
        optionFilterProp="label"
        options={all.map((m) => ({ label: materialLabel(m), value: m.id }))}
        onChange={(id) => onPick(id ? all.find((m) => m.id === id) : undefined)}
        style={{ width: '100%' }}
      />
      <Button onClick={openQuickCreate}>快速新建</Button>
      <Modal
        title="快速新建物料（草稿）"
        open={quickOpen}
        footer={null}
        onCancel={() => setQuickOpen(false)}
        width="min(520px, calc(100vw - 32px))"
      >
        <Form layout="vertical" form={form} onFinish={doQuickCreate}>
          <Form.Item label="物料名称" name="materialName" rules={[{ required: true }]}>
            <Input placeholder="如 玻璃布" />
          </Form.Item>
          <Form.Item label="规格型号" name="specModel">
            <Input placeholder="如 7628" />
          </Form.Item>
          <Form.Item label="采购类别" name="purchaseCategory" rules={[{ required: true }]}>
            <Select
              options={profiles.map((p) => ({
                label: PURCHASE_CATEGORY_LABELS[p.category],
                value: p.category,
              }))}
              onChange={() => form.setFieldValue('materialGroupId', undefined)}
            />
          </Form.Item>
          <Form.Item label="物料组" name="materialGroupId" rules={[{ required: true }]}>
            <Select
              options={groups
                .filter((g) => g.category === quickCategory && g.isActive)
                .map((g) => ({ label: `${g.name}（${g.code}）`, value: g.id }))}
            />
          </Form.Item>
          <Form.Item label="基本单位" name="baseUnit" rules={[{ required: true }]}>
            <Select options={QUICK_UNITS.map((u) => ({ label: u, value: u }))} />
          </Form.Item>
          <p style={{ color: 'var(--nx-text-muted)', marginTop: 0 }}>
            快速新建的物料是草稿（待补全、未启用）：可先放在本单据行上并带「未启用」标记，
            需在物料主数据里补全并审批启用后才能进 BOM / MRP。
          </p>
          <Button type="primary" htmlType="submit" block>
            创建草稿并选用
          </Button>
        </Form>
      </Modal>
    </Space.Compact>
  );
}
