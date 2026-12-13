import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Card,
  Col,
  Descriptions,
  Form,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import type {
  PurchaseRequisition,
  PurchaseRequisitionListItem,
} from '@nexora/shared';
import {
  approvePurchaseRequisition,
  closePrRemaining,
  createPurchaseRequisition,
  downloadPurchaseRequisitionPdf,
  fetchPurchaseRequisition,
  fetchPurchaseRequisitions,
  submitPurchaseRequisition,
  type SessionUser,
} from './api';
import { ArchiveSelect, CreatableSelect } from './creatable-select';
import { MaterialPicker } from './material-picker';
import { DataTable, TableEditor } from './table-editor';
import { NxDateInput } from './date-input';
import { hasPerm } from './purchase';

const { Paragraph, Text } = Typography;

export const PR_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  draft: { label: '草稿', color: 'default' },
  pending: { label: '待审核', color: 'orange' },
  approved: { label: '已通过', color: 'green' },
  rejected: { label: '已驳回', color: 'red' },
  returned: { label: '退回修改', color: 'volcano' },
  cancelled: { label: '已取消', color: 'default' },
};

export const PR_LINE_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  not_ordered: { label: '未采购', color: 'default' },
  partially_ordered: { label: '部分采购', color: 'orange' },
  fully_ordered: { label: '已全部采购', color: 'green' },
  closed: { label: '已关闭', color: 'red' },
};

function formatQty(value: string): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return value;
  return num.toLocaleString('zh-CN', { maximumFractionDigits: 4 });
}

function todayString(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
}

type View = { kind: 'list' } | { kind: 'create' } | { kind: 'detail'; id: string };

export function PurchaseRequisitionsPage({ user }: { user: SessionUser }) {
  const [view, setView] = useState<View>({ kind: 'list' });
  if (view.kind === 'create') {
    return (
      <PurchaseRequisitionCreatePage
        onDone={(pr) => setView({ kind: 'detail', id: pr.id })}
        onCancel={() => setView({ kind: 'list' })}
      />
    );
  }
  if (view.kind === 'detail') {
    return (
      <PurchaseRequisitionDetailPage
        user={user}
        id={view.id}
        onBack={() => setView({ kind: 'list' })}
      />
    );
  }
  return (
    <PurchaseRequisitionListPage
      user={user}
      onCreate={() => setView({ kind: 'create' })}
      onOpen={(id) => setView({ kind: 'detail', id })}
    />
  );
}

function PurchaseRequisitionListPage({
  user,
  onCreate,
  onOpen,
}: {
  user: SessionUser;
  onCreate: () => void;
  onOpen: (id: string) => void;
}) {
  const [rows, setRows] = useState<PurchaseRequisitionListItem[]>([]);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchPurchaseRequisitions();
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
      title="请购单"
      extra={
        hasPerm(user, 'purchase_requisition:create') ? (
          <Button type="primary" onClick={onCreate}>
            新建请购单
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
            title: '请购单号',
            dataIndex: 'prNo',
            width: 140,
            render: (v: string, record) => <a onClick={() => onOpen(record.id)}>{v}</a>,
          },
          { title: '申请日期', dataIndex: 'requestDate', width: 110 },
          {
            title: '申请人',
            dataIndex: 'requesterName',
            width: 120,
            render: (v: string | null) => v ?? '—',
          },
          {
            title: '部门',
            dataIndex: 'department',
            width: 120,
            render: (v: string | null) => v ?? '—',
          },
          {
            title: '请购事由',
            dataIndex: 'purpose',
            width: 240,
            render: (v: string | null) => v ?? '—',
          },
          {
            title: '期望到货',
            dataIndex: 'expectedDate',
            width: 110,
            render: (v: string | null) => v ?? '—',
          },
          {
            title: '状态',
            dataIndex: 'status',
            width: 100,
            render: (v: string) => {
              const meta = PR_STATUS_LABELS[v] ?? { label: v, color: 'default' };
              return <Tag color={meta.color}>{meta.label}</Tag>;
            },
          },
        ]}
      />
    </Card>
  );
}

interface PrItemDraft {
  productId?: string;
  /** Material master-data link (design 2026-12-14); status 'draft' shows 未启用. */
  materialId?: string;
  materialCode?: string;
  materialStatus?: string;
  productName: string;
  specGrade: string;
  manufacturerId?: string;
  manufacturerName: string;
  quantity: string;
  unit: string;
  estimatedUnitPrice: string;
  suggestedSupplierId?: string;
  suggestedSupplierName: string;
  needDate: string;
  remarks: string;
}

const emptyPrItem = (): PrItemDraft => ({
  productName: '',
  specGrade: '',
  manufacturerName: '',
  quantity: '',
  unit: 'kg',
  estimatedUnitPrice: '',
  suggestedSupplierName: '',
  needDate: '',
  remarks: '',
});

function PurchaseRequisitionCreatePage({
  onDone,
  onCancel,
}: {
  onDone: (pr: PurchaseRequisition) => void;
  onCancel: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [department, setDepartment] = useState('');
  const [requestDate, setRequestDate] = useState(todayString());
  const [expectedDate, setExpectedDate] = useState('');
  const [purpose, setPurpose] = useState('');
  const [items, setItems] = useState<PrItemDraft[]>([]);
  // TableEditor pattern (design 2026-12-06 §1): editor above, table below.
  const [itemDraft, setItemDraft] = useState<PrItemDraft>(emptyPrItem());

  const submit = async (status: 'draft' | 'pending') => {
    if (status === 'pending') {
      const problems: string[] = [];
      if (items.length === 0) problems.push('至少需要 1 行明细');
      items.forEach((item, i) => {
        if (!item.productName.trim()) problems.push(`第 ${i + 1} 行：产品名称必填`);
        if (!(Number(item.quantity) > 0)) problems.push(`第 ${i + 1} 行：请购数量必须 > 0`);
      });
      if (problems.length > 0) {
        void message.error(problems.join('；'));
        return;
      }
    }
    setSubmitting(true);
    try {
      const pr = await createPurchaseRequisition({
        status,
        department: department || undefined,
        requestDate,
        expectedDate: expectedDate || undefined,
        purpose: purpose || undefined,
        items: items
          .filter((item) => item.productName || item.quantity)
          .map((item) => ({
            productId: item.productId,
            materialId: item.materialId,
            productName: item.productName,
            specGrade: item.specGrade || undefined,
            manufacturerId: item.manufacturerId,
            manufacturerName: item.manufacturerName || undefined,
            quantity: item.quantity || '0',
            unit: item.unit || 'kg',
            estimatedUnitPrice: item.estimatedUnitPrice || undefined,
            suggestedSupplierId: item.suggestedSupplierId,
            needDate: item.needDate || expectedDate || undefined,
            remarks: item.remarks || undefined,
          })),
      });
      void message.success(
        status === 'draft' ? `草稿已保存：${pr.prNo}` : `请购单已提交审核：${pr.prNo}`,
      );
      onDone(pr);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card title="新建请购单">
        <Form layout="vertical">
          <Row gutter={16}>
            <Col xs={24} sm={12} lg={6}>
              <Form.Item label="请购单号">
                <Input value="保存后自动生成（PR-日期-序号）" disabled />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Form.Item label="申请日期" required>
                <NxDateInput value={requestDate} onChange={setRequestDate} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Form.Item label="申请部门">
                <Input value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="如 生产部 / 采购部" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Form.Item label="期望到货日期">
                <NxDateInput value={expectedDate} onChange={setExpectedDate} />
              </Form.Item>
            </Col>
            <Col xs={24}>
              <Form.Item label="请购事由 / 用途">
                <Input value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="如 12 月 PP 生产备料" />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Card>

      <Card title="请购明细">
        <TableEditor<PrItemDraft>
          title="明细行"
          rows={items}
          onRowsChange={setItems}
          draft={itemDraft}
          onDraftChange={setItemDraft}
          emptyDraft={emptyPrItem}
          validate={(d) => {
            const problems: string[] = [];
            if (!d.productName.trim()) problems.push('产品名称必填');
            if (!(Number(d.quantity) > 0)) problems.push('请购数量必须 > 0');
            if (d.estimatedUnitPrice && !(Number(d.estimatedUnitPrice) > 0)) {
              problems.push('预估单价必须 > 0');
            }
            return problems;
          }}
          summarize={(row) =>
            `${row.productName || '（未命名产品）'} × ${row.quantity || '0'} ${row.unit}`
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
                          manufacturerId: material?.manufacturerId ?? d.manufacturerId,
                          manufacturerName: material?.manufacturerName ?? d.manufacturerName,
                        })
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
                  <Form.Item label="制造工厂">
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
                <Col xs={24} sm={6} lg={4}>
                  <Form.Item label="请购数量" required>
                    <Input value={d.quantity} onChange={(e) => patch({ quantity: e.target.value })} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={6} lg={4}>
                  <Form.Item label="单位">
                    <CreatableSelect
                      typeCode="unit"
                      value={d.unit}
                      style={{ width: '100%' }}
                      onChange={(v) => patch({ unit: v ?? 'kg' })}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={6} lg={4}>
                  <Form.Item label="预估单价">
                    <Input
                      value={d.estimatedUnitPrice}
                      onChange={(e) => patch({ estimatedUnitPrice: e.target.value })}
                      placeholder="可空"
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={6}>
                  <Form.Item label="需求日期">
                    <NxDateInput value={d.needDate} onChange={(v) => patch({ needDate: v })} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} lg={8}>
                  <Form.Item label="建议供应商">
                    <ArchiveSelect
                      kind="supplier"
                      value={d.suggestedSupplierId}
                      placeholder="可选"
                      style={{ width: '100%' }}
                      onChange={(id, record) =>
                        patch({ suggestedSupplierId: id, suggestedSupplierName: record?.name ?? '' })
                      }
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={24} lg={16}>
                  <Form.Item label="备注">
                    <Input value={d.remarks} onChange={(e) => patch({ remarks: e.target.value })} />
                  </Form.Item>
                </Col>
              </Row>
            </Form>
          )}
          columns={[
            { title: '序号', width: 72, ellipsis: false, render: (_, __, index) => index + 1 },
            {
              title: '产品名称',
              width: 210,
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
                </Space>
              ),
            },
            { title: '规格型号/等级', width: 140, render: (_, item) => item.specGrade || '—' },
            { title: '制造工厂', width: 160, render: (_, item) => item.manufacturerName || '—' },
            {
              title: '请购数量',
              width: 110,
              align: 'right',
              render: (_, item) => (item.quantity ? formatQty(item.quantity) : '—'),
            },
            { title: '单位', width: 70, render: (_, item) => item.unit },
            {
              title: '预估单价',
              width: 110,
              align: 'right',
              render: (_, item) => item.estimatedUnitPrice || '—',
            },
            {
              title: '建议供应商',
              width: 170,
              render: (_, item) => item.suggestedSupplierName || '—',
            },
            { title: '需求日期', width: 110, render: (_, item) => item.needDate || '—' },
            { title: '备注', width: 160, render: (_, item) => item.remarks || '—' },
          ]}
        />
        <Space style={{ marginTop: 16 }}>
          <Button loading={submitting} onClick={() => void submit('draft')}>
            保存草稿
          </Button>
          <Button type="primary" loading={submitting} onClick={() => void submit('pending')}>
            提交审核
          </Button>
          <Button onClick={onCancel}>取消</Button>
        </Space>
      </Card>
    </Space>
  );
}

function PurchaseRequisitionDetailPage({
  user,
  id,
  onBack,
}: {
  user: SessionUser;
  id: string;
  onBack: () => void;
}) {
  const [pr, setPr] = useState<PurchaseRequisition | null>(null);
  const [decision, setDecision] = useState<'approved' | 'rejected' | 'returned' | null>(null);
  const [comment, setComment] = useState('');

  const reload = useCallback(() => {
    fetchPurchaseRequisition(id)
      .then(setPr)
      .catch((err) => void message.error(err instanceof Error ? err.message : '加载失败'));
  }, [id]);
  useEffect(reload, [reload]);

  if (!pr) {
    return (
      <Card>
        <Button onClick={onBack}>返回列表</Button>
        <Paragraph style={{ marginTop: 16 }}>加载中…</Paragraph>
      </Card>
    );
  }

  const statusMeta = PR_STATUS_LABELS[pr.status] ?? { label: pr.status, color: 'default' };
  const canApprove = pr.status === 'pending' && hasPerm(user, 'purchase_requisition:approve');
  const canSubmit =
    (pr.status === 'draft' || pr.status === 'returned') &&
    hasPerm(user, 'purchase_requisition:submit');

  const doSubmit = async () => {
    try {
      const updated = await submitPurchaseRequisition(pr.id);
      setPr(updated);
      void message.success('已提交审核');
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '提交失败');
    }
  };

  const doDecision = async () => {
    if (!decision) return;
    try {
      const updated = await approvePurchaseRequisition(pr.id, {
        decision,
        comment: comment || undefined,
      });
      setPr(updated);
      setDecision(null);
      setComment('');
      void message.success('审核已保存');
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '审核失败');
    }
  };

  const doCloseRemaining = async (itemId: string) => {
    try {
      const updated = await closePrRemaining(pr.id, itemId);
      setPr(updated);
      void message.success('该行剩余量已关闭');
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '关闭失败');
    }
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card
        title={`请购单 ${pr.prNo}`}
        extra={
          <Space>
            <Tag color={statusMeta.color}>{statusMeta.label}</Tag>
            {canSubmit && (
              <Button type="primary" onClick={() => void doSubmit()}>
                提交审核
              </Button>
            )}
            {canApprove && (
              <>
                <Button type="primary" onClick={() => setDecision('approved')}>
                  通过
                </Button>
                <Button danger onClick={() => setDecision('rejected')}>
                  驳回
                </Button>
                <Button onClick={() => setDecision('returned')}>退回修改</Button>
              </>
            )}
            <Button
              onClick={() =>
                void downloadPurchaseRequisitionPdf(pr.id, pr.prNo).catch((err) =>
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
          <Descriptions.Item label="申请日期">{pr.requestDate}</Descriptions.Item>
          <Descriptions.Item label="申请人">{pr.requesterName ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="部门">{pr.department ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="期望到货">{pr.expectedDate ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="请购事由">{pr.purpose ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="审核人">{pr.approverName ?? '—'}</Descriptions.Item>
          {pr.approvalComment && (
            <Descriptions.Item label="审核意见">{pr.approvalComment}</Descriptions.Item>
          )}
        </Descriptions>
        <div style={{ marginTop: 16 }}>
          <DataTable
            rowKey="id"
            pagination={false}
            dataSource={pr.items}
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
                title: '制造工厂',
                dataIndex: 'manufacturerName',
                width: 150,
                render: (v: string | null) => v ?? '—',
              },
              {
                title: '请购数量',
                width: 110,
                align: 'right',
                render: (_: unknown, r) => `${formatQty(r.quantityRequested)} ${r.unit}`,
              },
              {
                title: '已订数量',
                dataIndex: 'quantityOrdered',
                width: 100,
                align: 'right',
                render: (v: string) => formatQty(v),
              },
              {
                title: '剩余可订',
                dataIndex: 'quantityRemaining',
                width: 100,
                align: 'right',
                render: (v: string) => formatQty(v),
              },
              {
                title: '行状态',
                dataIndex: 'lineStatus',
                width: 110,
                render: (v: string) => {
                  const meta = PR_LINE_STATUS_LABELS[v] ?? { label: v, color: 'default' };
                  return <Tag color={meta.color}>{meta.label}</Tag>;
                },
              },
              {
                title: '被采购订单引用',
                width: 210,
                ellipsis: false,
                render: (_: unknown, r) =>
                  r.linkedOrders.length === 0 ? (
                    '—'
                  ) : (
                    <Space direction="vertical" size={0}>
                      {r.linkedOrders.map((o) => (
                        <Text key={o.poId} style={{ fontSize: 12 }}>
                          {o.poNo}（{formatQty(o.quantity)}，{o.poStatus}）
                        </Text>
                      ))}
                    </Space>
                  ),
              },
              {
                title: '操作',
                width: 110,
                ellipsis: false,
                render: (_: unknown, r) =>
                  pr.status === 'approved' &&
                  r.lineStatus !== 'closed' &&
                  r.lineStatus !== 'fully_ordered' &&
                  hasPerm(user, 'purchase_requisition:approve') ? (
                    <Button size="small" onClick={() => void doCloseRemaining(r.id)}>
                      关闭剩余量
                    </Button>
                  ) : null,
              },
            ]}
          />
        </div>
      </Card>

      <Modal
        title={
          decision === 'approved'
            ? '审核通过'
            : decision === 'rejected'
              ? '驳回请购单'
              : '退回修改'
        }
        open={decision !== null}
        onCancel={() => setDecision(null)}
        onOk={() => void doDecision()}
      >
        <Form layout="vertical">
          <Form.Item label="审核意见（可选）">
            <Input.TextArea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="如：按计划采购 / 数量过大驳回 / 请补充规格后重新提交"
            />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
