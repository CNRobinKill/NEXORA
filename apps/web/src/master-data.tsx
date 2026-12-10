import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Switch,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type {
  BillingProfile,
  DeliveryWarehouse,
  DictionaryOption,
  EnterpriseEntity,
  Manufacturer,
  OptionType,
  Supplier,
} from '@nexora/shared';
import {
  activateEnterpriseEntity,
  createBillingProfile,
  createDeliveryWarehouse,
  createDictionaryOption,
  createEnterpriseEntity,
  createManufacturer,
  createSupplier,
  fetchAllDeliveryWarehouses,
  fetchAllEnterpriseEntities,
  fetchAllSuppliers,
  fetchBillingProfiles,
  fetchDictionaryOptions,
  fetchManufacturers,
  fetchOptionTypes,
  updateBillingProfile,
  updateDeliveryWarehouse,
  updateDictionaryOption,
  updateEnterpriseEntity,
  updateManufacturer,
  updateOptionType,
  updateSupplier,
  type SessionUser,
} from './api';
import { DataTable } from './table-editor';
import { hasPerm } from './purchase';

const { Text, Paragraph } = Typography;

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
  onToggleStatus?: (row: T) => Promise<void>;
  /**
   * Hide the built-in 停用/启用此记录 button (design 2026-12-11: enterprise
   * entities have no disable action — availability is switched exclusively
   * through the dedicated 启用主体 flow).
   */
  hideStatusToggle?: boolean;
  /** Extra editor-area actions rendered next to 保存修改 for the selected row. */
  renderEditingActions?: (row: T) => ReactNode;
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
  hideStatusToggle,
  renderEditingActions,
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
    if (!editingRow || !onToggleStatus) return;
    const row = editingRow;
    const toggleStatus = onToggleStatus;
    const disabling = row.status === 'enabled';
    Modal.confirm({
      title: disabling ? `是否停用该${entityLabel}？` : `是否启用该${entityLabel}？`,
      content: summarize(row),
      okText: disabling ? '停用' : '启用',
      cancelText: '取消',
      okButtonProps: disabling ? { danger: true } : undefined,
      onOk: async () => {
        try {
          await toggleStatus(row);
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
            {editingRow && canUpdate && !hideStatusToggle && (
              <Button danger={editingRow.status === 'enabled'} onClick={onToggle}>
                {editingRow.status === 'enabled' ? '停用此记录' : '启用此记录'}
              </Button>
            )}
            {editingRow && canUpdate && renderEditingActions?.(editingRow)}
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
// NOTE (2026-12-10, updated 2026-12-11): not a standalone 基础资料 menu
// entry — Robin folded 收货仓库维护 into the 企业主体信息维护 page as its
// second tab (design 2026-12-11 #3), so this component is rendered there
// with `embedded` (no own Card). The /delivery-warehouses API also backs
// the PO create form's warehouse ArchiveSelect.
interface WarehouseValues {
  name: string;
  address?: string;
  consigneeCompany?: string;
  consigneeName?: string;
  consigneePhone?: string;
}

export function WarehousesPage({
  user,
  embedded = false,
}: {
  user: SessionUser;
  /** Render bare (no Card) when hosted inside another page's tab. */
  embedded?: boolean;
}) {
  const fetchRows = useCallback(async () => (await fetchAllDeliveryWarehouses()).list, []);
  return (
    <MaintenancePage<DeliveryWarehouse, WarehouseValues>
      cardTitle={embedded ? undefined : '收货仓库维护'}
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

// ------------------------------------------------------------ enterprise entities
interface EnterpriseValues {
  name: string;
  address?: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  taxNo?: string;
}

/**
 * 企业主体 tab (design 2026-12-11): exactly one entity is the active
 * （可用） subject. There is deliberately NO default switch and NO
 * 停用此记录 button on this page — switching the active subject goes
 * through the 启用主体 button, which opens a confirmation modal that
 * requires retyping the entity's full name before it can be confirmed.
 */
function EnterpriseEntitiesPanel({ user }: { user: SessionUser }) {
  const fetchRows = useCallback(async () => (await fetchAllEnterpriseEntities()).list, []);
  // Activation is driven from this panel, outside MaintenancePage's own
  // state; bumping the key remounts it so the list (and the 使用中 marker)
  // reloads after a switch.
  const [panelKey, setPanelKey] = useState(0);
  const [activateTarget, setActivateTarget] = useState<EnterpriseEntity | null>(null);
  const [confirmName, setConfirmName] = useState('');
  const [activating, setActivating] = useState(false);

  const closeActivate = () => {
    setActivateTarget(null);
    setConfirmName('');
  };

  const onConfirmActivate = async () => {
    if (!activateTarget) return;
    setActivating(true);
    try {
      const updated = await activateEnterpriseEntity(activateTarget.id, { confirmName });
      void message.success(
        `已启用主体「${updated.name}」，新建采购订单的买方抬头将随之切换`,
      );
      closeActivate();
      setPanelKey((k) => k + 1);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '启用失败');
    } finally {
      setActivating(false);
    }
  };

  return (
    <>
      <MaintenancePage<EnterpriseEntity, EnterpriseValues>
        key={panelKey}
        entityLabel="企业主体"
        typeCode="enterprise"
        user={user}
        canCreate={hasPerm(user, 'enterprise:create')}
        canUpdate={hasPerm(user, 'enterprise:update')}
        fetchRows={fetchRows}
        hideStatusToggle
        renderEditingActions={(row) =>
          row.isActive ? (
            <Tag color="green">当前启用主体</Tag>
          ) : (
            <Button
              onClick={() => {
                setConfirmName('');
                setActivateTarget(row);
              }}
            >
              启用主体
            </Button>
          )
        }
        emptyValues={{ name: '', address: '', contactName: '', contactPhone: '', contactEmail: '', taxNo: '' }}
        toValues={(r) => ({
          name: r.name,
          address: r.address ?? '',
          contactName: r.contactName ?? '',
          contactPhone: r.contactPhone ?? '',
          contactEmail: r.contactEmail ?? '',
          taxNo: r.taxNo ?? '',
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
            <Form.Item label="统一社会信用代码" name="taxNo">
              <Input />
            </Form.Item>
          </>
        )}
        onCreate={async (values) => {
          const result = await createEnterpriseEntity({
            ...values,
            quickCreate: false,
            createdFrom: 'maintenance',
          });
          return result.alreadyExists ? `企业主体「${result.record.name}」已存在` : '企业主体已创建';
        }}
        onUpdate={async (id, values) => {
          await updateEnterpriseEntity(id, { ...values, incomplete: false });
        }}
        summarize={(r) => r.name}
        summarizeValues={(v) => `名称：${v.name}`}
        columns={[
          { title: '名称', dataIndex: 'name', width: 220 },
          { title: '地址', dataIndex: 'address', width: 260, render: (v: string | null) => v ?? '—' },
          { title: '联系人', dataIndex: 'contactName', width: 110, render: (v: string | null) => v ?? '—' },
          { title: '电话', dataIndex: 'contactPhone', width: 140, render: (v: string | null) => v ?? '—' },
          { title: '税号', dataIndex: 'taxNo', width: 180, render: (v: string | null) => v ?? '—' },
          {
            title: '当前启用',
            dataIndex: 'isActive',
            width: 100,
            render: (v: boolean) => (v ? <Tag color="green">使用中</Tag> : '—'),
          },
          {
            title: '标记',
            width: 180,
            ellipsis: false,
            render: (_: unknown, r: EnterpriseEntity) => (
              <RecordFlags incomplete={r.incomplete} createdFrom={r.createdFrom} />
            ),
          },
          { title: '状态', dataIndex: 'status', width: 80, render: (v: string) => <StatusTag status={v} /> },
        ]}
      />
      <Modal
        title="启用企业主体"
        open={activateTarget !== null}
        onCancel={closeActivate}
        onOk={() => void onConfirmActivate()}
        okText="确认启用"
        cancelText="取消"
        confirmLoading={activating}
        okButtonProps={{
          disabled: !activateTarget || confirmName.trim() !== activateTarget.name,
        }}
      >
        {activateTarget && (
          <Space direction="vertical" size={8} style={{ width: '100%' }}>
            <Paragraph>
              启用后，「{activateTarget.name}」将成为唯一可用主体，新建采购订单的买方抬头将随之切换为该主体；当前启用的主体会自动停用。此操作立即生效。
            </Paragraph>
            <Text>请输入该主体全称以确认启用：</Text>
            <Input
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              placeholder={activateTarget.name}
              autoFocus
            />
          </Space>
        )}
      </Modal>
    </>
  );
}

/**
 * 企业主体信息维护 (design 2026-12-11 #3): the page hosts both the
 * enterprise entities themselves and the 收货仓库 maintenance as tabs —
 * warehouses belong to the buyer side of the house, so they live here
 * rather than under their own menu entry.
 */
export function EnterprisesPage({ user }: { user: SessionUser }) {
  return (
    <Card title="企业主体信息维护">
      <Tabs
        items={[
          {
            key: 'entities',
            label: '企业主体',
            children: <EnterpriseEntitiesPanel user={user} />,
          },
          {
            key: 'warehouses',
            label: '收货仓库',
            children: <WarehousesPage user={user} embedded />,
          },
        ]}
      />
    </Card>
  );
}

// --------------------------------------------------------------- billing profiles
interface BillingValues {
  /** `${ownerKind}:${ownerId}` — one grouped select for both owner kinds. */
  ownerRef: string;
  title: string;
  /** 纳税人识别号：必填 (design 2026-12-11), enforced by form rule + API schema. */
  taxNo: string;
  address?: string;
  phone?: string;
  bankName?: string;
  bankAccount?: string;
  invoiceType: 'special' | 'general';
  recipientEmail?: string;
  remarks?: string;
}

const INVOICE_TYPE_LABELS: Record<string, string> = {
  special: '增值税专用发票',
  general: '普通发票',
};

function parseOwnerRef(ref: string): { ownerKind: 'enterprise' | 'supplier'; ownerId: string } {
  const [kind, id] = ref.split(':');
  return { ownerKind: kind === 'supplier' ? 'supplier' : 'enterprise', ownerId: id };
}

export function BillingPage({ user }: { user: SessionUser }) {
  const [owners, setOwners] = useState<{ enterprises: EnterpriseEntity[]; suppliers: Supplier[] }>({
    enterprises: [],
    suppliers: [],
  });
  useEffect(() => {
    Promise.all([fetchAllEnterpriseEntities(), fetchAllSuppliers()])
      .then(([e, s]) => setOwners({ enterprises: e.list, suppliers: s.list }))
      .catch(() => undefined);
  }, []);
  const fetchRows = useCallback(async () => (await fetchBillingProfiles()).list, []);
  const ownerNameOf = (ref: string): string => {
    const { ownerKind, ownerId } = parseOwnerRef(ref);
    const pool = ownerKind === 'enterprise' ? owners.enterprises : owners.suppliers;
    return pool.find((o) => o.id === ownerId)?.name ?? '';
  };
  return (
    <MaintenancePage<BillingProfile, BillingValues>
      cardTitle="开票信息维护"
      entityLabel="开票信息"
      typeCode="billing"
      user={user}
      canCreate={hasPerm(user, 'billing:create')}
      canUpdate={hasPerm(user, 'billing:update')}
      fetchRows={fetchRows}
      emptyValues={{
        ownerRef: '',
        title: '',
        taxNo: '',
        address: '',
        phone: '',
        bankName: '',
        bankAccount: '',
        invoiceType: 'special',
        recipientEmail: '',
        remarks: '',
      }}
      toValues={(r) => ({
        ownerRef: `${r.ownerKind}:${r.ownerId}`,
        title: r.title,
        taxNo: r.taxNo ?? '',
        address: r.address ?? '',
        phone: r.phone ?? '',
        bankName: r.bankName ?? '',
        bankAccount: r.bankAccount ?? '',
        invoiceType: r.invoiceType,
        recipientEmail: r.recipientEmail ?? '',
        remarks: r.remarks ?? '',
      })}
      renderFields={() => (
        <>
          <Form.Item label="归属（企业主体 / 供应商）" name="ownerRef" rules={[{ required: true }]}>
            <Select
              placeholder="先选择开票信息归属"
              options={[
                {
                  label: '企业主体',
                  options: owners.enterprises.map((e) => ({ label: e.name, value: `enterprise:${e.id}` })),
                },
                {
                  label: '供应商',
                  options: owners.suppliers.map((s) => ({ label: s.name, value: `supplier:${s.id}` })),
                },
              ]}
            />
          </Form.Item>
          <Form.Item label="开票抬头" name="title" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="纳税人识别号" name="taxNo" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="发票类型" name="invoiceType" rules={[{ required: true }]}>
            <Select
              options={[
                { label: '增值税专用发票', value: 'special' },
                { label: '普通发票', value: 'general' },
              ]}
            />
          </Form.Item>
          <Form.Item label="地址" name="address">
            <Input />
          </Form.Item>
          <Form.Item label="电话" name="phone">
            <Input />
          </Form.Item>
          <Form.Item label="开户行" name="bankName">
            <Input />
          </Form.Item>
          <Form.Item label="银行账号" name="bankAccount">
            <Input />
          </Form.Item>
          <Form.Item label="收票邮箱" name="recipientEmail">
            <Input />
          </Form.Item>
          <Form.Item label="备注" name="remarks">
            <Input />
          </Form.Item>
        </>
      )}
      onCreate={async (values) => {
        const { ownerRef, ...rest } = values;
        const result = await createBillingProfile({
          ...parseOwnerRef(ownerRef),
          ...rest,
          quickCreate: false,
          createdFrom: 'maintenance',
        });
        return result.alreadyExists ? `开票信息「${result.record.title}」已存在` : '开票信息已创建';
      }}
      onUpdate={async (id, values) => {
        const { ownerRef, ...rest } = values;
        await updateBillingProfile(id, { ...parseOwnerRef(ownerRef), ...rest, incomplete: false });
      }}
      onToggleStatus={async (row) => {
        await updateBillingProfile(row.id, { status: row.status === 'enabled' ? 'disabled' : 'enabled' });
      }}
      summarize={(r) => `${r.ownerName} · ${r.title}`}
      summarizeValues={(v) => `${ownerNameOf(v.ownerRef)} · ${v.title}`}
      columns={[
        {
          title: '归属',
          width: 240,
          render: (_: unknown, r: BillingProfile) =>
            `${r.ownerKind === 'enterprise' ? '企业主体' : '供应商'}：${r.ownerName}`,
        },
        { title: '开票抬头', dataIndex: 'title', width: 220 },
        { title: '税号', dataIndex: 'taxNo', width: 180, render: (v: string | null) => v ?? '—' },
        {
          title: '发票类型',
          dataIndex: 'invoiceType',
          width: 130,
          render: (v: string) => INVOICE_TYPE_LABELS[v] ?? v,
        },
        { title: '开户行', dataIndex: 'bankName', width: 180, render: (v: string | null) => v ?? '—' },
        { title: '账号', dataIndex: 'bankAccount', width: 180, render: (v: string | null) => v ?? '—' },
        {
          title: '标记',
          width: 180,
          ellipsis: false,
          render: (_: unknown, r: BillingProfile) => (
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
