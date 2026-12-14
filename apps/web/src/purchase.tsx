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
  Tag,
  Typography,
  message,
} from 'antd';
import { DownOutlined, UpOutlined } from '@ant-design/icons';
import type { CSSProperties, ReactNode } from 'react';
import {
  amountInWords,
  buildPoRemarks,
  GENERAL_TERMS,
  multiplyQuantityPrice,
  QUALITY_DOCS_OPTIONS,
  sumMoney,
  type AvailablePrLine,
  type CreatePurchaseOrderRequest,
  type PurchaseHistoryCombo,
  type PurchaseOrder,
  type PurchaseOrderListItem,
} from '@nexora/shared';
import {
  cancelPurchaseOrder,
  createPurchaseOrder,
  downloadPurchaseOrderPdf,
  fetchAllEnterpriseEntities,
  fetchAvailablePrLines,
  fetchPurchaseHistoryCombos,
  fetchPurchaseOrder,
  fetchPurchaseOrders,
  submitPurchaseOrder,
  type SessionUser,
} from './api';
import { ArchiveSelect, CreatableSelect } from './creatable-select';
import { MaterialPicker } from './material-picker';
import { DataTable, TableEditor } from './table-editor';
import { NxDateInput } from './date-input';

const { Text, Paragraph } = Typography;

// Kept for compatibility: the canonical copies now live in @nexora/shared
// (the API's PDF generator uses the same wording).
export { GENERAL_TERMS };
export const buildRemarks = buildPoRemarks;

export function hasPerm(user: SessionUser | null, code: string): boolean {
  return !!user && user.permissions.includes(code);
}

/**
 * CollapsibleCard (design 2026-12-10): a Card whose body can be folded away
 * from an arrow button in the header. Used for the seller/buyer blocks on
 * the PO create page so the long form can be compacted once filled in.
 * Expanded by default; folding only hides rendering — form state lives in
 * the parent and is never unmounted from its state (inputs unmount, values
 * stay in React state).
 */
function CollapsibleCard({
  title,
  style,
  children,
}: {
  title: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <Card
      title={title}
      style={style}
      extra={
        <Button
          type="text"
          size="small"
          aria-label={open ? `收起${title}` : `展开${title}`}
          icon={open ? <UpOutlined /> : <DownOutlined />}
          onClick={() => setOpen((v) => !v)}
        />
      }
    >
      {open && children}
    </Card>
  );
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
      <DataTable
        rowKey="id"
        loading={loading}
        dataSource={rows}
        columns={[
          {
            title: 'PO 编号',
            dataIndex: 'poNo',
            width: 150,
            render: (v: string, record) => <a onClick={() => onOpen(record.id)}>{v}</a>,
          },
          { title: '订单日期', dataIndex: 'orderDate', width: 110 },
          {
            title: '供应商',
            dataIndex: 'sellerCompanyName',
            width: 240,
            render: (v: string | null) => v ?? '—',
          },
          {
            title: '合计金额（含税）',
            dataIndex: 'totalAmount',
            width: 150,
            align: 'right',
            render: (v: string) => formatMoney(v),
          },
          {
            title: '预计交货期',
            dataIndex: 'expectedDeliveryDate',
            width: 120,
            render: (v: string | null) => v ?? '—',
          },
          {
            title: '状态',
            dataIndex: 'status',
            width: 100,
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
  /** Material master-data link (design 2026-12-14); status 'draft' shows 未启用. */
  materialId?: string;
  materialCode?: string;
  materialStatus?: string;
  productName: string;
  specGrade: string;
  casNo: string;
  packaging: string;
  quantity: string;
  unit: string;
  unitPriceTaxIncluded: string;
  lineDeliveryDate: string;
  /** Manufacturer of this line (trial version: PO-line attribute). */
  manufacturerId?: string;
  manufacturerName?: string;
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

  // Buyer letterhead (design 2026-12-11 #4): the card title names the
  // currently active （可用） enterprise entity, mirroring what the API
  // will snapshot as the buyer; falls back to the generic 企业抬头 label
  // when no entity is active (or the list cannot be loaded).
  const [activeEntityName, setActiveEntityName] = useState<string | null>(null);

  // Trial version: supplier × material × manufacturer history linkage —
  // selecting any one of the three offers the other two from past orders.
  const [historyCombos, setHistoryCombos] = useState<PurchaseHistoryCombo[]>([]);

  const [items, setItems] = useState<ItemDraft[]>([]);
  // TableEditor pattern (design 2026-12-06 §1): inputs live in the editor
  // area above the read-only items table; the draft is the editor's model.
  const [itemDraft, setItemDraft] = useState<ItemDraft>(emptyItem());
  const [editorKey, setEditorKey] = useState(0);
  const [remarksCustom, setRemarksCustom] = useState('');
  const [qualityDocs, setQualityDocs] = useState<string[]>(['COA', 'MSDS']);

  useEffect(() => {
    fetchAvailablePrLines().then(setAvailableLines).catch(() => undefined);
    fetchAllEnterpriseEntities()
      .then((d) => setActiveEntityName(d.list.find((e) => e.isActive)?.name ?? null))
      .catch(() => undefined);
  }, []);

  // Refresh history combos whenever any of the three linked dimensions in
  // the header / current editor row changes.
  const draftMaterialId = itemDraft.materialId;
  const draftManufacturerId = itemDraft.manufacturerId;
  useEffect(() => {
    if (!supplierId && !draftMaterialId && !draftManufacturerId) {
      setHistoryCombos([]);
      return;
    }
    let cancelled = false;
    fetchPurchaseHistoryCombos({
      supplierId,
      materialId: draftMaterialId,
      manufacturerId: draftManufacturerId,
    })
      .then((rows) => {
        if (!cancelled) setHistoryCombos(rows);
      })
      .catch(() => {
        if (!cancelled) setHistoryCombos([]);
      });
    return () => {
      cancelled = true;
    };
  }, [supplierId, draftMaterialId, draftManufacturerId]);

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
            materialId: line.materialId ?? existing?.materialId,
            materialCode: line.materialCode ?? existing?.materialCode,
            materialStatus: line.materialStatus ?? existing?.materialStatus,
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
    // The item list was rebuilt externally: reset the editor to 新增 mode.
    setItemDraft(emptyItem());
    setEditorKey((k) => k + 1);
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
          materialId: item.materialId,
          productName: item.productName,
          specGrade: item.specGrade || undefined,
          casNo: item.casNo || undefined,
          packaging: item.packaging || undefined,
          quantity: item.quantity || '0',
          unit: item.unit || 'kg',
          unitPriceTaxIncluded: item.unitPriceTaxIncluded || '0',
          lineDeliveryDate: item.lineDeliveryDate || expectedDeliveryDate || undefined,
          sourcePrItemId: item.sourcePrItemId,
          manufacturerId: item.manufacturerId,
          manufacturerName: item.manufacturerName || undefined,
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
          <div style={{ marginBottom: hasPrSource ? 0 : 12 }}>
            <DataTable
              size="small"
              rowKey="prItemId"
              pagination={false}
              dataSource={availableLines}
              rowSelection={{
                selectedRowKeys: selectedPrItemIds,
                onChange: (keys) => onPickPrLines(keys as string[]),
              }}
              columns={[
                { title: '请购单号', dataIndex: 'prNo', width: 140 },
                { title: '申请日期', dataIndex: 'requestDate', width: 110 },
                { title: '产品名称', dataIndex: 'productName', width: 180 },
                {
                  title: '规格型号/等级',
                  dataIndex: 'specGrade',
                  width: 140,
                  render: (v: string | null) => v ?? '—',
                },
                {
                  title: '制造工厂',
                  dataIndex: 'manufacturerName',
                  width: 150,
                  render: (v: string | null) => v ?? '—',
                },
                {
                  title: '请购 / 已订 / 剩余',
                  width: 210,
                  render: (_: unknown, line: AvailablePrLine) =>
                    `${formatQty(line.quantityRequested)} / ${formatQty(line.quantityOrdered)} / ${formatQty(line.quantityRemaining)} ${line.unit}`,
                },
                {
                  title: '需求日期',
                  dataIndex: 'needDate',
                  width: 110,
                  render: (v: string | null) => v ?? '—',
                },
              ]}
            />
          </div>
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
            <Col xs={24} sm={12} lg={6}>
              <Form.Item label="采购订单编号 PO No.">
                <Input value="保存后自动生成（FG-日期-序号）" disabled />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Form.Item label="订单日期" required>
                <NxDateInput value={orderDate} onChange={setOrderDate} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Form.Item label="币种">
                <CreatableSelect
                  typeCode="currency"
                  value={currency}
                  onChange={(v) => setCurrency(v ?? 'RMB')}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Form.Item label="税率 %（含税价）">
                <Input value={taxRate} onChange={(e) => setTaxRate(e.target.value)} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} lg={8}>
              <Form.Item label="交货方式 Incoterms">
                <CreatableSelect
                  typeCode="incoterms"
                  value={incoterms}
                  onChange={(v) => setIncoterms(v ?? '')}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} lg={8}>
              <Form.Item label="付款方式">
                <CreatableSelect
                  typeCode="payment_terms"
                  value={paymentTerms}
                  onChange={(v) => setPaymentTerms(v ?? '')}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} lg={8}>
              <Form.Item label="预计交货期">
                <NxDateInput value={expectedDeliveryDate} onChange={setExpectedDeliveryDate} />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Card>

      <Row gutter={16}>
        <Col xs={24} lg={12}>
          <CollapsibleCard title="卖方信息（供应商）">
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
                <Col xs={24} sm={12} lg={8}>
                  <Form.Item label="联系人">
                    <Input value={seller.contactName} onChange={(e) => setSeller({ ...seller, contactName: e.target.value })} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={8}>
                  <Form.Item label="电话">
                    <Input value={seller.phone} onChange={(e) => setSeller({ ...seller, phone: e.target.value })} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={8}>
                  <Form.Item label="邮箱">
                    <Input value={seller.email} onChange={(e) => setSeller({ ...seller, email: e.target.value })} />
                  </Form.Item>
                </Col>
              </Row>
            </Form>
          </CollapsibleCard>
        </Col>
        <Col xs={24} lg={12}>
          <CollapsibleCard
            title={activeEntityName ? `买方信息（${activeEntityName}）` : '买方信息（企业抬头）'}
            style={{ height: '100%' }}
          >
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
                <Col xs={24} sm={12} lg={10}>
                  <Form.Item label="收货公司">
                    <Input value={delivery.company} onChange={(e) => setDelivery({ ...delivery, company: e.target.value })} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={7}>
                  <Form.Item label="收货人">
                    <Input value={delivery.name} onChange={(e) => setDelivery({ ...delivery, name: e.target.value })} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={7}>
                  <Form.Item label="收货电话">
                    <Input value={delivery.phone} onChange={(e) => setDelivery({ ...delivery, phone: e.target.value })} />
                  </Form.Item>
                </Col>
              </Row>
            </Form>
          </CollapsibleCard>
        </Col>
      </Row>

      <Card title="订购明细">
        <TableEditor<ItemDraft>
          key={editorKey}
          title="明细行"
          rows={items}
          onRowsChange={setItems}
          draft={itemDraft}
          onDraftChange={setItemDraft}
          emptyDraft={emptyItem}
          validate={(d) => {
            const problems: string[] = [];
            if (!d.productName.trim()) problems.push('产品名称必填');
            if (!(Number(d.quantity) > 0)) problems.push('数量必须 > 0');
            if (d.unitPriceTaxIncluded && !(Number(d.unitPriceTaxIncluded) > 0)) {
              problems.push('含税单价必须 > 0');
            }
            if (d.sourcePrItemId && d.maxQuantity && Number(d.quantity) > Number(d.maxQuantity)) {
              problems.push(
                `数量 ${d.quantity} 超过请购单 ${d.sourcePrNo} 剩余可订量 ${d.maxQuantity}`,
              );
            }
            return problems;
          }}
          summarize={(row) =>
            `${row.productName || '（未命名产品）'} × ${row.quantity || '0'} ${row.unit}` +
            (row.unitPriceTaxIncluded ? `，含税单价 ${row.unitPriceTaxIncluded}` : '')
          }
          renderEditor={(d, patch) => (
            <Form layout="vertical">
              <Row gutter={12}>
                <Col xs={24} sm={12} lg={8}>
                  <Form.Item
                    label={
                      <>
                        物料（只列启用物料，可选）
                        {d.materialStatus === 'draft' && (
                          <Tag color="orange" style={{ marginLeft: 8 }}>未启用</Tag>
                        )}
                        {d.materialCode && (
                          <Text type="secondary" style={{ marginLeft: 8 }}>{d.materialCode}</Text>
                        )}
                      </>
                    }
                  >
                    <MaterialPicker
                      value={d.materialId}
                      onPick={(material) =>
                        patch({
                          materialId: material?.id,
                          materialCode: material?.materialCode,
                          materialStatus: material?.status,
                          productName: material?.materialName ?? d.productName,
                          specGrade: material?.specModel ?? d.specGrade,
                          unit: material?.procurementUnit ?? material?.baseUnit ?? d.unit,
                        })
                      }
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={8}>
                  <Form.Item label="历史购买组合（选供应商/物料/制造工厂任一项后带出）">
                    <Select
                      allowClear
                      placeholder={
                        historyCombos.length > 0
                          ? '从历史组合中选择，自动带出另外两项'
                          : '暂无匹配的历史组合'
                      }
                      style={{ width: '100%' }}
                      options={historyCombos.map((c, idx) => ({
                        value: String(idx),
                        label: `${c.supplierName ?? '—'} · ${c.materialName} · ${c.manufacturerName ?? '—'}（${c.orderCount} 单）`,
                      }))}
                      onChange={(v) => {
                        if (v === undefined) return;
                        const combo = historyCombos[Number(v)];
                        if (!combo) return;
                        patch({
                          materialId: combo.materialId ?? undefined,
                          materialCode: combo.materialCode ?? undefined,
                          productName: combo.materialName,
                          manufacturerId: combo.manufacturerId ?? undefined,
                          manufacturerName: combo.manufacturerName ?? '',
                        });
                        if (combo.supplierId && combo.supplierId !== supplierId) {
                          setSupplierId(combo.supplierId);
                          setSeller((prev) => ({
                            ...prev,
                            name: combo.supplierName ?? prev.name,
                          }));
                        }
                      }}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={8}>
                  <Form.Item label="制造工厂（可下拉新建）">
                    <ArchiveSelect
                      kind="manufacturer"
                      value={d.manufacturerId}
                      placeholder="选择或快速建档"
                      style={{ width: '100%' }}
                      onChange={(id, record) =>
                        patch({ manufacturerId: id, manufacturerName: record?.name ?? '' })
                      }
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={8}>
                  <Form.Item label="产品名称" required>
                    <Input
                      placeholder="产品名称"
                      value={d.productName}
                      onChange={(e) => patch({ productName: e.target.value })}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={8}>
                  <Form.Item label="规格型号/等级">
                    <Input value={d.specGrade} onChange={(e) => patch({ specGrade: e.target.value })} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="CAS号">
                    <Input value={d.casNo} onChange={(e) => patch({ casNo: e.target.value })} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="包装">
                    <Input
                      placeholder="如 220kg/drum"
                      value={d.packaging}
                      onChange={(e) => patch({ packaging: e.target.value })}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="数量" required>
                    <Input value={d.quantity} onChange={(e) => patch({ quantity: e.target.value })} />
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {packageConversion(d.packaging, d.quantity) ?? ''}
                    </Text>
                  </Form.Item>
                </Col>
                <Col xs={24} sm={6} lg={4}>
                  <Form.Item label="单位">
                    <CreatableSelect
                      typeCode="unit"
                      value={d.unit}
                      onChange={(v) => patch({ unit: v ?? 'kg' })}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="含税单价">
                    <Input
                      value={d.unitPriceTaxIncluded}
                      onChange={(e) => patch({ unitPriceTaxIncluded: e.target.value })}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="含税金额（自动）">
                    <Input value={lineAmount(d) ? formatMoney(lineAmount(d) as string) : '—'} disabled />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="交货期">
                    <NxDateInput value={d.lineDeliveryDate} onChange={(v) => patch({ lineDeliveryDate: v })} />
                  </Form.Item>
                </Col>
                {d.sourcePrNo && (
                  <Col xs={24} sm={12} lg={9}>
                    <Form.Item label="来源">
                      <Tag color="blue">
                        来源请购单 {d.sourcePrNo}
                        {d.maxQuantity ? ` · 剩余可订 ${formatQty(d.maxQuantity)}` : ''}
                      </Tag>
                    </Form.Item>
                  </Col>
                )}
              </Row>
            </Form>
          )}
          columns={[
            { title: '序号', width: 72, ellipsis: false, render: (_, __, index) => index + 1 },
            {
              title: '产品名称',
              width: 200,
              ellipsis: false,
              render: (_, item) => (
                <Space direction="vertical" size={2}>
                  <span>{item.productName || '—'}</span>
                  {item.materialCode && (
                    <span>
                      <Tag>{item.materialCode}</Tag>
                      {item.materialStatus === 'draft' && <Tag color="orange">未启用</Tag>}
                    </span>
                  )}
                  {item.sourcePrNo && (
                    <Tag color="blue">
                      来源请购单 {item.sourcePrNo}
                      {item.maxQuantity ? ` · 剩余可订 ${formatQty(item.maxQuantity)}` : ''}
                    </Tag>
                  )}
                </Space>
              ),
            },
            { title: '规格型号/等级', width: 140, render: (_, item) => item.specGrade || '—' },
            { title: 'CAS号', width: 120, ellipsis: false, render: (_, item) => item.casNo || '—' },
            { title: '包装', width: 120, render: (_, item) => item.packaging || '—' },
            {
              title: '数量',
              width: 120,
              align: 'right',
              ellipsis: false,
              render: (_, item) => (
                <span>
                  {item.quantity ? formatQty(item.quantity) : '—'}
                  <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                    {packageConversion(item.packaging, item.quantity) ?? ''}
                  </Text>
                </span>
              ),
            },
            { title: '单位', width: 70, render: (_, item) => item.unit },
            {
              title: '含税单价',
              width: 110,
              align: 'right',
              render: (_, item) =>
                item.unitPriceTaxIncluded ? formatMoney(item.unitPriceTaxIncluded) : '—',
            },
            {
              title: '含税金额',
              width: 120,
              align: 'right',
              render: (_, item) => {
                const amount = lineAmount(item);
                return amount ? formatMoney(amount) : '—';
              },
            },
            { title: '交货期', width: 110, render: (_, item) => item.lineDeliveryDate || '—' },
          ]}
        />
      </Card>

      <Card title="合计与备注">
        <Row gutter={16}>
          <Col xs={24} sm={12} lg={8}>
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
          <Col xs={24} sm={24} lg={16}>
            <Form layout="vertical">
              <Form.Item label="备注（模板自动生成，可增补一行自定义备注）">
                <div style={{ background: 'var(--nx-surface-muted)', padding: 12, borderRadius: 12 }}>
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
            <Button
              onClick={() =>
                void downloadPurchaseOrderPdf(order.id, order.poNo).catch((err) =>
                  message.error(err instanceof Error ? err.message : '下载失败'),
                )
              }
            >
              下载 PDF
            </Button>
            <Button onClick={onBack}>返回列表</Button>
          </Space>
        }
      >
        <Descriptions column={{ xs: 1, sm: 2, lg: 3 }} size="small">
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
        <div style={{ marginTop: 16 }}>
          <DataTable
            rowKey="id"
            pagination={false}
            dataSource={order.items}
            columns={[
              { title: '序号', dataIndex: 'lineNo', width: 72, ellipsis: false },
              {
                title: '产品名称',
                dataIndex: 'productName',
                width: 200,
                ellipsis: false,
                render: (v: string, record) => (
                  <Space direction="vertical" size={2}>
                    <span>{v}</span>
                    {record.materialCode && (
                      <span>
                        <Tag>{record.materialCode}</Tag>
                        {record.materialStatus === 'draft' && <Tag color="orange">未启用</Tag>}
                      </span>
                    )}
                  </Space>
                ),
              },
              {
                title: '规格型号/等级',
                dataIndex: 'specGrade',
                width: 140,
                render: (v: string | null) => v ?? '—',
              },
              {
                title: '包装',
                dataIndex: 'packaging',
                width: 110,
                render: (v: string | null) => v ?? '—',
              },
              {
                title: '数量',
                dataIndex: 'quantity',
                width: 120,
                align: 'right',
                ellipsis: false,
                render: (v: string, record) => (
                  <span>
                    {formatQty(v)} {record.unit}
                    <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                      {packageConversion(record.packaging ?? undefined, v) ?? ''}
                    </Text>
                  </span>
                ),
              },
              {
                title: '含税单价',
                dataIndex: 'unitPriceTaxIncluded',
                width: 110,
                align: 'right',
                render: (v: string) => formatMoney(v),
              },
              {
                title: '含税金额',
                dataIndex: 'amountTaxIncluded',
                width: 120,
                align: 'right',
                render: (v: string) => formatMoney(v),
              },
              {
                title: '交货期',
                dataIndex: 'lineDeliveryDate',
                width: 110,
                render: (v: string | null) => v ?? '—',
              },
              {
                title: '来源请购单',
                dataIndex: 'sourcePrNo',
                width: 150,
                render: (v: string | null) => v ?? '—',
              },
            ]}
          />
        </div>
      </Card>
    </Space>
  );
}

