import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Space,
  Switch,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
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
import { DataTable } from './table-editor';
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

/**
 * MaintenancePage (design 2026-12-06 §1): every archive/dictionary
 * maintenance screen converges on the TableEditor pattern — the form
 * (editor area) sits ABOVE a read-only, selectable list; clicking a row
 * loads it into the form; 保存 and 停用/启用 both go through a
 * confirmation dialog; switching rows with unsaved changes asks first.
 * There are no inputs or buttons inside table rows.
 */
interface MaintenancePageProps<T extends { id: string; status: string }, V extends object> {
  /** When set, the page renders inside a Card with this title; otherwise bare. */
  cardTitle?: string;
  entityLabel: string;
  /** Option-type code whose allow_inline_create switch is shown. */
  typeCode: string;
  user: SessionUser;
  canCreate: boolean;
  canUpdate: boolean;
  fetchRows: () => Promise<T[]>;
  columns: ColumnsType<T>;
  emptyValues: V;
  toValues: (row: T) => V;
  renderFields: () => ReactNode;
  onCreate: (values: V) => Promise<string>;
  onUpdate: (id: string, values: V) => Promise<void>;
  onToggleStatus: (row: T) => Promise<void>;
  summarize: (row: T) => string;
  summarizeValues?: (values: V) => string;
}

function MaintenancePage<T extends { id: string; status: string }, V extends object>({
  cardTitle,
  entityLabel,
  typeCode,
  user,
  canCreate,
  canUpdate,
  fetchRows,
  columns,
  emptyValues,
  toValues,
  renderFields,
  onCreate,
  onUpdate,
  onToggleStatus,
  summarize,
  summarizeValues,
}: MaintenancePageProps<T, V>) {
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [editingRow, setEditingRow] = useState<T | null>(null);
  const [dirty, setDirty] = useState(false);
  const [form] = Form.useForm();

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await fetchRows());
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [fetchRows]);

  useEffect(() => {
    form.setFieldsValue(emptyValues);
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload]);

  const resetEditor = useCallback(() => {
    form.resetFields();
    form.setFieldsValue(emptyValues);
    setEditingRow(null);
    setDirty(false);
  }, [form, emptyValues]);

  const fillRow = (row: T) => {
    form.resetFields();
    form.setFieldsValue(toValues(row));
    setEditingRow(row);
    setDirty(false);
  };

  const selectRow = (row: T) => {
    if (editingRow?.id === row.id) return;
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

  const onFinish = (values: V) => {
    if (editingRow) {
      const row = editingRow;
      Modal.confirm({
        title: `是否保存对${entityLabel}的修改？`,
        content: summarize(row),
        okText: '保存',
        cancelText: '取消',
        onOk: async () => {
          try {
            await onUpdate(row.id, values);
            void message.success(`${entityLabel}已更新`);
            resetEditor();
            await reload();
          } catch (err) {
            void message.error(err instanceof Error ? err.message : '保存失败');
            throw err;
          }
        },
      });
    } else {
      Modal.confirm({
        title: `是否保存新建的${entityLabel}？`,
        content: summarizeValues ? summarizeValues(values) : undefined,
        okText: '保存',
        cancelText: '取消',
        onOk: async () => {
          try {
            const msg = await onCreate(values);
            void message.success(msg);
            resetEditor();
            await reload();
          } catch (err) {
            void message.error(err instanceof Error ? err.message : '保存失败');
            throw err;
          }
        },
      });
    }
  };

  const onToggle = () => {
    if (!editingRow) return;
    const row = editingRow;
    const disabling = row.status === 'enabled';
    Modal.confirm({
      title: disabling ? `是否停用该${entityLabel}？` : `是否启用该${entityLabel}？`,
      content: summarize(row),
      okText: disabling ? '停用' : '启用',
      cancelText: '取消',
      okButtonProps: disabling ? { danger: true } : undefined,
      onOk: async () => {
        try {
          await onToggleStatus(row);
          void message.success(disabling ? '已停用' : '已启用');
          resetEditor();
          await reload();
        } catch (err) {
          void message.error(err instanceof Error ? err.message : '更新失败');
          throw err;
        }
      },
    });
  };

  const onCancel = () => {
    if (dirty) {
      Modal.confirm({
        title: '有未保存的修改',
        content: '有未保存的修改，是否放弃？',
        okText: '放弃',
        cancelText: '继续编辑',
        onOk: resetEditor,
      });
      return;
    }
    resetEditor();
  };

  const selectedIndex = editingRow ? rows.findIndex((r) => r.id === editingRow.id) : null;

  const body = (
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
              {editingRow ? `编辑中：${summarize(editingRow)}` : `新建${entityLabel}`}
            </Text>
            {dirty && <Tag color="orange">有未保存的修改</Tag>}
          </Space>
          <InlineCreateSwitch typeCode={typeCode} user={user} />
        </Space>
        <Form form={form} layout="vertical" className="nx-maint-form" onFinish={onFinish} onValuesChange={() => setDirty(true)}>
          {renderFields()}
          <Space>
            <Button
              type="primary"
              htmlType="submit"
              disabled={editingRow ? !canUpdate : !canCreate}
            >
              {editingRow ? '保存修改' : '保存'}
            </Button>
            {editingRow && canUpdate && (
              <Button danger={editingRow.status === 'enabled'} onClick={onToggle}>
                {editingRow.status === 'enabled' ? '停用此记录' : '启用此记录'}
              </Button>
            )}
            {(editingRow || dirty) && <Button onClick={onCancel}>取消编辑</Button>}
          </Space>
        </Form>
      </div>
      <DataTable<T>
        rowKey="id"
        loading={loading}
        dataSource={rows}
        columns={columns}
        selectedIndex={selectedIndex}
        onRowSelect={(row) => selectRow(row)}
      />
    </Space>
  );

  if (!cardTitle) return body;
  return <Card title={cardTitle}>{body}</Card>;
}

// ------------------------------------------------------------------ suppliers
interface SupplierValues {
  name: string;
  address?: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  manufacturerName?: string;
}

export function SuppliersPage({ user }: { user: SessionUser }) {
  const fetchRows = useCallback(async () => (await fetchAllSuppliers()).list, []);
  return (
    <MaintenancePage<Supplier, SupplierValues>
      cardTitle="供应商维护"
      entityLabel="供应商"
      typeCode="supplier"
      user={user}
      canCreate={hasPerm(user, 'supplier:create')}
      canUpdate={hasPerm(user, 'supplier:update')}
      fetchRows={fetchRows}
      emptyValues={{ name: '', address: '', contactName: '', contactPhone: '', contactEmail: '', manufacturerName: '' }}
      toValues={(r) => ({
        name: r.name,
        address: r.address ?? '',
        contactName: r.contactName ?? '',
        contactPhone: r.contactPhone ?? '',
        contactEmail: r.contactEmail ?? '',
        manufacturerName: r.manufacturerName ?? '',
      })}
      renderFields={() => (
        <>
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
        </>
      )}
      onCreate={async (values) => {
        const result = await createSupplier({ ...values, quickCreate: false, createdFrom: 'maintenance' });
        return result.alreadyExists ? `供应商「${result.record.name}」已存在` : '供应商已创建';
      }}
      onUpdate={async (id, values) => {
        await updateSupplier(id, { ...values, incomplete: false });
      }}
      onToggleStatus={async (row) => {
        await updateSupplier(row.id, { status: row.status === 'enabled' ? 'disabled' : 'enabled' });
      }}
      summarize={(r) => r.name}
      summarizeValues={(v) => `名称：${v.name}`}
      columns={[
        { title: '名称', dataIndex: 'name', width: 200 },
        { title: '地址', dataIndex: 'address', width: 260, render: (v: string | null) => v ?? '—' },
        { title: '联系人', dataIndex: 'contactName', width: 110, render: (v: string | null) => v ?? '—' },
        { title: '电话', dataIndex: 'contactPhone', width: 140, render: (v: string | null) => v ?? '—' },
        { title: '邮箱', dataIndex: 'contactEmail', width: 190, render: (v: string | null) => v ?? '—' },
        {
          title: '标记',
          width: 180,
          ellipsis: false,
          render: (_: unknown, r: Supplier) => (
            <RecordFlags incomplete={r.incomplete} createdFrom={r.createdFrom} />
          ),
        },
        { title: '状态', dataIndex: 'status', width: 80, render: (v: string) => <StatusTag status={v} /> },
      ]}
    />
  );
}

// --------------------------------------------------------------- manufacturers
interface ManufacturerValues {
  name: string;
  address?: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
}

export function ManufacturersPage({ user }: { user: SessionUser }) {
  const fetchRows = useCallback(async () => (await fetchManufacturers()).list, []);
  return (
    <MaintenancePage<Manufacturer, ManufacturerValues>
      cardTitle="制造工厂维护"
      entityLabel="制造工厂"
      typeCode="manufacturer"
      user={user}
      canCreate={hasPerm(user, 'manufacturer:create')}
      canUpdate={hasPerm(user, 'manufacturer:update')}
      fetchRows={fetchRows}
      emptyValues={{ name: '', address: '', contactName: '', contactPhone: '', contactEmail: '' }}
      toValues={(r) => ({
        name: r.name,
        address: r.address ?? '',
        contactName: r.contactName ?? '',
        contactPhone: r.contactPhone ?? '',
        contactEmail: r.contactEmail ?? '',
      })}
      renderFields={() => (
        <>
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
        </>
      )}
      onCreate={async (values) => {
        const result = await createManufacturer({ ...values, quickCreate: false, createdFrom: 'maintenance' });
        return result.alreadyExists ? `制造工厂「${result.record.name}」已存在` : '制造工厂已创建';
      }}
      onUpdate={async (id, values) => {
        await updateManufacturer(id, { ...values, incomplete: false });
      }}
      onToggleStatus={async (row) => {
        await updateManufacturer(row.id, { status: row.status === 'enabled' ? 'disabled' : 'enabled' });
      }}
      summarize={(r) => r.name}
      summarizeValues={(v) => `名称：${v.name}`}
      columns={[
        { title: '名称', dataIndex: 'name', width: 200 },
        { title: '地址', dataIndex: 'address', width: 260, render: (v: string | null) => v ?? '—' },
        { title: '联系人', dataIndex: 'contactName', width: 110, render: (v: string | null) => v ?? '—' },
        { title: '电话', dataIndex: 'contactPhone', width: 140, render: (v: string | null) => v ?? '—' },
        { title: '邮箱', dataIndex: 'contactEmail', width: 190, render: (v: string | null) => v ?? '—' },
        {
          title: '标记',
          width: 180,
          ellipsis: false,
          render: (_: unknown, r: Manufacturer) => (
            <RecordFlags incomplete={r.incomplete} createdFrom={r.createdFrom} />
          ),
        },
        { title: '状态', dataIndex: 'status', width: 80, render: (v: string) => <StatusTag status={v} /> },
      ]}
    />
  );
}

// ----------------------------------------------------------------- warehouses
interface WarehouseValues {
  name: string;
  address?: string;
  consigneeCompany?: string;
  consigneeName?: string;
  consigneePhone?: string;
}

export function WarehousesPage({ user }: { user: SessionUser }) {
  const fetchRows = useCallback(async () => (await fetchAllDeliveryWarehouses()).list, []);
  return (
    <MaintenancePage<DeliveryWarehouse, WarehouseValues>
      cardTitle="收货仓库维护"
      entityLabel="仓库"
      typeCode="warehouse"
      user={user}
      canCreate={hasPerm(user, 'warehouse:create')}
      canUpdate={hasPerm(user, 'warehouse:update')}
      fetchRows={fetchRows}
      emptyValues={{ name: '', address: '', consigneeCompany: '', consigneeName: '', consigneePhone: '' }}
      toValues={(r) => ({
        name: r.name,
        address: r.address,
        consigneeCompany: r.consigneeCompany ?? '',
        consigneeName: r.consigneeName ?? '',
        consigneePhone: r.consigneePhone ?? '',
      })}
      renderFields={() => (
        <>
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
        </>
      )}
      onCreate={async (values) => {
        const result = await createDeliveryWarehouse({ ...values, quickCreate: false, createdFrom: 'maintenance' });
        return result.alreadyExists ? `仓库「${result.record.name}」已存在` : '仓库已创建';
      }}
      onUpdate={async (id, values) => {
        await updateDeliveryWarehouse(id, { ...values, incomplete: false });
      }}
      onToggleStatus={async (row) => {
        await updateDeliveryWarehouse(row.id, { status: row.status === 'enabled' ? 'disabled' : 'enabled' });
      }}
      summarize={(r) => r.name}
      summarizeValues={(v) => `名称：${v.name}`}
      columns={[
        { title: '名称', dataIndex: 'name', width: 180 },
        { title: '地址', dataIndex: 'address', width: 280 },
        { title: '收货公司', dataIndex: 'consigneeCompany', width: 180, render: (v: string | null) => v ?? '—' },
        { title: '收货人', dataIndex: 'consigneeName', width: 110, render: (v: string | null) => v ?? '—' },
        { title: '收货电话', dataIndex: 'consigneePhone', width: 140, render: (v: string | null) => v ?? '—' },
        {
          title: '标记',
          width: 180,
          ellipsis: false,
          render: (_: unknown, r: DeliveryWarehouse) => (
            <RecordFlags incomplete={r.incomplete} createdFrom={r.createdFrom} />
          ),
        },
        { title: '状态', dataIndex: 'status', width: 80, render: (v: string) => <StatusTag status={v} /> },
      ]}
    />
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

interface DictionaryValues {
  label: string;
  code?: string;
  sortOrder?: number;
  remarks?: string;
}

function DictionaryOptionsPanel({ typeCode, user }: { typeCode: string; user: SessionUser }) {
  const fetchRows = useCallback(
    async () => (await fetchDictionaryOptions(typeCode)).list,
    [typeCode],
  );
  return (
    <MaintenancePage<DictionaryOption, DictionaryValues>
      entityLabel="选项"
      typeCode={typeCode}
      user={user}
      canCreate={hasPerm(user, 'dictionary:create')}
      canUpdate={hasPerm(user, 'dictionary:update')}
      fetchRows={fetchRows}
      emptyValues={{ label: '', code: '', sortOrder: 100, remarks: '' }}
      toValues={(r) => ({
        label: r.label,
        code: r.code ?? '',
        sortOrder: r.sortOrder,
        remarks: r.remarks ?? '',
      })}
      renderFields={() => (
        <>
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
        </>
      )}
      onCreate={async (values) => {
        const result = await createDictionaryOption(typeCode, { ...values, createdFrom: 'maintenance' });
        return result.alreadyExists ? `选项「${result.option.label}」已存在` : '选项已创建';
      }}
      onUpdate={async (id, values) => {
        await updateDictionaryOption(typeCode, id, values);
      }}
      onToggleStatus={async (row) => {
        await updateDictionaryOption(typeCode, row.id, {
          status: row.status === 'enabled' ? 'disabled' : 'enabled',
        });
      }}
      summarize={(r) => r.label}
      summarizeValues={(v) => `选项：${v.label}`}
      columns={[
        { title: '选项', dataIndex: 'label', width: 200 },
        { title: '编码', dataIndex: 'code', width: 140, render: (v: string | null) => v ?? '—' },
        { title: '排序', dataIndex: 'sortOrder', width: 80 },
        { title: '备注', dataIndex: 'remarks', width: 220, render: (v: string | null) => v ?? '—' },
        {
          title: '来源',
          dataIndex: 'createdFrom',
          width: 130,
          render: (v: string) => (v === 'inline' ? <Tag color="blue">下拉快速创建</Tag> : '维护界面'),
        },
        { title: '状态', dataIndex: 'status', width: 80, render: (v: string) => <StatusTag status={v} /> },
      ]}
    />
  );
}
