import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Card,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  message,
} from 'antd';
import {
  approveInspectionOrder,
  approveRetest,
  createCoa,
  createInspectionOrder,
  createInspectionStandard,
  downloadCoaPdf,
  fetchCoas,
  fetchInspectionOrders,
  fetchInspectionStandards,
  fetchLots,
  fetchMaterials,
  fetchNcrs,
  fetchRetests,
  freezeExpiredLots,
  submitInspectionResults,
  type InspectionOrderView,
  type InspectionStandardView,
  type LotView,
} from './api';
import type { Material } from '@nexora/shared';

export function QualityPage() {
  const [standards, setStandards] = useState<InspectionStandardView[]>([]);
  const [orders, setOrders] = useState<InspectionOrderView[]>([]);
  const [ncrs, setNcrs] = useState<Array<Record<string, unknown>>>([]);
  const [retests, setRetests] = useState<Array<Record<string, unknown>>>([]);
  const [coas, setCoas] = useState<Array<Record<string, unknown>>>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [lots, setLots] = useState<LotView[]>([]);
  const [stdOpen, setStdOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);
  const [resultTarget, setResultTarget] = useState<InspectionOrderView | null>(null);
  const [stdForm] = Form.useForm();
  const [orderForm] = Form.useForm();
  const [resultForm] = Form.useForm();

  const reload = useCallback(async () => {
    const [st, o, n, r, c, m, l] = await Promise.all([
      fetchInspectionStandards().catch(() => []),
      fetchInspectionOrders().catch(() => []),
      fetchNcrs().catch(() => []),
      fetchRetests().catch(() => []),
      fetchCoas().catch(() => []),
      fetchMaterials({}).catch(() => null),
      fetchLots('').catch(() => null),
    ]);
    setStandards(st);
    setOrders(o);
    setNcrs(n);
    setRetests(r);
    setCoas(c);
    if (m) setMaterials(m.list);
    if (l) setLots(l.list);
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
  const lotOptions = lots.map((l) => ({
    value: l.id,
    label: `${l.lotNo}（${l.qcStatus}）`,
  }));

  return (
    <Card title="质量管理">
      <Tabs
        items={[
          {
            key: 'orders',
            label: '检验单',
            children: (
              <>
                <Space style={{ marginBottom: 12 }}>
                  <Button type="primary" onClick={() => setOrderOpen(true)}>
                    新建检验单
                  </Button>
                  <Button
                    onClick={() =>
                      void run(async () => {
                        const r = await freezeExpiredLots();
                        message.info(`本次冻结过期批次 ${r.frozen} 个`);
                      }, '过期冻结完成')
                    }
                  >
                    冻结过期批次
                  </Button>
                </Space>
                <Table<InspectionOrderView>
                  rowKey="id"
                  size="small"
                  dataSource={orders}
                  scroll={{ x: 1000 }}
                  expandable={{
                    expandedRowRender: (o) => (
                      <Table
                        rowKey="id"
                        size="small"
                        pagination={false}
                        dataSource={o.results}
                        columns={[
                          { title: '项目', dataIndex: 'itemName' },
                          { title: '实测', dataIndex: 'measuredValue' },
                          { title: '下限', dataIndex: 'specMin' },
                          { title: '上限', dataIndex: 'specMax' },
                          { title: '单位', dataIndex: 'unit' },
                          {
                            title: '判定',
                            dataIndex: 'result',
                            render: (r: string) =>
                              r ? (
                                <Tag color={r === 'pass' ? 'green' : 'red'}>{r}</Tag>
                              ) : (
                                '-'
                              ),
                          },
                        ]}
                      />
                    ),
                  }}
                  columns={[
                    { title: '检验单号', dataIndex: 'inspNo', width: 170 },
                    { title: '类型', dataIndex: 'inspectionType', width: 90 },
                    { title: '物料', dataIndex: 'materialCode', width: 120 },
                    { title: '批次', dataIndex: 'lotNo', width: 180 },
                    {
                      title: '结论',
                      dataIndex: 'conclusion',
                      width: 100,
                      render: (c: string) =>
                        c ? (
                          <Tag
                            color={
                              c === 'passed'
                                ? 'green'
                                : c === 'concession'
                                  ? 'orange'
                                  : 'red'
                            }
                          >
                            {c}
                          </Tag>
                        ) : (
                          '-'
                        ),
                    },
                    { title: '状态', dataIndex: 'status', width: 100 },
                    {
                      title: '操作',
                      width: 200,
                      render: (_, o) => (
                        <Space>
                          <Button
                            size="small"
                            disabled={['approved', 'closed'].includes(o.status)}
                            onClick={() => setResultTarget(o)}
                          >
                            录入结果
                          </Button>
                          <Button
                            size="small"
                            type="primary"
                            disabled={o.status !== 'submitted'}
                            onClick={() =>
                              void run(
                                () => approveInspectionOrder(o.id),
                                '审批完成，结论已回写批次',
                              )
                            }
                          >
                            审批
                          </Button>
                        </Space>
                      ),
                    },
                  ]}
                />
              </>
            ),
          },
          {
            key: 'standards',
            label: '检验标准',
            children: (
              <>
                <Space style={{ marginBottom: 12 }}>
                  <Button type="primary" onClick={() => setStdOpen(true)}>
                    新建标准
                  </Button>
                </Space>
                <Table<InspectionStandardView>
                  rowKey="id"
                  size="small"
                  dataSource={standards}
                  scroll={{ x: 800 }}
                  columns={[
                    { title: '标准号', dataIndex: 'standardNo', width: 180 },
                    { title: '名称', dataIndex: 'name' },
                    { title: '类型', dataIndex: 'inspectionType', width: 90 },
                    {
                      title: '项目数',
                      width: 80,
                      render: (_, s) => s.items.length,
                    },
                    { title: '状态', dataIndex: 'status', width: 90 },
                  ]}
                />
              </>
            ),
          },
          {
            key: 'ncr',
            label: '不合格与复验',
            children: (
              <>
                <Table
                  rowKey="id"
                  size="small"
                  dataSource={ncrs}
                  scroll={{ x: 800 }}
                  columns={[
                    { title: 'NCR 号', dataIndex: 'ncrNo', width: 170 },
                    { title: '缺陷描述', dataIndex: 'defectDescription' },
                    { title: '处置', dataIndex: 'disposition', width: 100 },
                    { title: '状态', dataIndex: 'status', width: 90 },
                  ]}
                />
                <Table
                  rowKey="id"
                  size="small"
                  style={{ marginTop: 16 }}
                  dataSource={retests}
                  scroll={{ x: 800 }}
                  columns={[
                    { title: '批次', dataIndex: 'lotNo', width: 180 },
                    { title: '原因', dataIndex: 'reason' },
                    { title: '新到期日', dataIndex: 'newExpiryDate', width: 110 },
                    { title: '状态', dataIndex: 'status', width: 90 },
                    {
                      title: '操作',
                      width: 120,
                      render: (_, r) => (
                        <Button
                          size="small"
                          disabled={r.status !== 'pending'}
                          onClick={() => {
                            const date = new Date();
                            date.setDate(date.getDate() + 90);
                            void run(
                              () =>
                                approveRetest(
                                  r.id as string,
                                  date.toISOString().slice(0, 10),
                                ),
                              '复验通过，批次已恢复并顺延到期日',
                            );
                          }}
                        >
                          复验通过(+90天)
                        </Button>
                      ),
                    },
                  ]}
                />
              </>
            ),
          },
          {
            key: 'coa',
            label: 'COA',
            children: (
              <Table
                rowKey="id"
                size="small"
                dataSource={coas}
                scroll={{ x: 700 }}
                columns={[
                  { title: 'COA 号', dataIndex: 'coaNo', width: 180 },
                  { title: '批次', dataIndex: 'lotNo', width: 190 },
                  { title: '生成时间', dataIndex: 'createdAt', width: 180 },
                  {
                    title: '操作',
                    width: 120,
                    render: (_, c) => (
                      <Button
                        size="small"
                        onClick={() =>
                          void downloadCoaPdf(c.id as string, c.coaNo as string)
                        }
                      >
                        下载 PDF
                      </Button>
                    ),
                  },
                ]}
              />
            ),
          },
        ]}
      />

      <Modal
        title="新建检验单"
        open={orderOpen}
        onCancel={() => setOrderOpen(false)}
        onOk={async () => {
          const v = await orderForm.validateFields();
          await run(
            () =>
              createInspectionOrder({
                inspectionType: v.inspectionType,
                materialId: v.materialId,
                lotId: v.lotId || undefined,
                sourceType: v.sourceType || undefined,
              }),
            '检验单已创建',
          );
          setOrderOpen(false);
        }}
      >
        <Form form={orderForm} layout="vertical">
          <Form.Item name="inspectionType" label="检验类型" rules={[{ required: true }]} initialValue="finished">
            <Select
              options={[
                { value: 'incoming', label: '来料检' },
                { value: 'process', label: '过程检' },
                { value: 'finished', label: '成品检' },
                { value: 'retest', label: '复验' },
              ]}
            />
          </Form.Item>
          <Form.Item name="materialId" label="物料" rules={[{ required: true }]}>
            <Select options={materialOptions} showSearch optionFilterProp="label" />
          </Form.Item>
          <Form.Item name="lotId" label="批次">
            <Select allowClear options={lotOptions} showSearch optionFilterProp="label" />
          </Form.Item>
          <Form.Item name="sourceType" label="来源（receipt/work_order/lot）">
            <Input />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="新建检验标准（单项目版）"
        open={stdOpen}
        onCancel={() => setStdOpen(false)}
        onOk={async () => {
          const v = await stdForm.validateFields();
          await run(
            () =>
              createInspectionStandard({
                name: v.name,
                inspectionType: v.inspectionType,
                category: v.category || undefined,
                items: [
                  {
                    itemCode: v.itemCode,
                    itemName: v.itemName,
                    specMin: v.specMin !== undefined ? String(v.specMin) : undefined,
                    specMax: v.specMax !== undefined ? String(v.specMax) : undefined,
                  },
                ],
              }),
            '检验标准已创建',
          );
          setStdOpen(false);
        }}
      >
        <Form form={stdForm} layout="vertical">
          <Form.Item name="name" label="标准名称" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="inspectionType" label="检验类型" rules={[{ required: true }]} initialValue="finished">
            <Select
              options={[
                { value: 'incoming', label: '来料检' },
                { value: 'process', label: '过程检' },
                { value: 'finished', label: '成品检' },
              ]}
            />
          </Form.Item>
          <Form.Item name="category" label="适用品类">
            <Input />
          </Form.Item>
          <Form.Item name="itemCode" label="项目编码" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="itemName" label="项目名称" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="specMin" label="规格下限">
            <Input />
          </Form.Item>
          <Form.Item name="specMax" label="规格上限">
            <Input />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`录入检验结果 ${resultTarget?.inspNo ?? ''}`}
        open={resultTarget !== null}
        onCancel={() => setResultTarget(null)}
        onOk={async () => {
          const v = await resultForm.validateFields();
          await run(
            () =>
              submitInspectionResults(resultTarget!.id, {
                conclusion: v.conclusion,
                results: [
                  { itemCode: v.itemCode, measuredValue: String(v.measuredValue) },
                ],
              }),
            '结果已提交，待审批',
          );
          setResultTarget(null);
        }}
      >
        <Form form={resultForm} layout="vertical">
          <Form.Item name="itemCode" label="项目编码" rules={[{ required: true }]}>
            <Input placeholder="如 thickness / rc / dk_1ghz" />
          </Form.Item>
          <Form.Item name="measuredValue" label="实测值" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="conclusion" label="结论" rules={[{ required: true }]} initialValue="passed">
            <Select
              options={[
                { value: 'passed', label: '合格' },
                { value: 'concession', label: '让步接收' },
                { value: 'rejected', label: '不合格' },
              ]}
            />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
