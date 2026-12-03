import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import type {
  DeliveryWarehouse,
  DictionaryOption,
  Manufacturer,
  OptionType,
  Supplier,
} from '@nexora/shared';
import {
  createDeliveryWarehouse,
  createDictionaryOption,
  createManufacturer,
  createSupplier,
  fetchAllDeliveryWarehouses,
  fetchAllSuppliers,
  fetchDictionaryOptions,
  fetchManufacturers,
  fetchOptionTypes,
  updateDeliveryWarehouse,
  updateDictionaryOption,
  updateManufacturer,
  updateOptionType,
  updateSupplier,
  type SessionUser,
} from './api';
import { hasPerm } from './purchase';

const { Text } = Typography;

function StatusTag({ status }: { status: string }) {
  return (
    <Tag color={status === 'enabled' ? 'green' : 'red'}>
      {status === 'enabled' ? '启用' : '停用'}
    </Tag>
  );
}

function RecordFlags({ incomplete, createdFrom }: { incomplete: boolean; createdFrom: string }) {
  return (
    <Space size={4}>
      {incomplete && <Tag color="orange">待补全</Tag>}
      {createdFrom === 'inline' && <Tag color="blue">下拉快速创建</Tag>}
    </Space>
  );
}

/** The per-category 「允许下拉直接新增」 switch that lives on every maintenance page. */
function InlineCreateSwitch({
  typeCode,
  user,
}: {
  typeCode: string;
  user: SessionUser;
}) {
  const [type, setType] = useState<OptionType | null>(null);
  useEffect(() => {
    fetchOptionTypes()
      .then((types) => setType(types.find((t) => t.code === typeCode) ?? null))
      .catch(() => undefined);
  }, [typeCode]);
  if (!type) return null;
  const editable = hasPerm(user, 'dictionary:update');
  return (
    <Space>
      <Text type="secondary">允许下拉直接新增：</Text>
      <Switch
        checked={type.allowInlineCreate}
        disabled={!editable}
        onChange={(checked) => {
          updateOptionType(typeCode, checked)
            .then((updated) => {
              setType(updated);
              void message.success(checked ? '已开启下拉直接新增' : '已关闭下拉直接新增');
            })
            .catch((err) => void message.error(err instanceof Error ? err.message : '更新失败'));
        }}
      />
      {!editable && <Text type="secondary">（需 dictionary:update 权限）</Text>}
    </Space>
  );
}

// ------------------------------------------------------------------ suppliers
export function SuppliersPage({ user }: { user: SessionUser }) {
  const [rows, setRows] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm();

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      // Maintenance shows every record, including disabled ones.
      const data = await fetchAllSuppliers();
      setRows(data.list);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  const openEdit = (record: Supplier | null) => {
    setEditing(record);
    setCreating(record === null);
    form.setFieldsValue(
      record ?? { name: '', address: '', contactName: '', contactPhone: '', contactEmail: '', manufacturerName: '' },
    );
  };

  const onSave = async (values: {
    name: string;
    address?: string;
    contactName?: string;
    contactPhone?: string;
    contactEmail?: string;
    manufacturerName?: string;
  }) => {
    try {
      if (editing) {
        await updateSupplier(editing.id, { ...values, incomplete: false });
        void message.success('供应商已更新');
      } else {
        const result = await createSupplier({
          ...values,
          quickCreate: false,
          createdFrom: 'maintenance',
        });
        void message.success(
          result.alreadyExists ? `供应商「${result.record.name}」已存在` : '供应商已创建',
        );
      }
      setEditing(null);
      setCreating(false);
      await reload();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '保存失败');
    }
  };

  const toggle = async (record: Supplier) => {
    try {
      await updateSupplier(record.id, {
        status: record.status === 'enabled' ? 'disabled' : 'enabled',
      });
      await reload();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '更新失败');
    }
  };

  return (
    <Card
      title="供应商维护"
      extra={
        <Space>
          <InlineCreateSwitch typeCode="supplier" user={user} />
          {hasPerm(user, 'supplier:create') && (
            <Button type="primary" onClick={() => openEdit(null)}>
              新建供应商
            </Button>
          )}
        </Space>
      }
    >
      <Table
        rowKey="id"
        loading={loading}
        dataSource={rows}
        columns={[
          { title: '名称', dataIndex: 'name' },
          { title: '地址', dataIndex: 'address', render: (v: string | null) => v ?? '—' },
          { title: '联系人', dataIndex: 'contactName', render: (v: string | null) => v ?? '—' },
          { title: '电话', dataIndex: 'contactPhone', render: (v: string | null) => v ?? '—' },
          { title: '邮箱', dataIndex: 'contactEmail', render: (v: string | null) => v ?? '—' },
          {
            title: '标记',
            render: (_: unknown, r: Supplier) => (
              <RecordFlags incomplete={r.incomplete} createdFrom={r.createdFrom} />
            ),
          },
          { title: '状态', dataIndex: 'status', render: (v: string) => <StatusTag status={v} /> },
          {
            title: '操作',
            render: (_: unknown, r: Supplier) => (
              <Space>
                {hasPerm(user, 'supplier:update') && (
                  <Button size="small" onClick={() => openEdit(r)}>
                    编辑
                  </Button>
                )}
                {hasPerm(user, 'supplier:update') && (
                  <Button size="small" danger={r.status === 'enabled'} onClick={() => void toggle(r)}>
                    {r.status === 'enabled' ? '停用' : '启用'}
                  </Button>
                )}
              </Space>
            ),
          },
        ]}
      />
      <Modal
        title={editing ? `编辑供应商：${editing.name}` : '新建供应商'}
        open={!!editing || creating}
        footer={null}
        onCancel={() => {
          setEditing(null);
          setCreating(false);
        }}
      >
        <Form form={form} layout="vertical" onFinish={onSave}>
          <Form.Item label="名称" name="name" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="地址" name="address">
            <Input />
          </Form.Item>
          <Form.Item label="联系人" name="contactName">
            <Input />
          </Form.Item>
          <Form.Item label="电话" name="contactPhone">
            <Input />
          </Form.Item>
          <Form.Item label="邮箱" name="contactEmail">
            <Input />
          </Form.Item>
          <Form.Item label="制造工厂（文本）" name="manufacturerName">
            <Input />
          </Form.Item>
          <Button type="primary" htmlType="submit" block>
            保存
          </Button>
        </Form>
      </Modal>
    </Card>
  );
}

// --------------------------------------------------------------- manufacturers
export function ManufacturersPage({ user }: { user: SessionUser }) {
  const [rows, setRows] = useState<Manufacturer[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Manufacturer | null>(null);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm();

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchManufacturers();
      setRows(data.list);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  const openEdit = (record: Manufacturer | null) => {
    setEditing(record);
    setCreating(record === null);
    form.setFieldsValue(
      record ?? { name: '', address: '', contactName: '', contactPhone: '', contactEmail: '' },
    );
  };

  const onSave = async (values: {
    name: string;
    address?: string;
    contactName?: string;
    contactPhone?: string;
    contactEmail?: string;
  }) => {
    try {
      if (editing) {
        await updateManufacturer(editing.id, { ...values, incomplete: false });
        void message.success('制造工厂已更新');
      } else {
        const result = await createManufacturer({
          ...values,
          quickCreate: false,
          createdFrom: 'maintenance',
        });
        void message.success(
          result.alreadyExists ? `制造工厂「${result.record.name}」已存在` : '制造工厂已创建',
        );
      }
      setEditing(null);
      setCreating(false);
      await reload();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '保存失败');
    }
  };

  const toggle = async (record: Manufacturer) => {
    try {
      await updateManufacturer(record.id, {
        status: record.status === 'enabled' ? 'disabled' : 'enabled',
      });
      await reload();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '更新失败');
    }
  };

  return (
    <Card
      title="制造工厂维护"
      extra={
        <Space>
          <InlineCreateSwitch typeCode="manufacturer" user={user} />
          {hasPerm(user, 'manufacturer:create') && (
            <Button type="primary" onClick={() => openEdit(null)}>
              新建制造工厂
            </Button>
          )}
        </Space>
      }
    >
      <Table
        rowKey="id"
        loading={loading}
        dataSource={rows}
        columns={[
          { title: '名称', dataIndex: 'name' },
          { title: '地址', dataIndex: 'address', render: (v: string | null) => v ?? '—' },
          { title: '联系人', dataIndex: 'contactName', render: (v: string | null) => v ?? '—' },
          { title: '电话', dataIndex: 'contactPhone', render: (v: string | null) => v ?? '—' },
          { title: '邮箱', dataIndex: 'contactEmail', render: (v: string | null) => v ?? '—' },
          {
            title: '标记',
            render: (_: unknown, r: Manufacturer) => (
              <RecordFlags incomplete={r.incomplete} createdFrom={r.createdFrom} />
            ),
          },
          { title: '状态', dataIndex: 'status', render: (v: string) => <StatusTag status={v} /> },
          {
            title: '操作',
            render: (_: unknown, r: Manufacturer) => (
              <Space>
                {hasPerm(user, 'manufacturer:update') && (
                  <Button size="small" onClick={() => openEdit(r)}>
                    编辑
                  </Button>
                )}
                {hasPerm(user, 'manufacturer:update') && (
                  <Button size="small" danger={r.status === 'enabled'} onClick={() => void toggle(r)}>
                    {r.status === 'enabled' ? '停用' : '启用'}
                  </Button>
                )}
              </Space>
            ),
          },
        ]}
      />
      <Modal
        title={editing ? `编辑制造工厂：${editing.name}` : '新建制造工厂'}
        open={!!editing || creating}
        footer={null}
        onCancel={() => {
          setEditing(null);
          setCreating(false);
        }}
      >
        <Form form={form} layout="vertical" onFinish={onSave}>
          <Form.Item label="名称" name="name" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="地址" name="address">
            <Input />
          </Form.Item>
          <Form.Item label="联系人" name="contactName">
            <Input />
          </Form.Item>
          <Form.Item label="电话" name="contactPhone">
            <Input />
          </Form.Item>
          <Form.Item label="邮箱" name="contactEmail">
            <Input />
          </Form.Item>
          <Button type="primary" htmlType="submit" block>
            保存
          </Button>
        </Form>
      </Modal>
    </Card>
  );
}

// ----------------------------------------------------------------- warehouses
export function WarehousesPage({ user }: { user: SessionUser }) {
  const [rows, setRows] = useState<DeliveryWarehouse[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<DeliveryWarehouse | null>(null);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm();

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAllDeliveryWarehouses();
      setRows(data.list);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  const openEdit = (record: DeliveryWarehouse | null) => {
    setEditing(record);
    setCreating(record === null);
    form.setFieldsValue(
      record ?? { name: '', address: '', consigneeCompany: '', consigneeName: '', consigneePhone: '' },
    );
  };

  const onSave = async (values: {
    name: string;
    address?: string;
    consigneeCompany?: string;
    consigneeName?: string;
    consigneePhone?: string;
  }) => {
    try {
      if (editing) {
        await updateDeliveryWarehouse(editing.id, { ...values, incomplete: false });
        void message.success('仓库已更新');
      } else {
        const result = await createDeliveryWarehouse({
          ...values,
          quickCreate: false,
          createdFrom: 'maintenance',
        });
        void message.success(
          result.alreadyExists ? `仓库「${result.record.name}」已存在` : '仓库已创建',
        );
      }
      setEditing(null);
      setCreating(false);
      await reload();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '保存失败');
    }
  };

  const toggle = async (record: DeliveryWarehouse) => {
    try {
      await updateDeliveryWarehouse(record.id, {
        status: record.status === 'enabled' ? 'disabled' : 'enabled',
      });
      await reload();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '更新失败');
    }
  };

  return (
    <Card
      title="收货仓库维护"
      extra={
        <Space>
          <InlineCreateSwitch typeCode="warehouse" user={user} />
          {hasPerm(user, 'warehouse:create') && (
            <Button type="primary" onClick={() => openEdit(null)}>
              新建仓库
            </Button>
          )}
        </Space>
      }
    >
      <Table
        rowKey="id"
        loading={loading}
        dataSource={rows}
        columns={[
          { title: '名称', dataIndex: 'name' },
          { title: '地址', dataIndex: 'address' },
          { title: '收货公司', dataIndex: 'consigneeCompany', render: (v: string | null) => v ?? '—' },
          { title: '收货人', dataIndex: 'consigneeName', render: (v: string | null) => v ?? '—' },
          { title: '收货电话', dataIndex: 'consigneePhone', render: (v: string | null) => v ?? '—' },
          {
            title: '标记',
            render: (_: unknown, r: DeliveryWarehouse) => (
              <RecordFlags incomplete={r.incomplete} createdFrom={r.createdFrom} />
            ),
          },
          { title: '状态', dataIndex: 'status', render: (v: string) => <StatusTag status={v} /> },
          {
            title: '操作',
            render: (_: unknown, r: DeliveryWarehouse) => (
              <Space>
                {hasPerm(user, 'warehouse:update') && (
                  <Button size="small" onClick={() => openEdit(r)}>
                    编辑
                  </Button>
                )}
                {hasPerm(user, 'warehouse:update') && (
                  <Button size="small" danger={r.status === 'enabled'} onClick={() => void toggle(r)}>
                    {r.status === 'enabled' ? '停用' : '启用'}
                  </Button>
                )}
              </Space>
            ),
          },
        ]}
      />
      <Modal
        title={editing ? `编辑仓库：${editing.name}` : '新建仓库'}
        open={!!editing || creating}
        footer={null}
        onCancel={() => {
          setEditing(null);
          setCreating(false);
        }}
      >
        <Form form={form} layout="vertical" onFinish={onSave}>
          <Form.Item label="名称" name="name" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="地址" name="address" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="收货公司" name="consigneeCompany">
            <Input />
          </Form.Item>
          <Form.Item label="收货人" name="consigneeName">
            <Input />
          </Form.Item>
          <Form.Item label="收货电话" name="consigneePhone">
            <Input />
          </Form.Item>
          <Button type="primary" htmlType="submit" block>
            保存
          </Button>
        </Form>
      </Modal>
    </Card>
  );
}

// ---------------------------------------------------------------- dictionaries
export function DictionariesPage({ user }: { user: SessionUser }) {
  const [types, setTypes] = useState<OptionType[]>([]);
  const [activeType, setActiveType] = useState<string>('currency');

  useEffect(() => {
    fetchOptionTypes()
      .then((all) => {
        const dicts = all.filter((t) => t.kind === 'dictionary');
        setTypes(dicts);
        if (dicts.length > 0) setActiveType(dicts[0].code);
      })
      .catch(() => undefined);
  }, []);

  return (
    <Card title="字典维护（币种 / 付款方式 / 交货方式 / 单位 / 包装形式）">
      <Tabs
        activeKey={activeType}
        onChange={setActiveType}
        items={types.map((t) => ({ key: t.code, label: t.name }))}
      />
      {types.length > 0 && (
        <DictionaryOptionsPanel key={activeType} typeCode={activeType} user={user} />
      )}
    </Card>
  );
}

function DictionaryOptionsPanel({ typeCode, user }: { typeCode: string; user: SessionUser }) {
  const [rows, setRows] = useState<DictionaryOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<DictionaryOption | null>(null);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm();

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchDictionaryOptions(typeCode);
      setRows(data.list);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [typeCode]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const openEdit = (record: DictionaryOption | null) => {
    setEditing(record);
    setCreating(record === null);
    form.setFieldsValue(record ?? { label: '', code: '', sortOrder: 100, remarks: '' });
  };

  const onSave = async (values: {
    label: string;
    code?: string;
    sortOrder?: number;
    remarks?: string;
  }) => {
    try {
      if (editing) {
        await updateDictionaryOption(typeCode, editing.id, values);
        void message.success('选项已更新');
      } else {
        const result = await createDictionaryOption(typeCode, { ...values, createdFrom: 'maintenance' });
        void message.success(
          result.alreadyExists ? `选项「${result.option.label}」已存在` : '选项已创建',
        );
      }
      setEditing(null);
      setCreating(false);
      await reload();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '保存失败');
    }
  };

  const toggle = async (record: DictionaryOption) => {
    try {
      await updateDictionaryOption(typeCode, record.id, {
        status: record.status === 'enabled' ? 'disabled' : 'enabled',
      });
      await reload();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '更新失败');
    }
  };

  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <Space style={{ width: '100%', justifyContent: 'space-between' }}>
        <InlineCreateSwitch typeCode={typeCode} user={user} />
        {hasPerm(user, 'dictionary:create') && (
          <Button type="primary" onClick={() => openEdit(null)}>
            新建选项
          </Button>
        )}
      </Space>
      <Table
        rowKey="id"
        loading={loading}
        dataSource={rows}
        columns={[
          { title: '选项', dataIndex: 'label' },
          { title: '编码', dataIndex: 'code', render: (v: string | null) => v ?? '—' },
          { title: '排序', dataIndex: 'sortOrder' },
          { title: '备注', dataIndex: 'remarks', render: (v: string | null) => v ?? '—' },
          {
            title: '来源',
            dataIndex: 'createdFrom',
            render: (v: string) => (v === 'inline' ? <Tag color="blue">下拉快速创建</Tag> : '维护界面'),
          },
          { title: '状态', dataIndex: 'status', render: (v: string) => <StatusTag status={v} /> },
          {
            title: '操作',
            render: (_: unknown, r: DictionaryOption) => (
              <Space>
                {hasPerm(user, 'dictionary:update') && (
                  <Button size="small" onClick={() => openEdit(r)}>
                    编辑
                  </Button>
                )}
                {hasPerm(user, 'dictionary:update') && (
                  <Button size="small" danger={r.status === 'enabled'} onClick={() => void toggle(r)}>
                    {r.status === 'enabled' ? '停用' : '启用'}
                  </Button>
                )}
              </Space>
            ),
          },
        ]}
      />
      <Modal
        title={editing ? `编辑选项：${editing.label}` : '新建选项'}
        open={!!editing || creating}
        footer={null}
        onCancel={() => {
          setEditing(null);
          setCreating(false);
        }}
      >
        <Form form={form} layout="vertical" onFinish={onSave}>
          <Form.Item label="选项名称" name="label" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="编码（可选）" name="code">
            <Input />
          </Form.Item>
          <Form.Item label="排序" name="sortOrder">
            <InputNumber style={{ width: '100%' }} min={0} max={9999} />
          </Form.Item>
          <Form.Item label="备注" name="remarks">
            <Input />
          </Form.Item>
          <Button type="primary" htmlType="submit" block>
            保存
          </Button>
        </Form>
      </Modal>
    </Space>
  );
}
