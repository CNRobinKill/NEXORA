import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Card,
  Col,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  message,
} from 'antd';
import {
  approvePicking,
  completeWorkOrder,
  confirmPicking,
  createBom,
  createEquipment,
  createMixBatch,
  createRecipe,
  createRouting,
  createWorkCenter,
  createWorkOrder,
  createTrialWorkOrder,
  designatePicking,
  downloadPickingPdf,
  fetchBoms,
  fetchEquipment,
  fetchGlueProducts,
  fetchLots,
  fetchMaterials,
  fetchMixBatches,
  fetchRecipes,
  fetchRoutings,
  fetchDeliveryWarehouses,
  fetchWorkCenters,
  fetchWorkOrders,
  generatePlanSheet,
  modifyPicking,
  publishBom,
  publishRecipe,
  releaseWorkOrder,
  signedUploadPicking,
  uploadAttachment,
  type BomView,
  type LotView,
  type RecipeView,
  type RoutingView,
  type WorkOrderView,
} from './api';
import type { DeliveryWarehouse, GlueProduct, Material } from '@nexora/shared';

const STATUS_COLORS: Record<string, string> = {
  draft: 'default',
  published: 'green',
  created: 'default',
  released: 'blue',
  picking: 'orange',
  in_production: 'processing',
  completed: 'green',
  generated: 'default',
  signed_uploaded: 'orange',
  confirmed: 'green',
};

export function ProductionPage() {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [warehouses, setWarehouses] = useState<DeliveryWarehouse[]>([]);
  const [boms, setBoms] = useState<BomView[]>([]);
  const [recipes, setRecipes] = useState<RecipeView[]>([]);
  const [routings, setRoutings] = useState<RoutingView[]>([]);
  const [orders, setOrders] = useState<WorkOrderView[]>([]);
  const [centers, setCenters] = useState<Array<Record<string, unknown>>>([]);
  const [equipment, setEquipment] = useState<Array<Record<string, unknown>>>([]);
  const [mixes, setMixes] = useState<Array<Record<string, unknown>>>([]);
  // Trial version (2026-12-15): glue-rule work orders + PMC designation.
  const [glueProducts, setGlueProducts] = useState<GlueProduct[]>([]);
  const [lots, setLots] = useState<LotView[]>([]);
  const [trialOpen, setTrialOpen] = useState(false);
  const [trialForm] = Form.useForm();
  const [designateMap, setDesignateMap] = useState<Record<string, string>>({});
  // Picking qty adjustment (2026-12-15): edited qtyRequested per picking item id.
  const [qtyMap, setQtyMap] = useState<Record<string, string>>({});

  const [bomOpen, setBomOpen] = useState(false);
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [woOpen, setWoOpen] = useState(false);
  const [routingOpen, setRoutingOpen] = useState(false);
  const [mixOpen, setMixOpen] = useState(false);
  const [centerOpen, setCenterOpen] = useState(false);
  const [equipOpen, setEquipOpen] = useState(false);
  const [completeTarget, setCompleteTarget] = useState<WorkOrderView | null>(null);
  const [bomForm] = Form.useForm();
  const [recipeForm] = Form.useForm();
  const [woForm] = Form.useForm();
  const [routingForm] = Form.useForm();
  const [mixForm] = Form.useForm();
  const [centerForm] = Form.useForm();
  const [equipForm] = Form.useForm();
  const [completeForm] = Form.useForm();

  const reload = useCallback(async () => {
    const [m, w, b, r, rt, o, c, e, mx] = await Promise.all([
      fetchMaterials({}).catch(() => null),
      fetchDeliveryWarehouses().then((p) => p.list).catch(() => [] as DeliveryWarehouse[]),
      fetchBoms().catch(() => []),
      fetchRecipes().catch(() => []),
      fetchRoutings().catch(() => []),
      fetchWorkOrders().catch(() => []),
      fetchWorkCenters().catch(() => []),
      fetchEquipment().catch(() => []),
      fetchMixBatches().catch(() => []),
    ]);
    fetchGlueProducts().then(setGlueProducts).catch(() => undefined);
    fetchLots().then((p) => setLots(p.list)).catch(() => undefined);
    if (m) setMaterials(m.list);
    setWarehouses(w);
    setBoms(b);
    setRecipes(r);
    setRoutings(rt);
    setOrders(o);
    setCenters(c);
    setEquipment(e);
    setMixes(mx);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const materialOptions = materials.map((m) => ({
    value: m.id,
    label: `${m.materialCode} ${m.materialName}`,
  }));
  const warehouseOptions = warehouses.map((w) => ({
    value: w.id,
    label: w.name,
  }));

  const run = async (fn: () => Promise<unknown>, okText: string) => {
    try {
      await fn();
      message.success(okText);
      await reload();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  const onSignedUpload = async (order: WorkOrderView) => {
    if (!order.picking) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const buffer = await file.arrayBuffer();
        let binary = '';
        const bytes = new Uint8Array(buffer);
        for (let i = 0; i < bytes.length; i += 1) {
          binary += String.fromCharCode(bytes[i]);
        }
        const attachment = await uploadAttachment({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          contentBase64: btoa(binary),
          bizType: 'picking_signed',
          bizId: order.picking!.id,
        });
        await signedUploadPicking(order.picking!.id, attachment.id);
        message.success('签字版已上传，可确认领料');
        await reload();
      } catch (err) {
        message.error(err instanceof Error ? err.message : '上传失败');
      }
    };
    input.click();
  };

  return (
    <Card title="生产与 BOM">
      <Tabs
        items={[
          {
            key: 'wo',
            label: '生产工单',
            children: (
              <>
                <Space style={{ marginBottom: 12 }}>
                  <Button type="primary" onClick={() => setWoOpen(true)}>
                    新建工单
                  </Button>
                  <Button onClick={() => setTrialOpen(true)}>
                    新建试行工单（卷装PP胶水规则）
                  </Button>
                </Space>
                <Table<WorkOrderView>
                  rowKey="id"
                  size="small"
                  dataSource={orders}
                  scroll={{ x: 1100 }}
                  expandable={{
                    expandedRowRender: (order) => {
                      const picking = order.picking;
                      const changedItems = (picking?.items ?? []).filter(
                        (i) =>
                          qtyMap[i.id] !== undefined &&
                          qtyMap[i.id] !== '' &&
                          Number(qtyMap[i.id]) !== Number(i.qtyRequested),
                      );
                      const saveQtyAdjust = async () => {
                        if (!picking || changedItems.length === 0) return;
                        try {
                          await modifyPicking(picking.id, {
                            items: changedItems.map((i) => ({
                              itemId: i.id,
                              qtyRequested: qtyMap[i.id],
                            })),
                          });
                          message.success(
                            `已保存 ${changedItems.length} 行领料量调整`,
                          );
                          setQtyMap((prev) => {
                            const next = { ...prev };
                            for (const i of changedItems) delete next[i.id];
                            return next;
                          });
                          await reload();
                        } catch (err) {
                          message.error(
                            err instanceof Error ? err.message : '保存调整失败',
                          );
                        }
                      };
                      return picking ? (
                        <>
                          <Space wrap style={{ marginBottom: 8 }}>
                            <span>
                              领料表 <b>{picking.pickingNo}</b>
                            </span>
                            <Tag color={STATUS_COLORS[picking.status]}>
                              {picking.status}
                            </Tag>
                            <Button
                              size="small"
                              onClick={() =>
                                void downloadPickingPdf(picking.id, picking.pickingNo)
                              }
                            >
                              领料表 PDF 下载
                            </Button>
                            <Button
                              size="small"
                              type="primary"
                              disabled={
                                picking.status === 'confirmed' ||
                                changedItems.length === 0
                              }
                              onClick={() => void saveQtyAdjust()}
                            >
                              保存调整（领料量）
                            </Button>
                            <span style={{ color: '#888' }}>
                              在下方表格改「领料量」后点保存调整；审核扣账按调整后的领料量计算（胶水/溶剂按最小包装取整）
                            </span>
                          </Space>
                          <Table
                          rowKey="id"
                          size="small"
                          pagination={false}
                          dataSource={picking.items}
                          columns={[
                            { title: '物料', dataIndex: 'materialCode' },
                            { title: '预估量', dataIndex: 'qtyEstimated' },
                            {
                              title: '领料量（可调整）',
                              dataIndex: 'qtyRequested',
                              width: 130,
                              render: (v: string, item) =>
                                picking.status === 'confirmed' ? (
                                  v
                                ) : (
                                  <InputNumber
                                    size="small"
                                    min={0}
                                    step={0.0001}
                                    style={{ width: 110 }}
                                    value={Number(qtyMap[item.id] ?? v)}
                                    onChange={(val) =>
                                      setQtyMap((prev) => ({
                                        ...prev,
                                        [item.id]: val === null ? '' : String(val),
                                      }))
                                    }
                                  />
                                ),
                            },
                            { title: '损耗系数', dataIndex: 'lossFactor' },
                            { title: '推荐批次', dataIndex: 'lotRecommendedNo' },
                            {
                              title: 'PMC 指定批次/卷号',
                              width: 190,
                              render: (_, item) =>
                                order.picking!.status === 'confirmed' ? (
                                  (item.designatedLotNo ?? item.lotActualId ?? '—')
                                ) : (
                                  <Select
                                    allowClear
                                    style={{ width: 180 }}
                                    placeholder="选择批次/卷号"
                                    value={
                                      designateMap[item.id] ?? item.designatedLotId ?? undefined
                                    }
                                    options={lots
                                      .filter((l) => l.materialId === item.materialId)
                                      .map((l) => ({ value: l.id, label: l.lotNo }))}
                                    onChange={(v) =>
                                      setDesignateMap((prev) => ({ ...prev, [item.id]: v }))
                                    }
                                  />
                                ),
                            },
                            { title: '理论量', dataIndex: 'qtyTheoretical' },
                            { title: '扣账量', dataIndex: 'qtyDeducted' },
                            { title: '已领', dataIndex: 'qtyIssued' },
                            { title: '退料', dataIndex: 'returnQty' },
                            { title: '单位', dataIndex: 'uom' },
                          ]}
                          />
                        </>
                      ) : (
                        <span>尚未生成领料表（先下达工单）</span>
                      );
                    },
                  }}
                  columns={[
                    { title: '工单号', dataIndex: 'moNo', width: 170 },
                    { title: '产品', dataIndex: 'materialCode', width: 130 },
                    { title: '计划量', dataIndex: 'planQty', width: 90 },
                    { title: '完工量', dataIndex: 'completedQty', width: 90 },
                    { title: '单位', dataIndex: 'uom', width: 70 },
                    {
                      title: '状态',
                      dataIndex: 'status',
                      width: 120,
                      render: (s: string) => (
                        <Tag color={STATUS_COLORS[s]}>{s}</Tag>
                      ),
                    },
                    {
                      title: '领料表',
                      width: 130,
                      render: (_, order) =>
                        order.picking ? (
                          <Tag color={STATUS_COLORS[order.picking.status]}>
                            {order.picking.pickingNo} · {order.picking.status}
                          </Tag>
                        ) : (
                          '-'
                        ),
                    },
                    {
                      title: '操作',
                      width: 340,
                      render: (_, order) => (
                        <Space wrap>
                          <Button
                            size="small"
                            disabled={!['created', 'released'].includes(order.status)}
                            onClick={() =>
                              void run(
                                () => releaseWorkOrder(order.id),
                                '已下达并生成领料表',
                              )
                            }
                          >
                            下达/生成领料表
                          </Button>
                          <Button
                            size="small"
                            disabled={!order.picking || order.picking.status === 'confirmed'}
                            onClick={() => void onSignedUpload(order)}
                          >
                            上传签字版
                          </Button>
                          <Button
                            size="small"
                            type="primary"
                            disabled={
                              !order.picking ||
                              order.picking.status !== 'signed_uploaded'
                            }
                            onClick={() =>
                              void run(
                                () => confirmPicking(order.picking!.id),
                                '领料确认完成，库存已扣账',
                              )
                            }
                          >
                            确认领料
                          </Button>
                          <Button
                            size="small"
                            disabled={order.picking?.status !== 'confirmed'}
                            onClick={() =>
                              void run(
                                () => generatePlanSheet(order.id),
                                '生产计划表已生成',
                              )
                            }
                          >
                            生成计划表
                          </Button>
                          <Button
                            size="small"
                            disabled={
                              !order.picking || order.picking.status === 'confirmed'
                            }
                            onClick={() => {
                              const items = (order.picking?.items ?? [])
                                .filter(
                                  (i) => designateMap[i.id] ?? i.designatedLotId,
                                )
                                .map((i) => ({
                                  itemId: i.id,
                                  lotId: (designateMap[i.id] ?? i.designatedLotId) as string,
                                }));
                              if (items.length === 0) {
                                message.warning('先为领料行选择指定批次/卷号');
                                return;
                              }
                              void run(
                                () => designatePicking(order.picking!.id, items),
                                '批次/卷号已指定并占用',
                              );
                            }}
                          >
                            保存指定（PMC）
                          </Button>
                          <Button
                            size="small"
                            type="primary"
                            disabled={
                              !order.picking || order.picking.status === 'confirmed'
                            }
                            onClick={() =>
                              void run(
                                () => approvePicking(order.picking!.id),
                                '领料审核通过，库存已扣账',
                              )
                            }
                          >
                            领料审核（扣账）
                          </Button>
                          <Button
                            size="small"
                            disabled={!order.picking}
                            onClick={() =>
                              void downloadPickingPdf(
                                order.picking!.id,
                                order.picking!.pickingNo,
                              )
                            }
                          >
                            领料表 PDF
                          </Button>
                          <Button
                            size="small"
                            disabled={order.status !== 'in_production'}
                            onClick={() => setCompleteTarget(order)}
                          >
                            完工入库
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
            key: 'bom',
            label: 'BOM',
            children: (
              <>
                <Space style={{ marginBottom: 12 }}>
                  <Button type="primary" onClick={() => setBomOpen(true)}>
                    新建 BOM
                  </Button>
                </Space>
                <Table<BomView>
                  rowKey="id"
                  size="small"
                  dataSource={boms}
                  scroll={{ x: 900 }}
                  columns={[
                    { title: 'BOM 号', dataIndex: 'bomNo', width: 170 },
                    { title: '产品', dataIndex: 'productCode', width: 130 },
                    { title: '层级', dataIndex: 'bomLevel', width: 90 },
                    { title: '版本', dataIndex: 'version', width: 70 },
                    { title: '行数', width: 70, render: (_, b) => b.items.length },
                    {
                      title: '状态',
                      dataIndex: 'status',
                      width: 100,
                      render: (s: string) => (
                        <Tag color={STATUS_COLORS[s]}>{s}</Tag>
                      ),
                    },
                    {
                      title: '操作',
                      width: 100,
                      render: (_, b) => (
                        <Button
                          size="small"
                          disabled={b.status !== 'draft'}
                          onClick={() =>
                            void run(() => publishBom(b.id), 'BOM 已发布')
                          }
                        >
                          发布
                        </Button>
                      ),
                    },
                  ]}
                />
              </>
            ),
          },
          {
            key: 'recipe',
            label: '配方与配胶',
            children: (
              <>
                <Space style={{ marginBottom: 12 }}>
                  <Button type="primary" onClick={() => setRecipeOpen(true)}>
                    新建配方
                  </Button>
                  <Button onClick={() => setMixOpen(true)}>登记配胶批次</Button>
                </Space>
                <Table<RecipeView>
                  rowKey="id"
                  size="small"
                  dataSource={recipes}
                  scroll={{ x: 800 }}
                  columns={[
                    { title: '配方号', dataIndex: 'recipeNo', width: 170 },
                    { title: '产品', dataIndex: 'productCode', width: 130 },
                    { title: '版本', dataIndex: 'version', width: 70 },
                    { title: '每釜量', dataIndex: 'batchQty', width: 90 },
                    {
                      title: '状态',
                      dataIndex: 'status',
                      width: 100,
                      render: (s: string) => (
                        <Tag color={STATUS_COLORS[s]}>{s}</Tag>
                      ),
                    },
                    {
                      title: '操作',
                      width: 100,
                      render: (_, r) => (
                        <Button
                          size="small"
                          disabled={r.status !== 'draft'}
                          onClick={() =>
                            void run(() => publishRecipe(r.id), '配方已发布')
                          }
                        >
                          发布
                        </Button>
                      ),
                    },
                  ]}
                />
                <Table
                  rowKey="id"
                  size="small"
                  style={{ marginTop: 16 }}
                  dataSource={mixes}
                  scroll={{ x: 800 }}
                  columns={[
                    { title: '胶液批次', dataIndex: 'mixLotNo', width: 190 },
                    { title: '配方', dataIndex: 'recipeNo', width: 150 },
                    { title: '配胶量', dataIndex: 'batchQty', width: 90 },
                    { title: '实测粘度', dataIndex: 'actualViscosity', width: 100 },
                    { title: '实测凝胶', dataIndex: 'actualGelTime', width: 100 },
                    { title: '状态', dataIndex: 'status', width: 100 },
                  ]}
                />
              </>
            ),
          },
          {
            key: 'routing',
            label: '工艺与设备',
            children: (
              <>
                <Space style={{ marginBottom: 12 }}>
                  <Button type="primary" onClick={() => setRoutingOpen(true)}>
                    新建工艺路线
                  </Button>
                  <Button onClick={() => setCenterOpen(true)}>新建工作中心</Button>
                  <Button onClick={() => setEquipOpen(true)}>新建设备</Button>
                </Space>
                <Row gutter={16}>
                  <Col span={12}>
                    <Table<RoutingView>
                      rowKey="id"
                      size="small"
                      dataSource={routings}
                      pagination={false}
                      columns={[
                        { title: '路线号', dataIndex: 'routingNo' },
                        { title: '版本', dataIndex: 'version', width: 70 },
                        {
                          title: '工序数',
                          width: 80,
                          render: (_, r) => r.operations.length,
                        },
                        { title: '状态', dataIndex: 'status', width: 90 },
                      ]}
                    />
                  </Col>
                  <Col span={12}>
                    <Table
                      rowKey="id"
                      size="small"
                      dataSource={equipment}
                      pagination={false}
                      columns={[
                        { title: '设备编码', dataIndex: 'code' },
                        { title: '名称', dataIndex: 'name' },
                        { title: '状态', dataIndex: 'status', width: 90 },
                        { title: '下次保养', dataIndex: 'nextMaintenanceDate', width: 110 },
                      ]}
                    />
                    <Table
                      rowKey="id"
                      size="small"
                      style={{ marginTop: 12 }}
                      dataSource={centers}
                      pagination={false}
                      columns={[
                        { title: '中心编码', dataIndex: 'code' },
                        { title: '名称', dataIndex: 'name' },
                        { title: '类型', dataIndex: 'centerType', width: 100 },
                      ]}
                    />
                  </Col>
                </Row>
              </>
            ),
          },
        ]}
      />

      <Modal
        title="新建试行工单（卷装 PP · 胶水计算规则倒推用料）"
        open={trialOpen}
        onCancel={() => setTrialOpen(false)}
        onOk={async () => {
          const v = await trialForm.validateFields();
          try {
            const result = await createTrialWorkOrder({
              productCode: v.productCode,
              clothType: v.clothType,
              rcPercent: String(v.rcPercent),
              meters: String(v.meters),
              warehouseId: v.warehouseId,
            });
            message.success(
              `试行工单 ${result.workOrder.moNo} 已创建：用胶量 ${result.glueTotalKg} kg，共 ${result.lines.length} 行用料`,
            );
            setTrialOpen(false);
            await reload();
          } catch (err) {
            message.error(err instanceof Error ? err.message : '创建失败');
          }
        }}
      >
        <Form form={trialForm} layout="vertical">
          <Form.Item name="productCode" label="产品" rules={[{ required: true }]}>
            <Select
              options={glueProducts.map((p) => ({
                value: p.code,
                label: `${p.code}（胶系 ${p.glueSystemName}，固型份 ${p.solidContent}）`,
              }))}
              onChange={() => {
                trialForm.setFieldsValue({ clothType: undefined, rcPercent: undefined });
              }}
            />
          </Form.Item>
          <Form.Item
            noStyle
            shouldUpdate={(prev, cur) => prev.productCode !== cur.productCode}
          >
            {({ getFieldValue }) => {
              const product = glueProducts.find((p) => p.code === getFieldValue('productCode'));
              const cloths = [...new Set((product?.variants ?? []).map((x) => x.clothType))];
              return (
                <Form.Item name="clothType" label="布种" rules={[{ required: true }]}>
                  <Select options={cloths.map((c) => ({ value: c, label: c }))} />
                </Form.Item>
              );
            }}
          </Form.Item>
          <Form.Item
            noStyle
            shouldUpdate={(prev, cur) =>
              prev.productCode !== cur.productCode || prev.clothType !== cur.clothType
            }
          >
            {({ getFieldValue }) => {
              const product = glueProducts.find((p) => p.code === getFieldValue('productCode'));
              const rcs = (product?.variants ?? []).filter(
                (x) => x.clothType === getFieldValue('clothType'),
              );
              return (
                <Form.Item name="rcPercent" label="含胶量 RC（%）" rules={[{ required: true }]}>
                  <Select
                    options={rcs.map((x) => ({
                      value: Number(x.rcPercent),
                      label: `${x.rcPercent}%`,
                    }))}
                  />
                </Form.Item>
              );
            }}
          </Form.Item>
          <Form.Item name="meters" label="生产米数" rules={[{ required: true }]}>
            <InputNumber min={0} style={{ width: '100%' }} placeholder="如 1000" />
          </Form.Item>
          <Form.Item name="warehouseId" label="发料仓库" rules={[{ required: true }]}>
            <Select options={warehouseOptions} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="新建工单"
        open={woOpen}
        onCancel={() => setWoOpen(false)}
        onOk={async () => {
          const v = await woForm.validateFields();
          await run(
            () =>
              createWorkOrder({
                materialId: v.materialId,
                planQty: String(v.planQty),
                uom: v.uom,
                warehouseId: v.warehouseId,
                bomId: v.bomId || undefined,
                recipeId: v.recipeId || undefined,
                routingId: v.routingId || undefined,
              }),
            '工单已创建',
          );
          setWoOpen(false);
        }}
      >
        <Form form={woForm} layout="vertical">
          <Form.Item name="materialId" label="产品物料" rules={[{ required: true }]}>
            <Select options={materialOptions} showSearch optionFilterProp="label" />
          </Form.Item>
          <Form.Item name="planQty" label="计划量" rules={[{ required: true }]}>
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="uom" label="单位" rules={[{ required: true }]} initialValue="㎡">
            <Input />
          </Form.Item>
          <Form.Item name="warehouseId" label="发料仓库" rules={[{ required: true }]}>
            <Select options={warehouseOptions} />
          </Form.Item>
          <Form.Item name="bomId" label="BOM（留空取最新发布版）">
            <Select
              allowClear
              options={boms
                .filter((b) => b.status === 'published')
                .map((b) => ({ value: b.id, label: `${b.bomNo} ${b.bomLevel} v${b.version}` }))}
            />
          </Form.Item>
          <Form.Item name="recipeId" label="配方">
            <Select
              allowClear
              options={recipes.map((r) => ({ value: r.id, label: r.recipeNo }))}
            />
          </Form.Item>
          <Form.Item name="routingId" label="工艺路线">
            <Select
              allowClear
              options={routings.map((r) => ({ value: r.id, label: r.routingNo }))}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="新建 BOM（单行明细版，复杂 BOM 可后续扩展）"
        open={bomOpen}
        onCancel={() => setBomOpen(false)}
        onOk={async () => {
          const v = await bomForm.validateFields();
          await run(
            () =>
              createBom({
                productMaterialId: v.productMaterialId,
                bomLevel: v.bomLevel,
                version: v.version || 'A',
                baseQty: '1',
                baseUom: v.baseUom,
                items: [
                  {
                    componentMaterialId: v.componentMaterialId,
                    qtyPer: String(v.qtyPer),
                    uom: v.componentUom,
                    calcType: v.calcType || 'fixed',
                    targetRc: v.targetRc ? String(v.targetRc) : undefined,
                  },
                ],
              }),
            'BOM 已创建（草稿）',
          );
          setBomOpen(false);
        }}
      >
        <Form form={bomForm} layout="vertical">
          <Form.Item name="productMaterialId" label="产品物料" rules={[{ required: true }]}>
            <Select options={materialOptions} showSearch optionFilterProp="label" />
          </Form.Item>
          <Form.Item name="bomLevel" label="层级" rules={[{ required: true }]} initialValue="PP">
            <Select
              options={[
                { value: 'RESIN_MIX', label: '胶液' },
                { value: 'PP', label: 'PP' },
                { value: 'CCL', label: 'CCL' },
              ]}
            />
          </Form.Item>
          <Form.Item name="baseUom" label="基准单位" rules={[{ required: true }]} initialValue="㎡">
            <Input />
          </Form.Item>
          <Form.Item name="componentMaterialId" label="组分物料" rules={[{ required: true }]}>
            <Select options={materialOptions} showSearch optionFilterProp="label" />
          </Form.Item>
          <Form.Item name="qtyPer" label="单位用量" rules={[{ required: true }]}>
            <InputNumber min={0} step={0.0001} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="componentUom" label="组分单位" rules={[{ required: true }]} initialValue="kg">
            <Input />
          </Form.Item>
          <Form.Item name="calcType" label="计算方式" initialValue="fixed">
            <Select
              options={[
                { value: 'fixed', label: '固定用量' },
                { value: 'rc_reverse', label: '按 RC 反推（胶液行）' },
              ]}
            />
          </Form.Item>
          <Form.Item name="targetRc" label="目标 RC（0-1，仅反推时填）">
            <InputNumber min={0} max={1} step={0.01} style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="新建配方（单组分版）"
        open={recipeOpen}
        onCancel={() => setRecipeOpen(false)}
        onOk={async () => {
          const v = await recipeForm.validateFields();
          await run(
            () =>
              createRecipe({
                productMaterialId: v.productMaterialId,
                batchQty: String(v.batchQty),
                items: [
                  {
                    componentMaterialId: v.componentMaterialId,
                    qtyPerBatch: String(v.qtyPerBatch),
                    addSequence: 1,
                  },
                ],
              }),
            '配方已创建（草稿）',
          );
          setRecipeOpen(false);
        }}
      >
        <Form form={recipeForm} layout="vertical">
          <Form.Item name="productMaterialId" label="胶液物料" rules={[{ required: true }]}>
            <Select options={materialOptions} showSearch optionFilterProp="label" />
          </Form.Item>
          <Form.Item name="batchQty" label="每釜量 kg" rules={[{ required: true }]} initialValue={100}>
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="componentMaterialId" label="组分物料" rules={[{ required: true }]}>
            <Select options={materialOptions} showSearch optionFilterProp="label" />
          </Form.Item>
          <Form.Item name="qtyPerBatch" label="每釜用量 kg" rules={[{ required: true }]}>
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="登记配胶批次"
        open={mixOpen}
        onCancel={() => setMixOpen(false)}
        onOk={async () => {
          const v = await mixForm.validateFields();
          await run(
            () =>
              createMixBatch({
                recipeId: v.recipeId,
                warehouseId: v.warehouseId,
                batchQty: String(v.batchQty),
                actualViscosity: v.actualViscosity ? String(v.actualViscosity) : undefined,
                actualGelTime: v.actualGelTime ? String(v.actualGelTime) : undefined,
              }),
            '配胶批次已生成胶液批次',
          );
          setMixOpen(false);
        }}
      >
        <Form form={mixForm} layout="vertical">
          <Form.Item name="recipeId" label="配方" rules={[{ required: true }]}>
            <Select options={recipes.map((r) => ({ value: r.id, label: r.recipeNo }))} />
          </Form.Item>
          <Form.Item name="warehouseId" label="仓库" rules={[{ required: true }]}>
            <Select options={warehouseOptions} />
          </Form.Item>
          <Form.Item name="batchQty" label="配胶量 kg" rules={[{ required: true }]}>
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="actualViscosity" label="实测粘度">
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="actualGelTime" label="实测凝胶时间">
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="新建工艺路线（单工序版）"
        open={routingOpen}
        onCancel={() => setRoutingOpen(false)}
        onOk={async () => {
          const v = await routingForm.validateFields();
          await run(
            () =>
              createRouting({
                materialId: v.materialId || undefined,
                operations: [
                  {
                    operationSeq: 1,
                    operationCode: v.operationCode,
                    operationName: v.operationName,
                    qcGate: Boolean(v.qcGate),
                  },
                ],
              }),
            '工艺路线已创建',
          );
          setRoutingOpen(false);
        }}
      >
        <Form form={routingForm} layout="vertical">
          <Form.Item name="materialId" label="适用物料">
            <Select allowClear options={materialOptions} showSearch optionFilterProp="label" />
          </Form.Item>
          <Form.Item name="operationCode" label="工序编码" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="operationName" label="工序名称" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="新建工作中心"
        open={centerOpen}
        onCancel={() => setCenterOpen(false)}
        onOk={async () => {
          const v = await centerForm.validateFields();
          await run(() => createWorkCenter(v), '工作中心已创建');
          setCenterOpen(false);
        }}
      >
        <Form form={centerForm} layout="vertical">
          <Form.Item name="code" label="编码" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="name" label="名称" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="centerType" label="类型">
            <Input />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="新建设备"
        open={equipOpen}
        onCancel={() => setEquipOpen(false)}
        onOk={async () => {
          const v = await equipForm.validateFields();
          await run(() => createEquipment(v), '设备已创建');
          setEquipOpen(false);
        }}
      >
        <Form form={equipForm} layout="vertical">
          <Form.Item name="code" label="编码" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="name" label="名称" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="model" label="型号">
            <Input />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`完工入库 ${completeTarget?.moNo ?? ''}`}
        open={completeTarget !== null}
        onCancel={() => setCompleteTarget(null)}
        onOk={async () => {
          const v = await completeForm.validateFields();
          await run(
            () =>
              completeWorkOrder(completeTarget!.id, {
                qty: String(v.qty),
              }),
            '完工入库完成，已生成成品批次',
          );
          setCompleteTarget(null);
        }}
      >
        <Form form={completeForm} layout="vertical">
          <Form.Item name="qty" label="完工数量" rules={[{ required: true }]}>
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
