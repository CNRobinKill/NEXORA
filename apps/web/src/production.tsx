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
  completeWorkOrder,
  confirmPicking,
  createBom,
  createEquipment,
  createMixBatch,
  createRecipe,
  createRouting,
  createWorkCenter,
  createWorkOrder,
  fetchBoms,
  fetchEquipment,
  fetchMaterials,
  fetchMixBatches,
  fetchRecipes,
  fetchRoutings,
  fetchDeliveryWarehouses,
  fetchWorkCenters,
  fetchWorkOrders,
  generatePlanSheet,
  publishBom,
  publishRecipe,
  releaseWorkOrder,
  signedUploadPicking,
  uploadAttachment,
  type BomView,
  type RecipeView,
  type RoutingView,
  type WorkOrderView,
} from './api';
import type { DeliveryWarehouse, Material } from '@nexora/shared';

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
                </Space>
                <Table<WorkOrderView>
                  rowKey="id"
                  size="small"
                  dataSource={orders}
                  scroll={{ x: 1100 }}
                  expandable={{
                    expandedRowRender: (order) =>
                      order.picking ? (
                        <Table
                          rowKey="id"
                          size="small"
                          pagination={false}
                          dataSource={order.picking.items}
                          columns={[
                            { title: '物料', dataIndex: 'materialCode' },
                            { title: '预估量', dataIndex: 'qtyEstimated' },
                            { title: '领料量', dataIndex: 'qtyRequested' },
                            { title: '损耗系数', dataIndex: 'lossFactor' },
                            { title: '推荐批次', dataIndex: 'lotRecommendedNo' },
                            { title: '已领', dataIndex: 'qtyIssued' },
                            { title: '退料', dataIndex: 'returnQty' },
                            { title: '单位', dataIndex: 'uom' },
                          ]}
                        />
                      ) : (
                        <span>尚未生成领料表（先下达工单）</span>
                      ),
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
