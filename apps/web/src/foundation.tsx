import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Form, Input, Modal, Select, Space, Tabs, Tag, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DataTable } from './table-editor';
import {
  createLocation,
  createPlant,
  fetchAllDeliveryWarehouses,
  fetchLocations,
  fetchNumberingRules,
  fetchPlants,
  updateLocation,
  updatePlant,
  type LocationView,
  type NumberingRuleView,
  type PlantView,
  type SessionUser,
} from './api';

/**
 * Batch 1 pages (standard version): plants / locations maintenance with
 * the settled editor-above-table pattern, plus a read-only view of the
 * numbering rules that generate document and lot numbers.
 */
export function FoundationPage({ user }: { user: SessionUser }) {
  void user;
  return (
    <Tabs
      items={[
        { key: 'plants', label: '工厂', children: <PlantsTab /> },
        { key: 'locations', label: '库位', children: <LocationsTab /> },
        { key: 'numbering', label: '编号规则', children: <NumberingTab /> },
      ]}
    />
  );
}

function PlantsTab() {
  const [rows, setRows] = useState<PlantView[]>([]);
  const [selected, setSelected] = useState<PlantView | null>(null);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    const res = await fetchPlants();
    setRows(res.list);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const columns: ColumnsType<PlantView> = [
    { title: '工厂代码', dataIndex: 'plantCode', width: 120 },
    { title: '名称', dataIndex: 'name', width: 200 },
    { title: '地址', dataIndex: 'address', width: 260 },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (v: string) => <Tag color={v === 'enabled' ? 'green' : 'default'}>{v === 'enabled' ? '启用' : '停用'}</Tag>,
    },
  ];

  const onSave = async () => {
    const values = await form.validateFields();
    const doSave = async () => {
      if (selected) await updatePlant(selected.id, values);
      else await createPlant(values);
      message.success('已保存');
      form.resetFields();
      setSelected(null);
      await load();
    };
    if (selected) {
      Modal.confirm({
        title: '确认保存修改？',
        content: `工厂：${selected.plantCode} ${selected.name}`,
        onOk: doSave,
      });
    } else {
      await doSave();
    }
  };

  return (
    <Card title={selected ? `编辑中：${selected.plantCode}` : '新增工厂'}>
      <Form form={form} layout="inline" style={{ marginBottom: 16 }}>
        <Form.Item name="plantCode" label="代码" rules={[{ required: true }]}>
          <Input style={{ width: 120 }} />
        </Form.Item>
        <Form.Item name="name" label="名称" rules={[{ required: true }]}>
          <Input style={{ width: 200 }} />
        </Form.Item>
        <Form.Item name="address" label="地址">
          <Input style={{ width: 260 }} />
        </Form.Item>
        {selected && (
          <Form.Item name="status" label="状态">
            <Select
              style={{ width: 110 }}
              options={[
                { value: 'enabled', label: '启用' },
                { value: 'disabled', label: '停用' },
              ]}
            />
          </Form.Item>
        )}
        <Space>
          <Button type="primary" onClick={() => void onSave()}>
            {selected ? '保存修改' : '新增'}
          </Button>
          {selected && (
            <Button
              onClick={() => {
                setSelected(null);
                form.resetFields();
              }}
            >
              取消编辑
            </Button>
          )}
        </Space>
      </Form>
      <DataTable<PlantView>
        rowKey="id"
        columns={columns}
        dataSource={rows}
        pagination={false}
        selectedIndex={rows.findIndex((r) => r.id === selected?.id)}
        onRowSelect={(row) => {
          setSelected(row);
          form.setFieldsValue(row);
        }}
      />
    </Card>
  );
}

function LocationsTab() {
  const [rows, setRows] = useState<LocationView[]>([]);
  const [warehouses, setWarehouses] = useState<{ value: string; label: string }[]>([]);
  const [plants, setPlants] = useState<{ value: string; label: string }[]>([]);
  const [selected, setSelected] = useState<LocationView | null>(null);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    const [locs, whs, pls] = await Promise.all([
      fetchLocations(),
      fetchAllDeliveryWarehouses(),
      fetchPlants(),
    ]);
    setRows(locs.list);
    setWarehouses(whs.list.map((w) => ({ value: w.id, label: w.name })));
    setPlants(pls.list.map((p) => ({ value: p.id, label: `${p.plantCode} ${p.name}` })));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const columns: ColumnsType<LocationView> = [
    { title: '库位代码', dataIndex: 'locationCode', width: 130 },
    { title: '仓库', dataIndex: 'warehouseName', width: 180 },
    { title: '区域', dataIndex: 'zone', width: 120 },
    { title: '名称', dataIndex: 'name', width: 180 },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (v: string) => <Tag color={v === 'enabled' ? 'green' : 'default'}>{v === 'enabled' ? '启用' : '停用'}</Tag>,
    },
  ];

  const onSave = async () => {
    const values = await form.validateFields();
    const doSave = async () => {
      if (selected) await updateLocation(selected.id, values);
      else await createLocation(values);
      message.success('已保存');
      form.resetFields();
      setSelected(null);
      await load();
    };
    if (selected) {
      Modal.confirm({
        title: '确认保存修改？',
        content: `库位：${selected.locationCode}（${selected.warehouseName ?? ''}）`,
        onOk: doSave,
      });
    } else {
      await doSave();
    }
  };

  return (
    <Card title={selected ? `编辑中：${selected.locationCode}` : '新增库位'}>
      <Form form={form} layout="inline" style={{ marginBottom: 16 }}>
        <Form.Item name="locationCode" label="代码" rules={[{ required: true }]}>
          <Input style={{ width: 130 }} />
        </Form.Item>
        <Form.Item name="warehouseId" label="仓库" rules={[{ required: true }]}>
          <Select style={{ width: 180 }} options={warehouses} showSearch optionFilterProp="label" />
        </Form.Item>
        <Form.Item name="plantId" label="工厂">
          <Select style={{ width: 160 }} options={plants} allowClear />
        </Form.Item>
        <Form.Item name="zone" label="区域">
          <Input style={{ width: 110 }} />
        </Form.Item>
        <Form.Item name="name" label="名称">
          <Input style={{ width: 160 }} />
        </Form.Item>
        {selected && (
          <Form.Item name="status" label="状态">
            <Select
              style={{ width: 110 }}
              options={[
                { value: 'enabled', label: '启用' },
                { value: 'disabled', label: '停用' },
              ]}
            />
          </Form.Item>
        )}
        <Space>
          <Button type="primary" onClick={() => void onSave()}>
            {selected ? '保存修改' : '新增'}
          </Button>
          {selected && (
            <Button
              onClick={() => {
                setSelected(null);
                form.resetFields();
              }}
            >
              取消编辑
            </Button>
          )}
        </Space>
      </Form>
      <DataTable<LocationView>
        rowKey="id"
        columns={columns}
        dataSource={rows}
        pagination={false}
        selectedIndex={rows.findIndex((r) => r.id === selected?.id)}
        onRowSelect={(row) => {
          setSelected(row);
          form.setFieldsValue(row);
        }}
      />
    </Card>
  );
}

function NumberingTab() {
  const [rows, setRows] = useState<NumberingRuleView[]>([]);
  useEffect(() => {
    void fetchNumberingRules().then(setRows);
  }, []);
  const columns: ColumnsType<NumberingRuleView> = [
    { title: '单据类型', dataIndex: 'docType', width: 160 },
    { title: '前缀', dataIndex: 'prefix', width: 100 },
    { title: '流水位数', dataIndex: 'seqLength', width: 100 },
    { title: '说明', dataIndex: 'description', width: 320 },
  ];
  return (
    <Card title="编号规则（前缀-日期-流水，规则存库可维护）">
      <DataTable<NumberingRuleView>
        rowKey="docType"
        columns={columns}
        dataSource={rows}
        pagination={false}
      />
    </Card>
  );
}
