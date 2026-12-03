import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Card,
  Checkbox,
  Col,
  Descriptions,
  Divider,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  amountInWords,
  BUYER_DEFAULT,
  multiplyQuantityPrice,
  QUALITY_DOCS_OPTIONS,
  sumMoney,
  type AvailablePrLine,
  type CreatePurchaseOrderRequest,
  type Product,
  type PurchaseOrder,
  type PurchaseOrderListItem,
} from '@nexora/shared';
import {
  cancelPurchaseOrder,
  createPurchaseOrder,
  fetchAvailablePrLines,
  fetchProducts,
  fetchPurchaseOrder,
  fetchPurchaseOrders,
  submitPurchaseOrder,
  type SessionUser,
} from './api';
import { ArchiveSelect, CreatableSelect } from './creatable-select';

const { Title, Text, Paragraph } = Typography;

export function hasPerm(user: SessionUser | null, code: string): boolean {
  return !!user && user.permissions.includes(code);
}

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  draft: { label: '草稿', color: 'default' },
  submitted: { label: '已提交', color: 'blue' },
  confirmed: { label: '已确认', color: 'geekblue' },
  partially_received: { label: '部分到货', color: 'orange' },
  completed: { label: '已完成', color: 'green' },
  cancelled: { label: '已取消', color: 'red' },
};

function formatMoney(value: string): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return value;
  return num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatQty(value: string): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return value;
  return num.toLocaleString('zh-CN', { maximumFractionDigits: 4 });
}

function todayString(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
}

/** "220kg/drum" + 10560 → "≈ 48 桶". Returns null when the packaging does not parse. */
export function packageConversion(packaging: string | undefined, quantity: string): string | null {
  if (!packaging) return null;
  const match = /^(\d+(?:\.\d+)?)\s*kg\s*\/\s*(.+)$/i.exec(packaging.trim());
  if (!match) return null;
  const per = Number(match[1]);
  const qty = Number(quantity);
  if (!(per > 0) || !(qty > 0)) return null;
  const pieces = qty / per;
  const containerNames: Record<string, string> = {
    drum: '桶',
    bag: '包',
    box: '箱',
    carton: '箱',
    bottle: '瓶',
    can: '罐',
  };
  const container = containerNames[match[2].trim().toLowerCase()] ?? match[2].trim();
  const piecesText = Number.isInteger(pieces)
    ? pieces.toLocaleString('zh-CN')
    : pieces.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  return `≈ ${piecesText} ${container}`;
}

/** The three template remarks printed on the PO; line 3 is composed from the warehouse fields. */
export function buildRemarks(order: {
  taxRate: string;
  deliveryWarehouseAddress?: string | null;
  deliveryConsigneeCompany?: string | null;
  deliveryConsigneeName?: string | null;
  deliveryConsigneePhone?: string | null;
  remarksCustom?: string | null;
}): string[] {
  const tax = Number(order.taxRate);
  const taxText = Number.isFinite(tax) ? String(tax) : order.taxRate;
  const remarks = [
    `价格含增值税${taxText}%。`,
    '卖方负责运输并送货至买方指定仓库（含运费），货物交付前的一切费用及风险由卖方承担。',
  ];
  if (order.deliveryWarehouseAddress) {
    remarks.push(
      `买方指定送货仓库地址及联系人：${order.deliveryWarehouseAddress}，${order.deliveryConsigneeCompany ?? ''}，收货人：${order.deliveryConsigneeName ?? ''}（${order.deliveryConsigneePhone ?? ''}）`,
    );
  }
  if (order.remarksCustom) remarks.push(order.remarksCustom);
  return remarks;
}

export const GENERAL_TERMS: string[] = [
  '质量要求 Quality Requirements：所供产品必须符合双方确认的技术规格书及行业标准。卖方须随货提供原厂COA（分析证书）、MSDS（安全数据表）及必要的检测报告。树脂类产品需注明固含量、粘度、色度等关键指标。',
  '包装与运输 Packaging & Transport：包装须牢固、防漏、符合危险化学品运输及储存要求（如适用）。包装上应清晰标注产品名称、规格、批号、生产日期、净重及危险标识。',
  '验收与索赔 Inspection & Claims：买方有权在收货后7个工作日内进行抽样检验。如产品不符合约定质量标准，买方有权拒收、退货或要求换货，由此产生的费用由卖方承担。',
  '付款与发票 Payment & Invoice：付款条件以本订单约定为准。卖方须按买方要求开具符合税务规定的专用增值税发票。',
  '知识产权与保密 IP & Confidentiality：双方应对交易中获悉的商业秘密予以保密。卖方保证所供产品不侵犯第三方知识产权。',
  '不可抗力 Force Majeure：因不可抗力导致无法履行合同的，受影响方应及时通知对方并提供证明，双方协商解决。',
  '争议解决 Dispute Resolution：因本合同引起的争议，双方应友好协商解决；协商不成的，提交合同签订地有管辖权的人民法院诉讼解决。',
];

type View = { kind: 'list' } | { kind: 'create' } | { kind: 'detail'; id: string };

export function PurchaseOrdersPage({ user }: { user: SessionUser }) {
  const [view, setView] = useState<View>({ kind: 'list' });
  if (view.kind === 'create') {
    return (
      <PurchaseOrderCreatePage
        onDone={(order) => setView({ kind: 'detail', id: order.id })}
        onCancel={() => setView({ kind: 'list' })}
      />
    );
  }
  if (view.kind === 'detail') {
    return (
      <PurchaseOrderDetailPage
        user={user}
        id={view.id}
        onBack={() => setView({ kind: 'list' })}
      />
    );
  }
  return (
    <PurchaseOrderListPage
      user={user}
      onCreate={() => setView({ kind: 'create' })}
      onOpen={(id) => setView({ kind: 'detail', id })}
    />
  );
}

function PurchaseOrderListPage({
  user,
  onCreate,
  onOpen,
}: {
  user: SessionUser;
  onCreate: () => void;
  onOpen: (id: string) => void;
}) {
  const [rows, setRows] = useState<PurchaseOrderListItem[]>([]);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchPurchaseOrders();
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

  return (
    <Card
      title="采购订单"
      extra={
        hasPerm(user, 'purchase:create') ? (
          <Button type="primary" onClick={onCreate}>
            新建采购订单
          </Button>
        ) : undefined
      }
    >
      <Table
        rowKey="id"
        loading={loading}
        dataSource={rows}
        columns={[
          {
            title: 'PO 编号',
            dataIndex: 'poNo',
            render: (v: string, record) => <a onClick={() => onOpen(record.id)}>{v}</a>,
          },
          { title: '订单日期', dataIndex: 'orderDate' },
          { title: '供应商', dataIndex: 'sellerCompanyName', render: (v: string | null) => v ?? '—' },
          {
            title: '合计金额（含税）',
            dataIndex: 'totalAmount',
            align: 'right',
            render: (v: string) => formatMoney(v),
          },
          { title: '预计交货期', dataIndex: 'expectedDeliveryDate', render: (v: string | null) => v ?? '—' },
          {
            title: '状态',
            dataIndex: 'status',
            render: (v: string) => {
              const meta = STATUS_LABELS[v] ?? { label: v, color: 'default' };
              return <Tag color={meta.color}>{meta.label}</Tag>;
            },
          },
        ]}
      />
    </Card>
  );
}

interface ItemDraft {
  productId?: string;
  productName: string;
  specGrade: string;
  casNo: string;
  packaging: string;
  quantity: string;
  unit: string;
  unitPriceTaxIncluded: string;
  lineDeliveryDate: string;
  /** Set when this line was picked from an approved purchase requisition. */
  sourcePrItemId?: string;
  sourcePrNo?: string;
  /** Remaining orderable quantity on the source PR line (client hint; server hard-blocks). */
  maxQuantity?: string;
}

const emptyItem = (): ItemDraft => ({
  productName: '',
  specGrade: '',
  casNo: '',
  packaging: '',
  quantity: '',
  unit: 'kg',
  unitPriceTaxIncluded: '',
  lineDeliveryDate: '',
});

function PurchaseOrderCreatePage({
  onDone,
  onCancel,
}: {
  onDone: (order: PurchaseOrder) => void;
  onCancel: () => void;
}) {
  const [products, setProducts] = useState<Product[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Step 0 （来源请购单）: approved PR lines available for picking.
  const [availableLines, setAvailableLines] = useState<AvailablePrLine[]>([]);
  const [selectedPrItemIds, setSelectedPrItemIds] = useState<string[]>([]);
  const [noPrReason, setNoPrReason] = useState('');

  const [orderDate, setOrderDate] = useState(todayString());
  const [currency, setCurrency] = useState('RMB');
  const [incoterms, setIncoterms] = useState<string>('DDP 买方指定仓库');
  const [paymentTerms, setPaymentTerms] = useState<string>('票到发货');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [taxRate, setTaxRate] = useState('13');

  const [supplierId, setSupplierId] = useState<string | undefined>(undefined);
  const [seller, setSeller] = useState({ name: '', address: '', contactName: '', phone: '', email: '' });

  const [warehouseId, setWarehouseId] = useState<string | undefined>(undefined);
  const [delivery, setDelivery] = useState({ address: '', company: '', name: '', phone: '' });

  const [items, setItems] = useState<ItemDraft[]>([emptyItem()]);
  const [remarksCustom, setRemarksCustom] = useState('');
  const [qualityDocs, setQualityDocs] = useState<string[]>(['COA', 'MSDS']);

  useEffect(() => {
    fetchProducts().then((d) => setProducts(d.list)).catch(() => undefined);
    fetchAvailablePrLines().then(setAvailableLines).catch(() => undefined);
  }, []);

  const onSelectSupplier = (id: string | undefined, record?: unknown) => {
    setSupplierId(id);
    const supplier = record as
      | { name: string; address: string | null; contactName: string | null; contactPhone: string | null; contactEmail: string | null }
      | undefined;
    if (supplier) {
      setSeller({
        name: supplier.name,
        address: supplier.address ?? '',
        contactName: supplier.contactName ?? '',
        phone: supplier.contactPhone ?? '',
        email: supplier.contactEmail ?? '',
      });
    }
  };

  const onSelectWarehouse = (id: string | undefined, record?: unknown) => {
    setWarehouseId(id);
    const warehouse = record as
      | { address: string; consigneeCompany: string | null; consigneeName: string | null; consigneePhone: string | null }
      | undefined;
    if (warehouse) {
      setDelivery({
        address: warehouse.address,
        company: warehouse.consigneeCompany ?? '',
        name: warehouse.consigneeName ?? '',
        phone: warehouse.consigneePhone ?? '',
      });
    }
  };

  /**
   * Picking PR lines rebuilds the sourced part of the item list: manual
   * lines are kept, previously picked lines are replaced by the current
   * selection. Quantity defaults to the line's remaining quantity.
   */
  const onPickPrLines = (keys: string[]) => {
    setSelectedPrItemIds(keys);
    setItems((prev) => {
      const manual = prev.filter((item) => !item.sourcePrItemId);
      const sourced: ItemDraft[] = keys
        .map((key) => availableLines.find((line) => line.prItemId === key))
        .filter((line): line is AvailablePrLine => !!line)
        .map((line) => {
          const existing = prev.find((item) => item.sourcePrItemId === line.prItemId);
          return {
            ...(existing ?? emptyItem()),
            productId: line.productId ?? existing?.productId,
            productName: line.productName,
            specGrade: line.specGrade ?? '',
            quantity: existing?.quantity ?? line.quantityRemaining,
            unit: line.unit,
            lineDeliveryDate: line.needDate ?? existing?.lineDeliveryDate ?? '',
            sourcePrItemId: line.prItemId,
            sourcePrNo: line.prNo,
            maxQuantity: line.quantityRemaining,
          };
        });
      return [...sourced, ...manual];
    });
  };

  const updateItem = (index: number, patch: Partial<ItemDraft>) => {
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const lineAmount = (item: ItemDraft): string | null => {
    try {
      if (!item.quantity || !item.unitPriceTaxIncluded) return null;
      return multiplyQuantityPrice(item.quantity, item.unitPriceTaxIncluded);
    } catch {
      return null;
    }
  };

  const totalAmount = useMemo(() => {
    const amounts = items.map(lineAmount).filter((v): v is string => v !== null);
    return amounts.length > 0 ? sumMoney(amounts) : '0.00';
  }, [items]);
  const totalWords = useMemo(() => {
    try {
      return amountInWords(totalAmount);
    } catch {
      return '';
    }
  }, [totalAmount]);

  const remarksPreview = buildRemarks({
    taxRate,
    deliveryWarehouseAddress: delivery.address || null,
    deliveryConsigneeCompany: delivery.company || null,
    deliveryConsigneeName: delivery.name || null,
    deliveryConsigneePhone: delivery.phone || null,
    remarksCustom: remarksCustom || null,
  });

  const hasPrSource = items.some((item) => item.sourcePrItemId);

  const submit = async (status: 'draft' | 'submitted') => {
    if (status === 'submitted') {
      const problems: string[] = [];
      if (!supplierId && !seller.name) problems.push('请选择供应商');
      if (!warehouseId && !delivery.address) problems.push('请选择收货仓库');
      if (items.length === 0) problems.push('至少需要 1 行明细');
      if (!hasPrSource && !noPrReason.trim()) {
        problems.push('无请购单来源时必须填写直接采购原因');
      }
      items.forEach((item, i) => {
        if (!item.productName.trim()) problems.push(`第 ${i + 1} 行：产品名称必填`);
        if (!(Number(item.quantity) > 0)) problems.push(`第 ${i + 1} 行：数量必须 > 0`);
        if (!(Number(item.unitPriceTaxIncluded) > 0)) problems.push(`第 ${i + 1} 行：含税单价必须 > 0`);
        if (
          item.sourcePrItemId &&
          item.maxQuantity &&
          Number(item.quantity) > Number(item.maxQuantity)
        ) {
          problems.push(
            `第 ${i + 1} 行：数量 ${item.quantity} 超过请购单 ${item.sourcePrNo} 剩余可订量 ${item.maxQuantity}`,
          );
        }
      });
      if (problems.length > 0) {
        void message.error(problems.join('；'));
        return;
      }
    }
    const payload: CreatePurchaseOrderRequest = {
      status,
      orderDate,
      currency,
      incoterms: incoterms || undefined,
      paymentTerms: paymentTerms || undefined,
      expectedDeliveryDate: expectedDeliveryDate || undefined,
      taxRate: taxRate || '13',
      supplierId,
      sellerCompanyName: seller.name || undefined,
      sellerAddress: seller.address || undefined,
      sellerContactName: seller.contactName || undefined,
      sellerContactPhone: seller.phone || undefined,
      sellerContactEmail: seller.email || undefined,
      deliveryWarehouseId: warehouseId,
      deliveryWarehouseAddress: delivery.address || undefined,
      deliveryConsigneeCompany: delivery.company || undefined,
      deliveryConsigneeName: delivery.name || undefined,
      deliveryConsigneePhone: delivery.phone || undefined,
      remarksCustom: remarksCustom || undefined,
      qualityDocsRequired: qualityDocs,
      noPrReason: hasPrSource ? undefined : noPrReason || undefined,
      items: items
        .filter((item) => item.productName || item.quantity || item.unitPriceTaxIncluded)
        .map((item) => ({
          productId: item.productId,
          productName: item.productName,
          specGrade: item.specGrade || undefined,
          casNo: item.casNo || undefined,
          packaging: item.packaging || undefined,
          quantity: item.quantity || '0',
          unit: item.unit || 'kg',
          unitPriceTaxIncluded: item.unitPriceTaxIncluded || '0',
          lineDeliveryDate: item.lineDeliveryDate || expectedDeliveryDate || undefined,
          sourcePrItemId: item.sourcePrItemId,
        })),
    };
    setSubmitting(true);
    try {
      const order = await createPurchaseOrder(payload);
      void message.success(status === 'draft' ? `草稿已保存：${order.poNo}` : `订单已提交：${order.poNo}`);
      onDone(order);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card title="第 0 步 · 来源请购单">
        {availableLines.length === 0 ? (
          <Paragraph type="secondary" style={{ marginBottom: hasPrSource ? 0 : 12 }}>
            当前没有可用的已审核请购行（只有审核通过、未采满、未关闭的请购行会出现在这里）。
          </Paragraph>
        ) : (
          <Table
            size="small"
            rowKey="prItemId"
            pagination={false}
            dataSource={availableLines}
            rowSelection={{
              selectedRowKeys: selectedPrItemIds,
              onChange: (keys) => onPickPrLines(keys as string[]),
            }}
            columns={[
              { title: '请购单号', dataIndex: 'prNo' },
              { title: '申请日期', dataIndex: 'requestDate' },
              { title: '产品名称', dataIndex: 'productName' },
              { title: '规格型号/等级', dataIndex: 'specGrade', render: (v: string | null) => v ?? '—' },
              { title: '制造工厂', dataIndex: 'manufacturerName', render: (v: string | null) => v ?? '—' },
              {
                title: '请购 / 已订 / 剩余',
                render: (_: unknown, line: AvailablePrLine) =>
                  `${formatQty(line.quantityRequested)} / ${formatQty(line.quantityOrdered)} / ${formatQty(line.quantityRemaining)} ${line.unit}`,
              },
              { title: '需求日期', dataIndex: 'needDate', render: (v: string | null) => v ?? '—' },
            ]}
            style={{ marginBottom: hasPrSource ? 0 : 12 }}
          />
        )}
        {!hasPrSource && (
          <Form layout="vertical" style={{ marginBottom: 0 }}>
            <Form.Item
              label="无请购单来源原因（未选用请购行时，提交订单必填）"
              style={{ marginBottom: 0 }}
            >
              <Input
                value={noPrReason}
                onChange={(e) => setNoPrReason(e.target.value)}
                placeholder="如：紧急补料，先行采购后补请购单"
              />
            </Form.Item>
          </Form>
        )}
      </Card>

      <Card title="新建采购订单">
        <Form layout="vertical">
          <Row gutter={16}>
            <Col span={6}>
              <Form.Item label="采购订单编号 PO No.">
                <Input value="保存后自动生成（FG-日期-序号）" disabled />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item label="订单日期" required>
                <Input type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item label="币种">
                <CreatableSelect
                  typeCode="currency"
                  value={currency}
                  onChange={(v) => setCurrency(v ?? 'RMB')}
                />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item label="税率 %（含税价）">
                <Input value={taxRate} onChange={(e) => setTaxRate(e.target.value)} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label="交货方式 Incoterms">
                <CreatableSelect
                  typeCode="incoterms"
                  value={incoterms}
                  onChange={(v) => setIncoterms(v ?? '')}
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label="付款方式">
                <CreatableSelect
                  typeCode="payment_terms"
                  value={paymentTerms}
                  onChange={(v) => setPaymentTerms(v ?? '')}
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label="预计交货期">
                <Input
                  type="date"
                  value={expectedDeliveryDate}
                  onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Card>

      <Row gutter={16}>
        <Col span={12}>
          <Card title="卖方信息（供应商）">
            <Form layout="vertical">
              <Form.Item label="选择供应商（找不到可输入新名称快速建档）" required>
                <ArchiveSelect
                  kind="supplier"
                  placeholder="搜索并选择供应商，信息自动带出"
                  value={supplierId}
                  onChange={onSelectSupplier}
                />
              </Form.Item>
              <Form.Item label="公司名称">
                <Input value={seller.name} onChange={(e) => setSeller({ ...seller, name: e.target.value })} />
              </Form.Item>
              <Form.Item label="地址">
                <Input value={seller.address} onChange={(e) => setSeller({ ...seller, address: e.target.value })} />
              </Form.Item>
              <Row gutter={12}>
                <Col span={8}>
                  <Form.Item label="联系人">
                    <Input value={seller.contactName} onChange={(e) => setSeller({ ...seller, contactName: e.target.value })} />
                  </Form.Item>
                </Col>
                <Col span={8}>
                  <Form.Item label="电话">
                    <Input value={seller.phone} onChange={(e) => setSeller({ ...seller, phone: e.target.value })} />
                  </Form.Item>
                </Col>
                <Col span={8}>
                  <Form.Item label="邮箱">
                    <Input value={seller.email} onChange={(e) => setSeller({ ...seller, email: e.target.value })} />
                  </Form.Item>
                </Col>
              </Row>
            </Form>
          </Card>
        </Col>
        <Col span={12}>
          <Card title="买方信息（默认主体，只读）" style={{ height: '100%' }}>
            <Descriptions column={1} size="small">
              <Descriptions.Item label="公司名称">{BUYER_DEFAULT.buyerCompanyName}</Descriptions.Item>
              <Descriptions.Item label="地址">{BUYER_DEFAULT.buyerAddress}</Descriptions.Item>
              <Descriptions.Item label="联系人">{BUYER_DEFAULT.buyerContactName}</Descriptions.Item>
              <Descriptions.Item label="电话">{BUYER_DEFAULT.buyerContactPhone}</Descriptions.Item>
            </Descriptions>
            <Divider />
            <Form layout="vertical">
              <Form.Item label="收货仓库（常用仓库）" required>
                <ArchiveSelect
                  kind="warehouse"
                  placeholder="选择常用仓库，收货信息自动带出"
                  value={warehouseId}
                  onChange={onSelectWarehouse}
                />
              </Form.Item>
              <Form.Item label="仓库地址">
                <Input value={delivery.address} onChange={(e) => setDelivery({ ...delivery, address: e.target.value })} />
              </Form.Item>
              <Row gutter={12}>
                <Col span={10}>
                  <Form.Item label="收货公司">
                    <Input value={delivery.company} onChange={(e) => setDelivery({ ...delivery, company: e.target.value })} />
                  </Form.Item>
                </Col>
                <Col span={7}>
                  <Form.Item label="收货人">
                    <Input value={delivery.name} onChange={(e) => setDelivery({ ...delivery, name: e.target.value })} />
                  </Form.Item>
                </Col>
                <Col span={7}>
                  <Form.Item label="收货电话">
                    <Input value={delivery.phone} onChange={(e) => setDelivery({ ...delivery, phone: e.target.value })} />
                  </Form.Item>
                </Col>
              </Row>
            </Form>
          </Card>
        </Col>
      </Row>

      <Card
        title="订购明细"
        extra={
          <Button onClick={() => setItems((prev) => [...prev, emptyItem()])}>添加一行</Button>
        }
      >
        <Table
          rowKey={(_, index) => String(index)}
          pagination={false}
          dataSource={items}
          columns={[
            { title: '序号', width: 50, render: (_, __, index) => index + 1 },
            {
              title: '产品名称',
              width: 220,
              render: (_, item, index) => (
                <Space direction="vertical" size={4} style={{ width: '100%' }}>
                  <Select
                    allowClear
                    showSearch
                    placeholder="从物料中选择（可选）"
                    value={item.productId}
                    optionFilterProp="label"
                    options={products.map((p) => ({ label: `${p.name}（${p.sku}）`, value: p.id }))}
                    onChange={(id) => {
                      const product = products.find((p) => p.id === id);
                      updateItem(index, {
                        productId: id,
                        productName: product?.name ?? item.productName,
                        specGrade: product?.spec ?? item.specGrade,
                        unit: product?.unit ?? item.unit,
                      });
                    }}
                    style={{ width: '100%' }}
                  />
                  <Input
                    placeholder="产品名称"
                    value={item.productName}
                    onChange={(e) => updateItem(index, { productName: e.target.value })}
                  />
                  {item.sourcePrNo && (
                    <Tag color="blue" style={{ alignSelf: 'flex-start' }}>
                      来源请购单 {item.sourcePrNo}
                      {item.maxQuantity ? ` · 剩余可订 ${formatQty(item.maxQuantity)}` : ''}
                    </Tag>
                  )}
                </Space>
              ),
            },
            {
              title: '规格型号/等级',
              width: 150,
              render: (_, item, index) => (
                <Input value={item.specGrade} onChange={(e) => updateItem(index, { specGrade: e.target.value })} />
              ),
            },
            {
              title: 'CAS号',
              width: 110,
              render: (_, item, index) => (
                <Input value={item.casNo} onChange={(e) => updateItem(index, { casNo: e.target.value })} />
              ),
            },
            {
              title: '包装',
              width: 130,
              render: (_, item, index) => (
                <Input
                  placeholder="如 220kg/drum"
                  value={item.packaging}
                  onChange={(e) => updateItem(index, { packaging: e.target.value })}
                />
              ),
            },
            {
              title: '数量',
              width: 140,
              render: (_, item, index) => (
                <Space direction="vertical" size={0} style={{ width: '100%' }}>
                  <Input
                    value={item.quantity}
                    onChange={(e) => updateItem(index, { quantity: e.target.value })}
                  />
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {packageConversion(item.packaging, item.quantity) ?? ''}
                  </Text>
                </Space>
              ),
            },
            {
              title: '单位',
              width: 110,
              render: (_, item, index) => (
                <CreatableSelect
                  typeCode="unit"
                  value={item.unit}
                  onChange={(v) => updateItem(index, { unit: v ?? 'kg' })}
                />
              ),
            },
            {
              title: '含税单价',
              width: 120,
              render: (_, item, index) => (
                <Input
                  value={item.unitPriceTaxIncluded}
                  onChange={(e) => updateItem(index, { unitPriceTaxIncluded: e.target.value })}
                />
              ),
            },
            {
              title: '含税金额',
              width: 130,
              align: 'right',
              render: (_, item) => {
                const amount = lineAmount(item);
                return amount ? formatMoney(amount) : '—';
              },
            },
            {
              title: '交货期',
              width: 150,
              render: (_, item, index) => (
                <Input
                  type="date"
                  value={item.lineDeliveryDate}
                  onChange={(e) => updateItem(index, { lineDeliveryDate: e.target.value })}
                />
              ),
            },
            {
              title: '操作',
              width: 110,
              render: (_, __, index) => (
                <Space>
                  <Button
                    size="small"
                    onClick={() => setItems((prev) => [...prev.slice(0, index + 1), { ...prev[index] }, ...prev.slice(index + 1)])}
                  >
                    复制
                  </Button>
                  <Button
                    size="small"
                    danger
                    onClick={() => setItems((prev) => prev.filter((_, i) => i !== index))}
                  >
                    删除
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Card title="合计与备注">
        <Row gutter={16}>
          <Col span={8}>
            <Form layout="vertical">
              <Form.Item label="人民币合计（含税）">
                <InputNumber
                  style={{ width: '100%' }}
                  value={Number(totalAmount)}
                  precision={2}
                  disabled
                  formatter={(v) => formatMoney(String(v ?? 0))}
                />
              </Form.Item>
              <Form.Item label="大写">
                <Input value={totalWords} disabled />
              </Form.Item>
              <Form.Item label="随货文件要求">
                <Checkbox.Group
                  options={QUALITY_DOCS_OPTIONS.map((v) => ({ label: v, value: v }))}
                  value={qualityDocs}
                  onChange={(values) => setQualityDocs(values as string[])}
                />
              </Form.Item>
            </Form>
          </Col>
          <Col span={16}>
            <Form layout="vertical">
              <Form.Item label="备注（模板自动生成，可增补一行自定义备注）">
                <div style={{ background: '#fafafa', padding: 12, borderRadius: 6 }}>
                  {remarksPreview.map((line, i) => (
                    <Paragraph key={i} style={{ marginBottom: 4 }}>
                      {i + 1}. {line}
                    </Paragraph>
                  ))}
                </div>
              </Form.Item>
              <Form.Item label="自定义备注">
                <Input
                  value={remarksCustom}
                  onChange={(e) => setRemarksCustom(e.target.value)}
                  placeholder="可选，追加到模板备注之后"
                />
              </Form.Item>
            </Form>
          </Col>
        </Row>
        <Divider />
        <Space>
          <Button loading={submitting} onClick={() => void submit('draft')}>
            保存草稿
          </Button>
          <Button type="primary" loading={submitting} onClick={() => void submit('submitted')}>
            提交订单
          </Button>
          <Button onClick={onCancel}>取消</Button>
        </Space>
      </Card>
    </Space>
  );
}

function PurchaseOrderDetailPage({
  user,
  id,
  onBack,
}: {
  user: SessionUser;
  id: string;
  onBack: () => void;
}) {
  const [order, setOrder] = useState<PurchaseOrder | null>(null);

  const reload = useCallback(() => {
    fetchPurchaseOrder(id)
      .then(setOrder)
      .catch((err) => void message.error(err instanceof Error ? err.message : '加载失败'));
  }, [id]);
  useEffect(reload, [reload]);

  if (!order) {
    return (
      <Card>
        <Button onClick={onBack}>返回列表</Button>
        <Paragraph style={{ marginTop: 16 }}>加载中…</Paragraph>
      </Card>
    );
  }

  const statusMeta = STATUS_LABELS[order.status] ?? { label: order.status, color: 'default' };
  const canSubmit = order.status === 'draft' && hasPerm(user, 'purchase:create');
  const canCancel =
    ['draft', 'submitted', 'confirmed'].includes(order.status) && hasPerm(user, 'purchase:cancel');

  const doSubmit = async () => {
    try {
      const updated = await submitPurchaseOrder(order.id);
      setOrder(updated);
      void message.success('订单已提交，请购数量已占用');
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '提交失败');
    }
  };

  const doCancel = () => {
    Modal.confirm({
      title: `取消采购订单 ${order.poNo}？`,
      content:
        order.status === 'draft'
          ? '草稿未占用请购数量，取消后不再显示为有效订单。'
          : '该订单已占用请购数量，取消后将自动释放回请购单。',
      okText: '确认取消订单',
      cancelText: '返回',
      onOk: async () => {
        try {
          const updated = await cancelPurchaseOrder(order.id);
          setOrder(updated);
          void message.success('订单已取消');
        } catch (err) {
          void message.error(err instanceof Error ? err.message : '取消失败');
        }
      },
    });
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card
        title={`采购订单 ${order.poNo}`}
        extra={
          <Space>
            <Tag color={statusMeta.color}>{statusMeta.label}</Tag>
            {canSubmit && (
              <Button type="primary" onClick={() => void doSubmit()}>
                提交订单
              </Button>
            )}
            {canCancel && (
              <Button danger onClick={doCancel}>
                取消订单
              </Button>
            )}
            <Button onClick={() => window.print()}>打印 / 打印预览</Button>
            <Button onClick={onBack}>返回列表</Button>
          </Space>
        }
      >
        <Descriptions column={3} size="small">
          <Descriptions.Item label="订单日期">{order.orderDate}</Descriptions.Item>
          <Descriptions.Item label="币种">{order.currency}</Descriptions.Item>
          <Descriptions.Item label="税率">{order.taxRate}%</Descriptions.Item>
          <Descriptions.Item label="交货方式">{order.incoterms ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="付款方式">{order.paymentTerms ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="预计交货期">{order.expectedDeliveryDate ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="供应商">{order.sellerCompanyName ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="收货仓库">{order.deliveryWarehouseName ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="合计（含税）">{formatMoney(order.totalAmount)}</Descriptions.Item>
          <Descriptions.Item label="来源">
            {order.sourceType === 'pr'
              ? '请购单'
              : `无请购单来源${order.noPrReason ? `（${order.noPrReason}）` : ''}`}
          </Descriptions.Item>
        </Descriptions>
        <Table
          style={{ marginTop: 16 }}
          rowKey="id"
          pagination={false}
          dataSource={order.items}
          columns={[
            { title: '序号', dataIndex: 'lineNo', width: 60 },
            { title: '产品名称', dataIndex: 'productName' },
            { title: '规格型号/等级', dataIndex: 'specGrade', render: (v: string | null) => v ?? '—' },
            { title: '包装', dataIndex: 'packaging', render: (v: string | null) => v ?? '—' },
            {
              title: '数量',
              dataIndex: 'quantity',
              align: 'right',
              render: (v: string, record) => (
                <span>
                  {formatQty(v)} {record.unit}
                  <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                    {packageConversion(record.packaging ?? undefined, v) ?? ''}
                  </Text>
                </span>
              ),
            },
            { title: '含税单价', dataIndex: 'unitPriceTaxIncluded', align: 'right', render: (v: string) => formatMoney(v) },
            { title: '含税金额', dataIndex: 'amountTaxIncluded', align: 'right', render: (v: string) => formatMoney(v) },
            { title: '交货期', dataIndex: 'lineDeliveryDate', render: (v: string | null) => v ?? '—' },
            { title: '来源请购单', dataIndex: 'sourcePrNo', render: (v: string | null) => v ?? '—' },
          ]}
        />
      </Card>

      <Card title="打印预览（A4 采购订单版式）">
        <PrintPreview order={order} />
      </Card>
    </Space>
  );
}

function PrintPreview({ order }: { order: PurchaseOrder }) {
  const remarks = buildRemarks(order);
  const displayDate = (value: string | null) =>
    value ? value.split('-').join('/') : '';
  return (
    <>
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #po-print-area, #po-print-area * { visibility: visible; }
          #po-print-area { position: absolute; left: 0; top: 0; width: 100%; }
        }
      `}</style>
      <div
        id="po-print-area"
        style={{
          background: '#fff',
          color: '#000',
          padding: 32,
          maxWidth: 820,
          margin: '0 auto',
          fontSize: 13,
          lineHeight: 1.6,
          border: '1px solid #d9d9d9',
        }}
      >
        <Title level={3} style={{ textAlign: 'center', margin: 0 }}>
          采购订单
        </Title>
        <Title level={4} style={{ textAlign: 'center', marginTop: 0 }}>
          PURCHASE ORDER
        </Title>
        <table style={{ width: '100%', borderCollapse: 'collapse' }} border={1} cellPadding={6}>
          <tbody>
            <tr>
              <td style={{ width: '18%' }}>采购订单编号 PO No.</td>
              <td style={{ width: '32%' }}>{order.poNo}</td>
              <td style={{ width: '18%' }}>订单日期 Date</td>
              <td>{order.orderDate}</td>
            </tr>
            <tr>
              <td>币种 Currency</td>
              <td>{order.currency}</td>
              <td>交货方式 Incoterms</td>
              <td>{order.incoterms ?? ''}</td>
            </tr>
            <tr>
              <td>付款方式 Payment</td>
              <td>{order.paymentTerms ?? ''}</td>
              <td>预计交货期 Delivery</td>
              <td>{displayDate(order.expectedDeliveryDate)}</td>
            </tr>
          </tbody>
        </table>

        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 12 }} border={1} cellPadding={6}>
          <thead>
            <tr>
              <th style={{ width: '50%' }}>买方信息 BUYER</th>
              <th>卖方信息 SELLER</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                公司名称 Company：{order.buyerCompanyName}
                <br />
                地址 Address：{order.buyerAddress ?? ''}
                <br />
                联系人 Contact：{order.buyerContactName ?? ''}
                <br />
                电话 / 邮箱 Tel/Email：{order.buyerContactPhone ?? ''}
                {order.buyerContactEmail ? ` / ${order.buyerContactEmail}` : ''}
              </td>
              <td>
                公司名称 Company：{order.sellerCompanyName ?? ''}
                <br />
                地址 Address：{order.sellerAddress ?? ''}
                <br />
                联系人 Contact：{order.sellerContactName ?? ''}
                <br />
                电话 / 邮箱 Tel/Email：{order.sellerContactPhone ?? ''}
                {order.sellerContactEmail ? ` / ${order.sellerContactEmail}` : ''}
              </td>
            </tr>
          </tbody>
        </table>

        <Paragraph strong style={{ marginTop: 16, marginBottom: 4 }}>
          订购明细 Order Details
        </Paragraph>
        <table style={{ width: '100%', borderCollapse: 'collapse' }} border={1} cellPadding={6}>
          <thead>
            <tr>
              <th>序号</th>
              <th>产品名称 Product Name</th>
              <th>规格型号/等级 Spec/Grade</th>
              <th>CAS号</th>
              <th>包装 Packaging</th>
              <th>数量 Qty</th>
              <th>单位 Unit</th>
              <th>含税单价 Unit Price</th>
              <th>含税金额 Amount</th>
              <th>交货期 Delivery</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.id}>
                <td>{item.lineNo}</td>
                <td>{item.productName}</td>
                <td>{item.specGrade ?? ''}</td>
                <td>{item.casNo ?? '-'}</td>
                <td>{item.packaging ?? ''}</td>
                <td style={{ textAlign: 'right' }}>{formatQty(item.quantity)}</td>
                <td>{item.unit}</td>
                <td style={{ textAlign: 'right' }}>{formatMoney(item.unitPriceTaxIncluded)}</td>
                <td style={{ textAlign: 'right' }}>{formatMoney(item.amountTaxIncluded)}</td>
                <td>{displayDate(item.lineDeliveryDate)}</td>
              </tr>
            ))}
            <tr>
              <td />
              <td>以下空白</td>
              <td colSpan={8} />
            </tr>
            <tr>
              <td colSpan={7} style={{ textAlign: 'right' }}>
                人民币合计 RMB Total Amount
              </td>
              <td colSpan={3} style={{ textAlign: 'right' }}>
                {formatMoney(order.totalAmount)}
              </td>
            </tr>
            <tr>
              <td colSpan={7} style={{ textAlign: 'right' }}>
                大写
              </td>
              <td colSpan={3} style={{ textAlign: 'right' }}>
                {order.totalAmountInWords}
              </td>
            </tr>
          </tbody>
        </table>

        <Paragraph strong style={{ marginTop: 16, marginBottom: 4 }}>
          备注 Remarks：
        </Paragraph>
        {remarks.map((line, i) => (
          <Paragraph key={i} style={{ marginBottom: 2 }}>
            {i + 1}. {line}
          </Paragraph>
        ))}

        <Paragraph strong style={{ marginTop: 16, marginBottom: 4 }}>
          通用条款 General Terms &amp; Conditions
        </Paragraph>
        {GENERAL_TERMS.map((line, i) => (
          <Paragraph key={i} style={{ marginBottom: 2 }}>
            {i + 1}. {line}
          </Paragraph>
        ))}

        <Row style={{ marginTop: 32 }} gutter={32}>
          <Col span={12}>
            <Paragraph strong>买方签章 Buyer Signature &amp; Stamp</Paragraph>
            <Paragraph>{order.buyerCompanyName}</Paragraph>
            <Paragraph>授权代表 Authorized Representative：</Paragraph>
            <Paragraph>日期 Date：</Paragraph>
          </Col>
          <Col span={12}>
            <Paragraph strong>卖方签章 Seller Signature &amp; Stamp</Paragraph>
            <Paragraph>{order.sellerCompanyName ?? ''}</Paragraph>
            <Paragraph>授权代表 Authorized Representative：</Paragraph>
            <Paragraph>日期 Date：</Paragraph>
          </Col>
        </Row>
        <Paragraph type="secondary" style={{ textAlign: 'center', marginTop: 24 }}>
          本订单经双方签字盖章后生效。本订单一式两份，买卖双方各执一份，具有同等法律效力。
        </Paragraph>
      </div>
    </>
  );
}
