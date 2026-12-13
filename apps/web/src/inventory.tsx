import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Card,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Tabs,
  Tag,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DataTable } from './table-editor';
import {
  adjustStock,
  confirmTransfer,
  createLot,
  createStockCount,
  createTransfer,
  fetchActiveMaterials,
  fetchAllDeliveryWarehouses,
  fetchBalances,
  fetchLots,
  fetchStockCount,
  fetchStockCounts,
  fetchTransfers,
  fetchTransactions,
  submitStockCount,
  updateLot,
  type BalanceView,
  type LotView,
  type SessionUser,
  type StockCountView,
  type TransferView,
  type TxnView,
} from './api';

const QC_LABELS: Record<string, string> = {
  pending: '待检',
  passed: '合格',
  frozen: '冻结',
  concession: '让步',
  rejected: '不合格',
};
const STATUS_LABELS: Record<string, string> = {
  available: '可用',
  pending_inspection: '待检',
  frozen: '冻结',
};

/** Batch 2 pages: lots / balances / transactions / transfers / counts. */
export function InventoryPage({ user }: { user: SessionUser }) {
  void user;
  return (
    <Tabs
      items={[
        { key: 'lots', label: '批次', children: <LotsTab /> },
        { key: 'balances', label: '库存余额', children: <BalancesTab /> },
        { key: 'txns', label: '库存流水', children: <TxnsTab /> },
        { key: 'transfers', label: '调拨', children: <TransfersTab /> },
        { key: 'counts', label: '盘点', children: <CountsTab /> },
      ]}
    />
  );
}

function LotsTab() {
  const [rows, setRows] = useState<LotView[]>([]);
  const [materials, setMaterials] = useState<{ value: string; label: string; unit: string }[]>([]);
  const [warehouses, setWarehouses] = useState<{ value: string; label: string }[]>([]);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    const [lots, mats, whs] = await Promise.all([
      fetchLots(),
      fetchActiveMaterials(),
      fetchAllDeliveryWarehouses(),
    ]);
    setRows(lots.list);
    setMaterials(
      mats.map((m) => ({
        value: m.id,
        label: `${m.materialCode} ${m.materialName}`,
        unit: m.baseUnit,
      })),
    );
    setWarehouses(whs.list.map((w) => ({ value: w.id, label: w.name })));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const columns: ColumnsType<LotView> = [
    { title: '批次号', dataIndex: 'lotNo', width: 190 },
    { title: '物料', dataIndex: 'materialCode', width: 150 },
    { title: '供方批次', dataIndex: 'supplierBatchNo', width: 140 },
    { title: '生产日期', dataIndex: 'productionDate', width: 110 },
    { title: '到期日', dataIndex: 'expiryDate', width: 110 },
    {
      title: '质检状态',
      dataIndex: 'qcStatus',
      width: 100,
      render: (v: string) => <Tag color={v === 'passed' ? 'green' : v === 'pending' ? 'orange' : 'red'}>{QC_LABELS[v] ?? v}</Tag>,
    },
    { title: '在库量', dataIndex: 'qtyOnHand', width: 100 },
    {
      title: '操作',
      width: 170,
      render: (_, row) => (
        <Space>
          {row.qcStatus !== 'frozen' && (
            <Button
              size="small"
              onClick={() =>
                Modal.confirm({
                  title: '冻结批次？',
                  content: `批次 ${row.lotNo} 冻结后不可领用。`,
                  onOk: async () => {
                    await updateLot(row.id, { qcStatus: 'frozen' });
                    message.success('已冻结');
                    await load();
                  },
                })
              }
            >
              冻结
            </Button>
          )}
          {row.qcStatus === 'frozen' && (
            <Button
              size="small"
              onClick={async () => {
                await updateLot(row.id, { qcStatus: 'passed' });
                message.success('已解冻为合格');
                await load();
              }}
            >
              解冻
            </Button>
          )}
        </Space>
      ),
    },
  ];

  const onCreate = async () => {
    const v = await form.validateFields();
    const mat = materials.find((m) => m.value === v.materialId);
    await createLot({ ...v, uom: mat?.unit ?? 'pcs', sourceType: 'opening', qcStatus: 'passed' });
    message.success('期初批次已创建并入库');
    form.resetFields();
    await load();
  };

  return (
    <Card title="批次（期初建批在此录入，业务批次由收货/完工自动生成）">
      <Form form={form} layout="inline" style={{ marginBottom: 16 }}>
        <Form.Item name="materialId" label="物料" rules={[{ required: true }]}>
          <Select style={{ width: 260 }} options={materials} showSearch optionFilterProp="label" />
        </Form.Item>
        <Form.Item name="warehouseId" label="仓库" rules={[{ required: true }]}>
          <Select style={{ width: 170 }} options={warehouses} />
        </Form.Item>
        <Form.Item name="supplierBatchNo" label="供方批次">
          <Input style={{ width: 140 }} />
        </Form.Item>
        <Form.Item name="productionDate" label="生产日期">
          <Input type="date" style={{ width: 150 }} />
        </Form.Item>
        <Form.Item name="qty" label="数量" rules={[{ required: true }]}>
          <Input style={{ width: 110 }} />
        </Form.Item>
        <Button type="primary" onClick={() => void onCreate()}>
          建批入库
        </Button>
      </Form>
      <DataTable<LotView> rowKey="id" columns={columns} dataSource={rows} pagination={false} />
    </Card>
  );
}

function BalancesTab() {
  const [rows, setRows] = useState<BalanceView[]>([]);
  const [form] = Form.useForm();
  const [materials, setMaterials] = useState<{ value: string; label: string; unit: string }[]>([]);
  const [warehouses, setWarehouses] = useState<{ value: string; label: string }[]>([]);
  const load = useCallback(async () => {
    const [b, mats, whs] = await Promise.all([
      fetchBalances(),
      fetchActiveMaterials(),
      fetchAllDeliveryWarehouses(),
    ]);
    setRows(b.list);
    setMaterials(mats.map((m) => ({ value: m.id, label: `${m.materialCode} ${m.materialName}`, unit: m.baseUnit })));
    setWarehouses(whs.list.map((w) => ({ value: w.id, label: w.name })));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const columns: ColumnsType<BalanceView> = [
    { title: '物料', dataIndex: 'materialCode', width: 150 },
    { title: '仓库', dataIndex: 'warehouseName', width: 150 },
    { title: '批次', dataIndex: 'lotNo', width: 180 },
    { title: '到期日', dataIndex: 'expiryDate', width: 110 },
    {
      title: '库存状态',
      dataIndex: 'stockStatus',
      width: 100,
      render: (v: string) => STATUS_LABELS[v] ?? v,
    },
    { title: '在库', dataIndex: 'qtyOnHand', width: 100 },
    { title: '预留', dataIndex: 'qtyReserved', width: 90 },
    { title: '可用', dataIndex: 'qtyAvailable', width: 100 },
    { title: '单位', dataIndex: 'uom', width: 70 },
  ];
  const onAdjust = async () => {
    const v = await form.validateFields();
    const mat = materials.find((m) => m.value === v.materialId);
    await adjustStock({ ...v, uom: mat?.unit ?? 'pcs' });
    message.success('调整流水已生成');
    form.resetFields();
    await load();
  };
  return (
    <Card title="库存余额（由流水汇总，调整走上方表单生成流水）">
      <Form form={form} layout="inline" style={{ marginBottom: 16 }}>
        <Form.Item name="materialId" label="物料" rules={[{ required: true }]}>
          <Select style={{ width: 240 }} options={materials} showSearch optionFilterProp="label" />
        </Form.Item>
        <Form.Item name="warehouseId" label="仓库" rules={[{ required: true }]}>
          <Select style={{ width: 160 }} options={warehouses} />
        </Form.Item>
        <Form.Item name="qty" label="调整量(±)" rules={[{ required: true }]}>
          <Input style={{ width: 110 }} />
        </Form.Item>
        <Form.Item name="reason" label="原因" rules={[{ required: true }]}>
          <Input style={{ width: 200 }} />
        </Form.Item>
        <Button onClick={() => void onAdjust()}>生成调整流水</Button>
      </Form>
      <DataTable<BalanceView> rowKey="id" columns={columns} dataSource={rows} pagination={false} />
    </Card>
  );
}

function TxnsTab() {
  const [rows, setRows] = useState<TxnView[]>([]);
  useEffect(() => {
    void fetchTransactions().then((r) => setRows(r.list));
  }, []);
  const columns: ColumnsType<TxnView> = [
    { title: '流水号', dataIndex: 'txnNo', width: 170 },
    { title: '类型', dataIndex: 'txnType', width: 130 },
    { title: '物料', dataIndex: 'materialCode', width: 140 },
    { title: '批次', dataIndex: 'lotNo', width: 170 },
    { title: '数量', dataIndex: 'qty', width: 100 },
    { title: '单位', dataIndex: 'uom', width: 70 },
    { title: '来源单据', dataIndex: 'sourceDocNo', width: 170 },
    { title: '时间', dataIndex: 'createdAt', width: 170 },
  ];
  return (
    <Card title="库存流水（只追加，纠错靠冲销）">
      <DataTable<TxnView> rowKey="id" columns={columns} dataSource={rows} pagination={false} />
    </Card>
  );
}

function TransfersTab() {
  const [rows, setRows] = useState<TransferView[]>([]);
  const [materials, setMaterials] = useState<{ value: string; label: string; unit: string }[]>([]);
  const [warehouses, setWarehouses] = useState<{ value: string; label: string }[]>([]);
  const [lots, setLots] = useState<LotView[]>([]);
  const [form] = Form.useForm();
  const load = useCallback(async () => {
    const [t, mats, whs, ls] = await Promise.all([
      fetchTransfers(),
      fetchActiveMaterials(),
      fetchAllDeliveryWarehouses(),
      fetchLots(),
    ]);
    setRows(t.list);
    setMaterials(mats.map((m) => ({ value: m.id, label: `${m.materialCode} ${m.materialName}`, unit: m.baseUnit })));
    setWarehouses(whs.list.map((w) => ({ value: w.id, label: w.name })));
    setLots(ls.list);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const columns: ColumnsType<TransferView> = [
    { title: '调拨单号', dataIndex: 'transferNo', width: 180 },
    { title: '日期', dataIndex: 'transferDate', width: 110 },
    { title: '状态', dataIndex: 'status', width: 100 },
    { title: '行数', width: 70, render: (_, r) => r.items.length },
    {
      title: '操作',
      width: 110,
      render: (_, r) =>
        r.status === 'draft' ? (
          <Button
            size="small"
            type="primary"
            onClick={() =>
              Modal.confirm({
                title: '确认调拨？',
                content: `调拨单 ${r.transferNo} 确认后生成出/入成对流水。`,
                onOk: async () => {
                  await confirmTransfer(r.id);
                  message.success('调拨完成');
                  await load();
                },
              })
            }
          >
            确认调拨
          </Button>
        ) : null,
    },
  ];
  const onCreate = async () => {
    const v = await form.validateFields();
    const mat = materials.find((m) => m.value === v.materialId);
    await createTransfer({
      fromWarehouseId: v.fromWarehouseId,
      toWarehouseId: v.toWarehouseId,
      items: [
        {
          materialId: v.materialId,
          lotId: v.lotId ?? null,
          qty: v.qty,
          uom: mat?.unit ?? 'pcs',
        },
      ],
    });
    message.success('调拨单已创建（草稿）');
    form.resetFields();
    await load();
  };
  return (
    <Card title="调拨单">
      <Form form={form} layout="inline" style={{ marginBottom: 16 }}>
        <Form.Item name="fromWarehouseId" label="调出仓" rules={[{ required: true }]}>
          <Select style={{ width: 150 }} options={warehouses} />
        </Form.Item>
        <Form.Item name="toWarehouseId" label="调入仓" rules={[{ required: true }]}>
          <Select style={{ width: 150 }} options={warehouses} />
        </Form.Item>
        <Form.Item name="materialId" label="物料" rules={[{ required: true }]}>
          <Select style={{ width: 230 }} options={materials} showSearch optionFilterProp="label" />
        </Form.Item>
        <Form.Item name="lotId" label="批次">
          <Select
            style={{ width: 190 }}
            allowClear
            options={lots.map((l) => ({ value: l.id, label: l.lotNo }))}
          />
        </Form.Item>
        <Form.Item name="qty" label="数量" rules={[{ required: true }]}>
          <Input style={{ width: 100 }} />
        </Form.Item>
        <Button type="primary" onClick={() => void onCreate()}>
          新建调拨
        </Button>
      </Form>
      <DataTable<TransferView> rowKey="id" columns={columns} dataSource={rows} pagination={false} />
    </Card>
  );
}

function CountsTab() {
  const [rows, setRows] = useState<StockCountView[]>([]);
  const [warehouses, setWarehouses] = useState<{ value: string; label: string }[]>([]);
  const [form] = Form.useForm();
  const [detail, setDetail] = useState<StockCountView | null>(null);
  const [actuals, setActuals] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    const [c, whs] = await Promise.all([fetchStockCounts(), fetchAllDeliveryWarehouses()]);
    setRows(c.list);
    setWarehouses(whs.list.map((w) => ({ value: w.id, label: w.name })));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const columns: ColumnsType<StockCountView> = [
    { title: '盘点单号', dataIndex: 'countNo', width: 180 },
    { title: '日期', dataIndex: 'countDate', width: 110 },
    { title: '状态', dataIndex: 'status', width: 100 },
    {
      title: '操作',
      width: 110,
      render: (_, r) => (
        <Button
          size="small"
          onClick={async () => {
            const d = await fetchStockCount(r.id);
            setDetail(d);
            setActuals({});
          }}
        >
          {r.status === 'counting' ? '录实盘' : '查看'}
        </Button>
      ),
    },
  ];
  const onCreate = async () => {
    const v = await form.validateFields();
    await createStockCount({ warehouseId: v.warehouseId });
    message.success('盘点单已生成（账面已快照）');
    await load();
  };
  const onSubmit = async () => {
    if (!detail) return;
    const items = detail.items
      .filter((i) => actuals[i.id] !== undefined && actuals[i.id] !== '')
      .map((i) => ({ itemId: i.id, actualQty: actuals[i.id] }));
    if (items.length === 0) {
      message.warning('先填写至少一行实盘数量');
      return;
    }
    Modal.confirm({
      title: '确认盘点过账？',
      content: '差异将以盘盈/盘亏流水入账，不直接改余额。',
      onOk: async () => {
        await submitStockCount(detail.id, items);
        message.success('盘点已过账');
        setDetail(null);
        await load();
      },
    });
  };
  return (
    <Card title="盘点单">
      <Form form={form} layout="inline" style={{ marginBottom: 16 }}>
        <Form.Item name="warehouseId" label="仓库" rules={[{ required: true }]}>
          <Select style={{ width: 170 }} options={warehouses} />
        </Form.Item>
        <Button type="primary" onClick={() => void onCreate()}>
          新建盘点
        </Button>
      </Form>
      <DataTable<StockCountView> rowKey="id" columns={columns} dataSource={rows} pagination={false} />
      <Modal
        open={!!detail}
        title={detail ? `盘点 ${detail.countNo}` : ''}
        onCancel={() => setDetail(null)}
        onOk={() => void onSubmit()}
        okText="过账"
        width={720}
      >
        {detail?.items.map((i) => (
          <div key={i.id} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
            <span style={{ width: 260 }}>
              {i.materialCode} {i.lotNo ?? ''} 账面 {i.bookQty}
              {i.diffQty != null ? ` 差异 ${i.diffQty}` : ''}
            </span>
            <Input
              style={{ width: 130 }}
              placeholder="实盘数量"
              disabled={detail.status !== 'counting'}
              value={actuals[i.id] ?? i.actualQty ?? ''}
              onChange={(e) => setActuals({ ...actuals, [i.id]: e.target.value })}
            />
          </div>
        ))}
      </Modal>
    </Card>
  );
}
