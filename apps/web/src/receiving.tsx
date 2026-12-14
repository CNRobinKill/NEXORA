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
  acceptGoodsReceipt,
  directStockInReceipt,
  confirmPurchaseReturn,
  createGoodsReceipt,
  createPurchaseReturn,
  createSupplierCertificate,
  createSupplierContact,
  createSupplierMaterial,
  fetchActiveMaterials,
  fetchAllDeliveryWarehouses,
  fetchAllSuppliers,
  fetchGoodsReceipts,
  fetchLots,
  fetchPurchaseOrder,
  fetchPurchaseOrders,
  fetchPurchaseReturns,
  fetchSupplierCertificates,
  fetchSupplierContacts,
  fetchSupplierMaterials,
  type GoodsReceiptView,
  type LotView,
  type PurchaseReturnView,
  type SessionUser,
  type SupplierCertificateView,
  type SupplierContactView,
  type SupplierMaterialView,
} from './api';
import type { PurchaseOrder } from '@nexora/shared';

/** Batch 3 pages: goods receipts, purchase returns, supplier extras. */
export function ReceivingPage({ user }: { user: SessionUser }) {
  void user;
  return (
    <Tabs
      items={[
        { key: 'receipts', label: '收货验收', children: <ReceiptsTab /> },
        { key: 'returns', label: '采购退货', children: <ReturnsTab /> },
        { key: 'supplier-extra', label: '供应商补全', children: <SupplierExtraTab /> },
      ]}
    />
  );
}

function ReceiptsTab() {
  const [rows, setRows] = useState<GoodsReceiptView[]>([]);
  const [pos, setPos] = useState<{ value: string; label: string }[]>([]);
  const [warehouses, setWarehouses] = useState<{ value: string; label: string }[]>([]);
  const [po, setPo] = useState<PurchaseOrder | null>(null);
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [batchNos, setBatchNos] = useState<Record<string, string>>({});
  const [form] = Form.useForm();
  const [accepting, setAccepting] = useState<GoodsReceiptView | null>(null);
  const [acceptQtys, setAcceptQtys] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const [grs, orders, whs] = await Promise.all([
      fetchGoodsReceipts(),
      fetchPurchaseOrders(),
      fetchAllDeliveryWarehouses(),
    ]);
    setRows(grs.list);
    setPos(
      orders.list
        .filter((o) => ['submitted', 'confirmed', 'partially_received'].includes(o.status))
        .map((o) => ({ value: o.id, label: `${o.poNo}（${o.status}）` })),
    );
    setWarehouses(whs.list.map((w) => ({ value: w.id, label: w.name })));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const columns: ColumnsType<GoodsReceiptView> = [
    { title: '收货单号', dataIndex: 'grNo', width: 180 },
    { title: '采购订单', dataIndex: 'poNo', width: 170 },
    { title: '日期', dataIndex: 'receiptDate', width: 110 },
    { title: '状态', dataIndex: 'status', width: 130 },
    { title: '行数', width: 70, render: (_, r) => r.items.length },
    {
      title: '操作',
      width: 210,
      render: (_, r) =>
        r.status === 'pending_inspection' || r.status === 'partially_accepted' ? (
          <Space>
            <Button
              size="small"
              type="primary"
              onClick={async () => {
                await directStockInReceipt(r.id);
                message.success('已直接入库（试行流程，不走检验）');
                await load();
              }}
            >
              直接入库（试行）
            </Button>
            <Button
              size="small"
              onClick={() => {
                setAccepting(r);
                setAcceptQtys({});
              }}
            >
              验收
            </Button>
          </Space>
        ) : null,
    },
  ];

  const onPickPo = async (poId: string) => {
    const detail = await fetchPurchaseOrder(poId);
    setPo(detail);
    setQtys({});
    setBatchNos({});
  };

  const onCreate = async () => {
    const v = await form.validateFields();
    if (!po) return;
    const items = po.items
      .filter((i) => qtys[i.id] && Number(qtys[i.id]) > 0)
      .map((i) => ({
        poItemId: i.id,
        qtyReceived: qtys[i.id],
        supplierBatchNo: batchNos[i.id] ?? null,
      }));
    if (items.length === 0) {
      message.warning('至少填写一行收货数量');
      return;
    }
    await createGoodsReceipt({ poId: po.id, warehouseId: v.warehouseId, items });
    message.success('收货单已创建，批次待检');
    setPo(null);
    form.resetFields();
    await load();
  };

  const onAccept = async () => {
    if (!accepting) return;
    const items = accepting.items
      .filter((i) => i.acceptedQty === '0.0000' && i.rejectedQty === '0.0000')
      .map((i) => {
        const accepted = acceptQtys[i.id] ?? i.qtyReceived;
        const rejected = (Number(i.qtyReceived) - Number(accepted)).toFixed(4);
        return { itemId: i.id, acceptedQty: accepted, rejectedQty: rejected };
      });
    if (items.length === 0) return;
    await acceptGoodsReceipt(accepting.id, items);
    message.success('验收完成，合格量已入库');
    setAccepting(null);
    await load();
  };

  return (
    <Card title="收货单（登记供方批次→生成内部批次待检；验收合格才入库）">
      <Form form={form} layout="inline" style={{ marginBottom: 12 }}>
        <Form.Item label="采购订单">
          <Select
            style={{ width: 300 }}
            options={pos}
            showSearch
            optionFilterProp="label"
            onChange={(v) => void onPickPo(v)}
            placeholder="选择可收货的采购订单"
          />
        </Form.Item>
        <Form.Item name="warehouseId" label="收货仓库" rules={[{ required: true }]}>
          <Select style={{ width: 180 }} options={warehouses} />
        </Form.Item>
        <Button type="primary" disabled={!po} onClick={() => void onCreate()}>
          创建收货单
        </Button>
      </Form>
      {po && (
        <div style={{ marginBottom: 16 }}>
          {po.items.map((i) => (
            <div key={i.id} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
              <span style={{ width: 320 }}>
                {i.productName} 订购 {i.quantity} {i.unit}
              </span>
              <Input
                style={{ width: 120 }}
                placeholder="本次收货量"
                value={qtys[i.id] ?? ''}
                onChange={(e) => setQtys({ ...qtys, [i.id]: e.target.value })}
              />
              <Input
                style={{ width: 180 }}
                placeholder="供方批次号"
                value={batchNos[i.id] ?? ''}
                onChange={(e) => setBatchNos({ ...batchNos, [i.id]: e.target.value })}
              />
            </div>
          ))}
        </div>
      )}
      <DataTable<GoodsReceiptView> rowKey="id" columns={columns} dataSource={rows} pagination={false} />
      <Modal
        open={!!accepting}
        title={accepting ? `验收 ${accepting.grNo}（填合格量，其余自动拒收）` : ''}
        onCancel={() => setAccepting(null)}
        onOk={() => void onAccept()}
        okText="确认验收并入库"
        width={680}
      >
        {accepting?.items.map((i) => (
          <div key={i.id} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
            <span style={{ width: 330 }}>
              {i.productName} 收货 {i.qtyReceived} {i.uom} 批次 {i.lotNo ?? '-'}
            </span>
            <Input
              style={{ width: 130 }}
              placeholder="合格量"
              value={acceptQtys[i.id] ?? i.qtyReceived}
              onChange={(e) => setAcceptQtys({ ...acceptQtys, [i.id]: e.target.value })}
            />
          </div>
        ))}
      </Modal>
    </Card>
  );
}

function ReturnsTab() {
  const [rows, setRows] = useState<PurchaseReturnView[]>([]);
  const [suppliers, setSuppliers] = useState<{ value: string; label: string }[]>([]);
  const [materials, setMaterials] = useState<{ value: string; label: string; unit: string }[]>([]);
  const [lots, setLots] = useState<LotView[]>([]);
  const [form] = Form.useForm();
  const load = useCallback(async () => {
    const [rs, sups, mats, ls] = await Promise.all([
      fetchPurchaseReturns(),
      fetchAllSuppliers(),
      fetchActiveMaterials(),
      fetchLots(),
    ]);
    setRows(rs.list);
    setSuppliers(sups.list.map((x) => ({ value: x.id, label: x.name })));
    setMaterials(mats.map((m) => ({ value: m.id, label: `${m.materialCode} ${m.materialName}`, unit: m.baseUnit })));
    setLots(ls.list);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const columns: ColumnsType<PurchaseReturnView> = [
    { title: '退货单号', dataIndex: 'returnNo', width: 180 },
    { title: '日期', dataIndex: 'returnDate', width: 110 },
    { title: '原因', dataIndex: 'reason', width: 200 },
    { title: '状态', dataIndex: 'status', width: 100 },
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
                title: '确认退货出库？',
                content: `退货单 ${r.returnNo} 确认后生成出库流水。`,
                onOk: async () => {
                  await confirmPurchaseReturn(r.id);
                  message.success('退货完成');
                  await load();
                },
              })
            }
          >
            确认退货
          </Button>
        ) : null,
    },
  ];
  const onCreate = async () => {
    const v = await form.validateFields();
    const mat = materials.find((m) => m.value === v.materialId);
    await createPurchaseReturn({
      supplierId: v.supplierId,
      reason: v.reason ?? null,
      items: [
        {
          materialId: v.materialId,
          lotId: v.lotId ?? null,
          qty: v.qty,
          unitPrice: v.unitPrice ?? '0',
          uom: mat?.unit ?? 'pcs',
        },
      ],
    });
    message.success('退货单已创建（草稿）');
    form.resetFields();
    await load();
  };
  return (
    <Card title="采购退货单">
      <Form form={form} layout="inline" style={{ marginBottom: 16 }}>
        <Form.Item name="supplierId" label="供应商" rules={[{ required: true }]}>
          <Select style={{ width: 200 }} options={suppliers} showSearch optionFilterProp="label" />
        </Form.Item>
        <Form.Item name="materialId" label="物料" rules={[{ required: true }]}>
          <Select style={{ width: 240 }} options={materials} showSearch optionFilterProp="label" />
        </Form.Item>
        <Form.Item name="lotId" label="批次">
          <Select style={{ width: 190 }} allowClear options={lots.map((l) => ({ value: l.id, label: l.lotNo }))} />
        </Form.Item>
        <Form.Item name="qty" label="数量" rules={[{ required: true }]}>
          <Input style={{ width: 100 }} />
        </Form.Item>
        <Form.Item name="unitPrice" label="单价">
          <Input style={{ width: 100 }} />
        </Form.Item>
        <Form.Item name="reason" label="原因">
          <Input style={{ width: 160 }} />
        </Form.Item>
        <Button type="primary" onClick={() => void onCreate()}>
          新建退货
        </Button>
      </Form>
      <DataTable<PurchaseReturnView> rowKey="id" columns={columns} dataSource={rows} pagination={false} />
    </Card>
  );
}

function SupplierExtraTab() {
  const [suppliers, setSuppliers] = useState<{ value: string; label: string }[]>([]);
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const [contacts, setContacts] = useState<SupplierContactView[]>([]);
  const [certs, setCerts] = useState<SupplierCertificateView[]>([]);
  const [avl, setAvl] = useState<SupplierMaterialView[]>([]);
  const [materials, setMaterials] = useState<{ value: string; label: string }[]>([]);
  const [contactForm] = Form.useForm();
  const [certForm] = Form.useForm();
  const [avlForm] = Form.useForm();

  useEffect(() => {
    void (async () => {
      const [sups, mats] = await Promise.all([fetchAllSuppliers(), fetchActiveMaterials()]);
      setSuppliers(sups.list.map((x) => ({ value: x.id, label: x.name })));
      setMaterials(mats.map((m) => ({ value: m.id, label: `${m.materialCode} ${m.materialName}` })));
    })();
  }, []);

  const loadExtra = useCallback(async (sid: string) => {
    const [c, ct, a] = await Promise.all([
      fetchSupplierContacts(sid),
      fetchSupplierCertificates(sid),
      fetchSupplierMaterials(sid),
    ]);
    setContacts(c);
    setCerts(ct);
    setAvl(a.list);
  }, []);

  const contactCols: ColumnsType<SupplierContactView> = [
    { title: '姓名', dataIndex: 'name', width: 120 },
    { title: '角色', dataIndex: 'role', width: 110 },
    { title: '电话', dataIndex: 'phone', width: 150 },
    { title: '邮箱', dataIndex: 'email', width: 200 },
    {
      title: '主联系人',
      dataIndex: 'isPrimary',
      width: 90,
      render: (v: boolean) => (v ? <Tag color="blue">主</Tag> : null),
    },
  ];
  const certCols: ColumnsType<SupplierCertificateView> = [
    { title: '证书类型', dataIndex: 'certType', width: 150 },
    { title: '证书号', dataIndex: 'certNo', width: 160 },
    { title: '到期日', dataIndex: 'expiryDate', width: 120 },
    {
      title: '到期提醒',
      width: 130,
      render: (_, r) =>
        r.daysUntilExpiry == null ? null : r.expiringSoon ? (
          <Tag color="red">{r.daysUntilExpiry} 天后到期</Tag>
        ) : (
          <span>{r.daysUntilExpiry} 天</span>
        ),
    },
  ];
  const avlCols: ColumnsType<SupplierMaterialView> = [
    { title: '物料', dataIndex: 'materialCode', width: 150 },
    { title: '供方料号', dataIndex: 'supplierMaterialCode', width: 150 },
    { title: '品牌', dataIndex: 'brand', width: 120 },
    { title: '认证状态', dataIndex: 'certStatus', width: 110 },
    { title: '提前期(天)', dataIndex: 'leadTimeDays', width: 100 },
    { title: 'MOQ', dataIndex: 'minOrderQty', width: 90 },
  ];

  return (
    <Card title="供应商补全（联系人 / 资质证书 / 合格物料清单 AVL）">
      <Space style={{ marginBottom: 16 }}>
        <span>供应商</span>
        <Select
          style={{ width: 260 }}
          options={suppliers}
          showSearch
          optionFilterProp="label"
          onChange={(v) => {
            setSupplierId(v);
            void loadExtra(v);
          }}
        />
      </Space>
      {supplierId && (
        <>
          <Form form={contactForm} layout="inline" style={{ marginBottom: 8 }}>
            <Form.Item name="name" label="联系人" rules={[{ required: true }]}>
              <Input style={{ width: 120 }} />
            </Form.Item>
            <Form.Item name="role" label="角色">
              <Input style={{ width: 100 }} placeholder="业务/质量/财务" />
            </Form.Item>
            <Form.Item name="phone" label="电话">
              <Input style={{ width: 140 }} />
            </Form.Item>
            <Form.Item name="email" label="邮箱">
              <Input style={{ width: 180 }} />
            </Form.Item>
            <Button
              onClick={async () => {
                const v = await contactForm.validateFields();
                await createSupplierContact(supplierId, { ...v, isPrimary: contacts.length === 0 });
                message.success('联系人已添加');
                contactForm.resetFields();
                await loadExtra(supplierId);
              }}
            >
              添加联系人
            </Button>
          </Form>
          <DataTable<SupplierContactView> rowKey="id" columns={contactCols} dataSource={contacts} pagination={false} />
          <Form form={certForm} layout="inline" style={{ margin: '18px 0 8px' }}>
            <Form.Item name="certType" label="证书类型" rules={[{ required: true }]}>
              <Input style={{ width: 150 }} placeholder="ISO9001 / UL …" />
            </Form.Item>
            <Form.Item name="certNo" label="证书号">
              <Input style={{ width: 150 }} />
            </Form.Item>
            <Form.Item name="expiryDate" label="到期日">
              <Input type="date" style={{ width: 150 }} />
            </Form.Item>
            <Button
              onClick={async () => {
                const v = await certForm.validateFields();
                await createSupplierCertificate(supplierId, v);
                message.success('证书已添加');
                certForm.resetFields();
                await loadExtra(supplierId);
              }}
            >
              添加证书
            </Button>
          </Form>
          <DataTable<SupplierCertificateView> rowKey="id" columns={certCols} dataSource={certs} pagination={false} />
          <Form form={avlForm} layout="inline" style={{ margin: '18px 0 8px' }}>
            <Form.Item name="materialId" label="物料" rules={[{ required: true }]}>
              <Select style={{ width: 240 }} options={materials} showSearch optionFilterProp="label" />
            </Form.Item>
            <Form.Item name="supplierMaterialCode" label="供方料号">
              <Input style={{ width: 140 }} />
            </Form.Item>
            <Form.Item name="certStatus" label="认证状态" initialValue="certified">
              <Select
                style={{ width: 120 }}
                options={[
                  { value: 'certified', label: '已认证' },
                  { value: 'certifying', label: '认证中' },
                  { value: 'expired', label: '失效' },
                ]}
              />
            </Form.Item>
            <Button
              onClick={async () => {
                const v = await avlForm.validateFields();
                await createSupplierMaterial({ ...v, supplierId });
                message.success('AVL 已添加');
                avlForm.resetFields();
                await loadExtra(supplierId);
              }}
            >
              添加 AVL
            </Button>
          </Form>
          <DataTable<SupplierMaterialView> rowKey="id" columns={avlCols} dataSource={avl} pagination={false} />
        </>
      )}
    </Card>
  );
}
