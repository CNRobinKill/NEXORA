import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  message,
} from 'antd';
import {
  calculateWorkOrderCost,
  confirmDeliveryNote,
  confirmSalesOrder,
  confirmSalesReturn,
  createCustomer,
  createDeliveryNote,
  createPriceList,
  createSalesOrder,
  createSalesReturn,
  fetchCustomers,
  fetchDeliveryNotes,
  fetchDeliveryWarehouses,
  fetchLots,
  fetchMaterials,
  fetchPriceLists,
  fetchSalesOrders,
  fetchSalesReturns,
  fetchWorkOrders,
  submitSalesOrder,
  type CustomerView,
  type DeliveryNoteView,
  type LotView,
  type PriceListView,
  type SalesOrderView,
} from './api';
import type { DeliveryWarehouse, Material } from '@nexora/shared';

export function SalesPage() {
  const [customers, setCustomers] = useState<CustomerView[]>([]);
  const [priceLists, setPriceLists] = useState<PriceListView[]>([]);
  const [orders, setOrders] = useState<SalesOrderView[]>([]);
  const [notes, setNotes] = useState<DeliveryNoteView[]>([]);
  const [returns, setReturns] = useState<Array<Record<string, unknown>>>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [warehouses, setWarehouses] = useState<DeliveryWarehouse[]>([]);
  const [lots, setLots] = useState<LotView[]>([]);
  const [workOrders, setWorkOrders] = useState<Array<{ id: string; moNo: string }>>([]);
  const [cost, setCost] = useState<Record<string, unknown> | null>(null);
  const [custOpen, setCustOpen] = useState(false);
  const [priceOpen, setPriceOpen] = useState(false);
  const [soOpen, setSoOpen] = useState(false);
  const [dnOpen, setDnOpen] = useState(false);
  const [srOpen, setSrOpen] = useState(false);
  const [custForm] = Form.useForm();
  const [priceForm] = Form.useForm();
  const [soForm] = Form.useForm();
  const [dnForm] = Form.useForm();
  const [srForm] = Form.useForm();

  const reload = useCallback(async () => {
    const [c, p, o, n, r, m, w, l, wo] = await Promise.all([
      fetchCustomers().catch(() => []),
      fetchPriceLists().catch(() => []),
      fetchSalesOrders().catch(() => []),
      fetchDeliveryNotes().catch(() => []),
      fetchSalesReturns().catch(() => []),
      fetchMaterials({}).catch(() => null),
      fetchDeliveryWarehouses().catch(() => null),
      fetchLots('').catch(() => null),
      fetchWorkOrders().catch(() => []),
    ]);
    setCustomers(c);
    setPriceLists(p);
    setOrders(o);
    setNotes(n);
    setReturns(r);
    if (m) setMaterials(m.list);
    if (w) setWarehouses(w.list);
    if (l) setLots(l.list);
    setWorkOrders(wo.map((x) => ({ id: x.id, moNo: x.moNo })));
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const run = async (fn: () => Promise<unknown>, okText: string) => {
    try {
      await fn();
      message.success(okText);
      await reload();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  const materialOptions = materials.map((m) => ({
    value: m.id,
    label: `${m.materialCode} ${m.materialName}`,
  }));
  const customerOptions = customers.map((c) => ({ value: c.id, label: c.name }));
  const warehouseOptions = warehouses.map((w) => ({ value: w.id, label: w.name }));

  return (
    <Card title="销售与客户">
      <Tabs
        items={[
          {
            key: 'orders',
            label: '销售订单与发货',
            children: (
              <>
                <Space style={{ marginBottom: 12 }}>
                  <Button type="primary" onClick={() => setSoOpen(true)}>
                    新建销售订单
                  </Button>
                  <Button onClick={() => setDnOpen(true)}>新建发货单</Button>
                  <Button onClick={() => setSrOpen(true)}>新建销售退货</Button>
                </Space>
                <Table<SalesOrderView>
                  rowKey="id"
                  size="small"
                  dataSource={orders}
                  scroll={{ x: 900 }}
                  columns={[
                    { title: '订单号', dataIndex: 'soNo', width: 170 },
                    { title: '客户', dataIndex: 'customerName' },
                    { title: '总金额', dataIndex: 'totalAmount', width: 110 },
                    {
                      title: '状态',
                      dataIndex: 'status',
                      width: 140,
                      render: (s: string) => <Tag>{s}</Tag>,
                    },
                    {
                      title: '操作',
                      width: 170,
                      render: (_, o) => (
                        <Space>
                          <Button
                            size="small"
                            disabled={o.status !== 'draft'}
                            onClick={() =>
                              void run(() => submitSalesOrder(o.id), '已提交')
                            }
                          >
                            提交
                          </Button>
                          <Button
                            size="small"
                            type="primary"
                            disabled={o.status !== 'submitted'}
                            onClick={() =>
                              void run(() => confirmSalesOrder(o.id), '已确认')
                            }
                          >
                            确认
                          </Button>
                        </Space>
                      ),
                    },
                  ]}
                />
                <Table<DeliveryNoteView>
                  rowKey="id"
                  size="small"
                  style={{ marginTop: 16 }}
                  dataSource={notes}
                  scroll={{ x: 900 }}
                  columns={[
                    { title: '发货单号', dataIndex: 'dnNo', width: 170 },
                    { title: '销售订单', dataIndex: 'soNo', width: 170 },
                    {
                      title: '批次明细',
                      render: (_, n) =>
                        n.items
                          .map((i) => `${i.lotNo ?? ''} × ${i.qty ?? ''}`)
                          .join('；'),
                    },
                    { title: '状态', dataIndex: 'status', width: 100 },
                    {
                      title: '操作',
                      width: 110,
                      render: (_, n) => (
                        <Button
                          size="small"
                          type="primary"
                          disabled={n.status !== 'draft'}
                          onClick={() =>
                            void run(
                              () => confirmDeliveryNote(n.id),
                              '发货确认，库存已出库',
                            )
                          }
                        >
                          确认发货
                        </Button>
                      ),
                    },
                  ]}
                />
                <Table
                  rowKey="id"
                  size="small"
                  style={{ marginTop: 16 }}
                  dataSource={returns}
                  scroll={{ x: 700 }}
                  columns={[
                    { title: '退货单号', dataIndex: 'srNo', width: 170 },
                    { title: '状态', dataIndex: 'status', width: 100 },
                    {
                      title: '操作',
                      width: 110,
                      render: (_, r) => (
                        <Button
                          size="small"
                          disabled={r.status !== 'draft'}
                          onClick={() =>
                            void run(
                              () => confirmSalesReturn(r.id as string),
                              '退货已入库',
                            )
                          }
                        >
                          确认退货
                        </Button>
                      ),
                    },
                  ]}
                />
              </>
            ),
          },
          {
            key: 'customers',
            label: '客户与价格',
            children: (
              <>
                <Space style={{ marginBottom: 12 }}>
                  <Button type="primary" onClick={() => setCustOpen(true)}>
                    新建客户
                  </Button>
                  <Button onClick={() => setPriceOpen(true)}>新建价格表</Button>
                </Space>
                <Table<CustomerView>
                  rowKey="id"
                  size="small"
                  dataSource={customers}
                  scroll={{ x: 700 }}
                  columns={[
                    { title: '客户编号', dataIndex: 'customerNo', width: 170 },
                    { title: '名称', dataIndex: 'name' },
                    { title: '状态', dataIndex: 'status', width: 90 },
                  ]}
                />
                <Table<PriceListView>
                  rowKey="id"
                  size="small"
                  style={{ marginTop: 16 }}
                  dataSource={priceLists}
                  scroll={{ x: 700 }}
                  columns={[
                    { title: '价格表号', dataIndex: 'priceNo', width: 170 },
                    { title: '客户', dataIndex: 'customerName' },
                    {
                      title: '行数',
                      width: 80,
                      render: (_, p) => p.items.length,
                    },
                    { title: '状态', dataIndex: 'status', width: 90 },
                  ]}
                />
              </>
            ),
          },
          {
            key: 'cost',
            label: '生产成本',
            children: (
              <>
                <Space style={{ marginBottom: 12 }}>
                  <Select
                    style={{ width: 260 }}
                    placeholder="选择工单计算材料成本"
                    options={workOrders.map((w) => ({ value: w.id, label: w.moNo }))}
                    onChange={(id) =>
                      void run(async () => {
                        setCost(await calculateWorkOrderCost(id));
                      }, '成本已计算')
                    }
                  />
                </Space>
                {cost && (
                  <Table
                    rowKey="materialId"
                    size="small"
                    pagination={false}
                    dataSource={(cost.lines as Array<Record<string, unknown>>) ?? []}
                    summary={() => (
                      <Table.Summary.Row>
                        <Table.Summary.Cell index={0}>
                          合计材料成本 {String(cost.materialCost)}（人工/制造费用为占位
                          0，单位成本 {String(cost.unitCost ?? '-')}/单位）
                        </Table.Summary.Cell>
                      </Table.Summary.Row>
                    )}
                    columns={[
                      { title: '物料', dataIndex: 'materialCode' },
                      { title: '消耗量', dataIndex: 'qtyConsumed' },
                      { title: '单价', dataIndex: 'unitPrice' },
                      { title: '金额', dataIndex: 'amount' },
                      { title: '价格来源', dataIndex: 'priceSource' },
                    ]}
                  />
                )}
              </>
            ),
          },
        ]}
      />

      <Modal
        title="新建客户"
        open={custOpen}
        onCancel={() => setCustOpen(false)}
        onOk={async () => {
          const v = await custForm.validateFields();
          await run(
            () =>
              createCustomer({
                name: v.name,
                contacts: v.contactName
                  ? [{ name: v.contactName, phone: v.contactPhone, isPrimary: true }]
                  : [],
                addresses: v.address
                  ? [{ addressType: 'delivery', address: v.address }]
                  : [],
              }),
            '客户已创建',
          );
          setCustOpen(false);
        }}
      >
        <Form form={custForm} layout="vertical">
          <Form.Item name="name" label="客户名称" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="contactName" label="联系人">
            <Input />
          </Form.Item>
          <Form.Item name="contactPhone" label="联系电话">
            <Input />
          </Form.Item>
          <Form.Item name="address" label="收货地址">
            <Input />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="新建价格表（单行版）"
        open={priceOpen}
        onCancel={() => setPriceOpen(false)}
        onOk={async () => {
          const v = await priceForm.validateFields();
          await run(
            () =>
              createPriceList({
                customerId: v.customerId || undefined,
                items: [
                  { materialId: v.materialId, unitPrice: String(v.unitPrice) },
                ],
              }),
            '价格表已创建',
          );
          setPriceOpen(false);
        }}
      >
        <Form form={priceForm} layout="vertical">
          <Form.Item name="customerId" label="客户（留空为通用价）">
            <Select allowClear options={customerOptions} />
          </Form.Item>
          <Form.Item name="materialId" label="物料" rules={[{ required: true }]}>
            <Select options={materialOptions} showSearch optionFilterProp="label" />
          </Form.Item>
          <Form.Item name="unitPrice" label="含税单价" rules={[{ required: true }]}>
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="新建销售订单（单行版）"
        open={soOpen}
        onCancel={() => setSoOpen(false)}
        onOk={async () => {
          const v = await soForm.validateFields();
          await run(
            () =>
              createSalesOrder({
                customerId: v.customerId,
                items: [
                  {
                    materialId: v.materialId,
                    qty: String(v.qty),
                    uom: v.uom,
                    unitPrice: v.unitPrice ? String(v.unitPrice) : undefined,
                  },
                ],
              }),
            '销售订单已创建（草稿）',
          );
          setSoOpen(false);
        }}
      >
        <Form form={soForm} layout="vertical">
          <Form.Item name="customerId" label="客户" rules={[{ required: true }]}>
            <Select options={customerOptions} />
          </Form.Item>
          <Form.Item name="materialId" label="物料" rules={[{ required: true }]}>
            <Select options={materialOptions} showSearch optionFilterProp="label" />
          </Form.Item>
          <Form.Item name="qty" label="数量" rules={[{ required: true }]}>
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="uom" label="单位" rules={[{ required: true }]} initialValue="㎡">
            <Input />
          </Form.Item>
          <Form.Item name="unitPrice" label="单价（留空取价格表）">
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="新建发货单（必须选批次）"
        open={dnOpen}
        onCancel={() => setDnOpen(false)}
        onOk={async () => {
          const v = await dnForm.validateFields();
          const order = orders.find((o) => o.id === v.salesOrderId);
          const soItem = order?.items[0] as { id: string; materialId: string } | undefined;
          await run(
            () =>
              createDeliveryNote({
                salesOrderId: v.salesOrderId,
                warehouseId: v.warehouseId,
                items: [
                  {
                    salesOrderItemId: soItem?.id,
                    materialId: soItem?.materialId,
                    lotId: v.lotId,
                    qty: String(v.qty),
                    coaRecordId: v.coaRecordId || undefined,
                  },
                ],
              }),
            '发货单已创建（草稿）',
          );
          setDnOpen(false);
        }}
      >
        <Form form={dnForm} layout="vertical">
          <Form.Item name="salesOrderId" label="销售订单" rules={[{ required: true }]}>
            <Select
              options={orders
                .filter((o) => ['confirmed', 'partially_delivered'].includes(o.status))
                .map((o) => ({ value: o.id, label: `${o.soNo} ${o.customerName ?? ''}` }))}
            />
          </Form.Item>
          <Form.Item name="warehouseId" label="发货仓库" rules={[{ required: true }]}>
            <Select options={warehouseOptions} />
          </Form.Item>
          <Form.Item name="lotId" label="发货批次" rules={[{ required: true }]}>
            <Select
              options={lots.map((l) => ({
                value: l.id,
                label: `${l.lotNo}（${l.materialCode ?? ''} ${l.qcStatus}）`,
              }))}
              showSearch
              optionFilterProp="label"
            />
          </Form.Item>
          <Form.Item name="qty" label="发货数量" rules={[{ required: true }]}>
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="新建销售退货"
        open={srOpen}
        onCancel={() => setSrOpen(false)}
        onOk={async () => {
          const v = await srForm.validateFields();
          await run(
            () =>
              createSalesReturn({
                customerId: v.customerId,
                warehouseId: v.warehouseId,
                items: [
                  { materialId: v.materialId, lotId: v.lotId, qty: String(v.qty) },
                ],
              }),
            '退货单已创建（草稿）',
          );
          setSrOpen(false);
        }}
      >
        <Form form={srForm} layout="vertical">
          <Form.Item name="customerId" label="客户" rules={[{ required: true }]}>
            <Select options={customerOptions} />
          </Form.Item>
          <Form.Item name="warehouseId" label="退入仓库" rules={[{ required: true }]}>
            <Select options={warehouseOptions} />
          </Form.Item>
          <Form.Item name="materialId" label="物料" rules={[{ required: true }]}>
            <Select options={materialOptions} showSearch optionFilterProp="label" />
          </Form.Item>
          <Form.Item name="lotId" label="原批次" rules={[{ required: true }]}>
            <Select
              options={lots.map((l) => ({ value: l.id, label: l.lotNo }))}
              showSearch
              optionFilterProp="label"
            />
          </Form.Item>
          <Form.Item name="qty" label="退货数量" rules={[{ required: true }]}>
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
