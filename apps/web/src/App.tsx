import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Form,
  Input,
  Layout,
  Menu,
  Modal,
  Select,
  Space,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import type { MenuProps } from 'antd';
import {
  DatabaseOutlined,
  HomeOutlined,
  LogoutOutlined,
  SafetyCertificateOutlined,
  ShoppingCartOutlined,
  ExperimentOutlined,
  ShopOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import type { Product, RoleView, UserView } from '@nexora/shared';
import {
  changePassword,
  clearSession,
  createProduct,
  createUser,
  fetchHealth,
  fetchPermissions,
  fetchProducts,
  fetchRoles,
  fetchUsers,
  loadSession,
  login,
  logout,
  updateRolePermissions,
  updateUser,
  type HealthStatus,
  type SessionUser,
} from './api';
import { DataTable } from './table-editor';
import { Logo } from './Logo';
import { useViewportTier } from './layout';
import { ThemeToggle, useThemeMode } from './theme';
import { PurchaseOrdersPage } from './purchase';
import { PurchaseRequisitionsPage } from './requisitions';
import {
  BillingPage,
  DictionariesPage,
  EnterprisesPage,
  ManufacturersPage,
  SuppliersPage,
} from './master-data';
import { MaterialsPage } from './materials';
import { FoundationPage } from './foundation';
import { InventoryPage } from './inventory';
import { ProductionPage } from './production';
import { QualityPage } from './quality';
import { SalesPage } from './sales';
import { ReceivingPage } from './receiving';

const { Header, Sider, Content } = Layout;
const { Title, Paragraph, Text } = Typography;

type PageKey =
  | 'home'
  | 'products'
  | 'materials'
  | 'admin'
  | 'purchase-orders'
  | 'purchase-requisitions'
  | 'suppliers'
  | 'manufacturers'
  | 'enterprises'
  | 'billing'
  | 'dictionaries'
  | 'foundation'
  | 'inventory'
  | 'receiving'
  | 'production'
  | 'quality'
  | 'sales'
  | 'costs';

function has(user: SessionUser | null, code: string): boolean {
  return !!user && user.permissions.includes(code);
}

export default function App() {
  const { mode } = useThemeMode();
  const tier = useViewportTier();
  const [user, setUser] = useState<SessionUser | null>(() => loadSession()?.user ?? null);
  const [page, setPage] = useState<PageKey>('home');
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [tabGroup, setTabGroup] = useState<'master-data' | 'purchase' | null>(null);

  useEffect(() => {
    fetchHealth()
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  const onLogout = async () => {
    await logout();
    setUser(null);
    setPage('home');
  };

  if (!user) {
    return (
      <LoginPage
        health={health}
        onLoggedIn={(u) => {
          setUser(u);
          setPage('home');
        }}
      />
    );
  }

  if (user.mustChangePassword) {
    return (
      <ChangePasswordPage
        username={user.username}
        onChanged={() => {
          clearSession();
          setUser(null);
        }}
        onLogout={onLogout}
      />
    );
  }

  const masterDataChildren = [
    ...(has(user, 'material:view') ? [{ key: 'materials', label: '物料主数据' }] : []),
    ...(has(user, 'product:read') ? [{ key: 'products', label: '商品' }] : []),
    ...(has(user, 'supplier:read') ? [{ key: 'suppliers', label: '供应商维护' }] : []),
    ...(has(user, 'manufacturer:read') ? [{ key: 'manufacturers', label: '制造工厂维护' }] : []),
    ...(has(user, 'enterprise:read') ? [{ key: 'enterprises', label: '企业主体信息维护' }] : []),
    ...(has(user, 'billing:read') ? [{ key: 'billing', label: '开票信息维护' }] : []),
    ...(has(user, 'dictionary:read') ? [{ key: 'dictionaries', label: '字典维护' }] : []),
    ...(has(user, 'plant:read') ? [{ key: 'foundation', label: '工厂与库位' }] : []),
  ];

  const menuItems: MenuProps['items'] = [
    { key: 'home', label: '首页', icon: <HomeOutlined /> },
    ...(masterDataChildren.length > 0
      ? [
          {
            key: 'master-data',
            label: '基础资料',
            icon: <DatabaseOutlined />,
            children: masterDataChildren,
          },
        ]
      : []),
    ...(has(user, 'purchase:view') || has(user, 'purchase:create') || has(user, 'purchase_requisition:view')
      ? [
          {
            key: 'purchase',
            label: '采购',
            icon: <ShoppingCartOutlined />,
            children: [
              ...(has(user, 'purchase_requisition:view')
                ? [{ key: 'purchase-requisitions', label: '请购单' }]
                : []),
              { key: 'purchase-orders', label: '采购订单' },
              ...(has(user, 'receipt:create')
                ? [{ key: 'receiving', label: '收货验收' }]
                : []),
            ],
          },
        ]
      : []),
    ...(has(user, 'stock:view')
      ? [{ key: 'inventory', label: '库存与批次', icon: <DatabaseOutlined /> }]
      : []),
    ...(has(user, 'workorder:view') || has(user, 'bom:view')
      ? [{ key: 'production', label: '生产与 BOM', icon: <ToolOutlined /> }]
      : []),
    ...(has(user, 'quality:view')
      ? [{ key: 'quality', label: '质量管理', icon: <ExperimentOutlined /> }]
      : []),
    ...(has(user, 'sales:read') || has(user, 'customer:read')
      ? [{ key: 'sales', label: '销售与客户', icon: <ShopOutlined /> }]
      : []),
    ...(has(user, 'user:read') || has(user, 'role:read')
      ? [{ key: 'admin', label: '权限管理', icon: <SafetyCertificateOutlined /> }]
      : []),
  ];

  // Phone tier bottom tab bar: one entry per top-level item; groups open a
  // bottom drawer listing their children instead of navigating directly.
  const tabItems: MenuProps['items'] = (menuItems ?? [])
    .filter((item) => item && 'key' in item)
    .map((item) => {
      const it = item as { key: string; label: ReactNode; icon?: ReactNode };
      return { key: it.key, label: it.label, icon: it.icon };
    });
  const activeTab =
    page === 'home'
      ? 'home'
      : page === 'admin'
        ? 'admin'
        : page.startsWith('purchase-')
          ? 'purchase'
          : 'master-data';
  const tabGroupChildren =
    tabGroup === 'master-data'
      ? masterDataChildren
      : tabGroup === 'purchase'
        ? [
            ...(has(user, 'purchase_requisition:view')
              ? [{ key: 'purchase-requisitions', label: '请购单' }]
              : []),
            { key: 'purchase-orders', label: '采购订单' },
          ]
        : [];

  const logoutButton =
    tier === 'full' ? (
      <Button size="small" onClick={onLogout}>
        退出登录
      </Button>
    ) : (
      <Tooltip title="退出登录">
        <Button
          size="small"
          aria-label="退出登录"
          icon={<LogoutOutlined />}
          onClick={onLogout}
        />
      </Tooltip>
    );

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Header
        className="nx-header"
        style={{ display: 'flex', alignItems: 'center', gap: 12 }}
      >
        <Logo showWordmark={tier !== 'phone'} />
        {tier === 'full' && <Tag color="gold">一期 · 模块 1 已上线</Tag>}
        <span style={{ flex: 1 }} />
        {tier !== 'phone' && (
          <Text
            style={{
              color: 'var(--nx-text)',
              maxWidth: tier === 'rail' ? 140 : undefined,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {user.displayName}（{user.username}）
          </Text>
        )}
        {tier === 'full' &&
          user.roles.map((r) => (
            <Tag key={r} color="blue">
              {r}
            </Tag>
          ))}
        <ThemeToggle />
        {logoutButton}
      </Header>
      <Layout>
        {tier !== 'phone' && (
          <Sider
            theme={mode}
            width={tier === 'full' ? 232 : 76}
            style={{ background: 'var(--nx-surface)' }}
          >
            <Menu
              mode="inline"
              inlineCollapsed={tier === 'rail'}
              selectedKeys={[page]}
              items={menuItems}
              onClick={(e) => setPage(e.key as PageKey)}
            />
          </Sider>
        )}
        <Content style={{ padding: tier === 'phone' ? '24px 24px 88px' : 24 }}>
          {page === 'home' && (
            <Card title="工作台">
              <Paragraph>
                登录与权限（RBAC）模块已就绪。左侧菜单按你拥有的权限码显示；
                真正的拦截在后端执行，前端隐藏只是体验。
              </Paragraph>
              <Paragraph type="secondary">
                API 状态：
                {health ? (
                  <Text code>
                    {health.service} v{health.version} · {health.status}
                  </Text>
                ) : (
                  <Text type="danger">未连通</Text>
                )}
              </Paragraph>
              <Paragraph type="secondary" style={{ marginBottom: 0 }}>
                我的权限码（{user.permissions.length}）：{user.permissions.join('、') || '无'}
              </Paragraph>
            </Card>
          )}
          {page === 'materials' && <MaterialsPage user={user} />}
          {page === 'products' && <ProductsPage user={user} />}
          {page === 'suppliers' && <SuppliersPage user={user} />}
          {page === 'manufacturers' && <ManufacturersPage user={user} />}
          {page === 'enterprises' && <EnterprisesPage user={user} />}
          {page === 'billing' && <BillingPage user={user} />}
          {page === 'dictionaries' && <DictionariesPage user={user} />}
          {page === 'foundation' && <FoundationPage user={user} />}
          {page === 'inventory' && <InventoryPage user={user} />}
          {page === 'receiving' && <ReceivingPage user={user} />}
          {page === 'production' && <ProductionPage />}
          {page === 'quality' && <QualityPage />}
          {page === 'sales' && <SalesPage />}
          {page === 'purchase-orders' && <PurchaseOrdersPage user={user} />}
          {page === 'purchase-requisitions' && <PurchaseRequisitionsPage user={user} />}
          {page === 'admin' && <AdminPage user={user} />}
        </Content>
      </Layout>
      {tier === 'phone' && (
        <>
          <nav className="nx-tabbar" aria-label="主导航">
            <Menu
              mode="horizontal"
              selectedKeys={[activeTab]}
              items={tabItems}
              onClick={(e) => {
                if (e.key === 'master-data' || e.key === 'purchase') {
                  setTabGroup(e.key);
                } else {
                  setPage(e.key as PageKey);
                }
              }}
            />
          </nav>
          {tabGroup !== null && (
            <>
              {/* Custom bottom sheet instead of antd Drawer: Drawer locks
                  body scroll, the page scrollbar disappears and the whole
                  layout shifts width. This sheet never touches body scroll,
                  so the background stays exactly where it was. */}
              <div className="nx-sheet-mask" onClick={() => setTabGroup(null)} />
              <div className="nx-sheet" role="dialog" aria-label={tabGroup === 'master-data' ? '基础资料' : '采购'}>
                <div className="nx-sheet-title">{tabGroup === 'master-data' ? '基础资料' : '采购'}</div>
                <Space direction="vertical" size={8} style={{ width: '100%' }}>
                  {tabGroupChildren.map((child) => (
                    <Button
                      key={child.key}
                      block
                      size="large"
                      type={page === child.key ? 'primary' : 'default'}
                      onClick={() => {
                        setPage(child.key as PageKey);
                        setTabGroup(null);
                      }}
                    >
                      {child.label}
                    </Button>
                  ))}
                </Space>
              </div>
            </>
          )}
        </>
      )}
    </Layout>
  );
}

function LoginPage({
  health,
  onLoggedIn,
}: {
  health: HealthStatus | null;
  onLoggedIn: (user: SessionUser) => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const onFinish = async (values: { username: string; password: string }) => {
    setSubmitting(true);
    try {
      const data = await login(values.username, values.password);
      void message.success('登录成功');
      onLoggedIn(data.user);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '登录失败');
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Content
        style={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-start', padding: '48px 16px' }}
      >
        <Card style={{ width: 'min(380px, calc(100vw - 32px))' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 16,
            }}
          >
            <Logo />
            <ThemeToggle />
          </div>
          <Title level={3} style={{ marginTop: 0 }}>
            登录
          </Title>
          <Form layout="vertical" onFinish={onFinish}>
            <Form.Item label="用户名" name="username" rules={[{ required: true }]}>
              <Input placeholder="admin" autoComplete="username" />
            </Form.Item>
            <Form.Item label="密码" name="password" rules={[{ required: true }]}>
              <Input.Password placeholder="••••••••" autoComplete="current-password" />
            </Form.Item>
            <Button type="primary" htmlType="submit" block loading={submitting}>
              登录
            </Button>
          </Form>
          <Paragraph type="secondary" style={{ marginTop: 16, marginBottom: 0 }}>
            API 状态：{health ? <Text code>{health.status}</Text> : <Text type="danger">未连通</Text>}
          </Paragraph>
        </Card>
      </Content>
    </Layout>
  );
}

function ChangePasswordPage({
  username,
  onChanged,
  onLogout,
}: {
  username: string;
  onChanged: () => void;
  onLogout: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const onFinish = async (values: { currentPassword: string; newPassword: string }) => {
    setSubmitting(true);
    try {
      await changePassword(values.currentPassword, values.newPassword);
      void message.success('密码已修改，请用新密码重新登录');
      onChanged();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '修改失败');
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Content
        style={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-start', padding: '48px 16px' }}
      >
        <Card style={{ width: 'min(400px, calc(100vw - 32px))' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 16,
            }}
          >
            <Logo />
            <ThemeToggle />
          </div>
          <Title level={3} style={{ marginTop: 0 }}>
            首次登录：修改密码
          </Title>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            message={`账号 ${username} 正在使用初始密码，必须先修改密码才能进入系统。`}
          />
          <Form layout="vertical" onFinish={onFinish}>
            <Form.Item label="当前（初始）密码" name="currentPassword" rules={[{ required: true }]}>
              <Input.Password autoComplete="current-password" />
            </Form.Item>
            <Form.Item
              label="新密码（至少 8 位）"
              name="newPassword"
              rules={[{ required: true, min: 8 }]}
            >
              <Input.Password autoComplete="new-password" />
            </Form.Item>
            <Space>
              <Button type="primary" htmlType="submit" loading={submitting}>
                修改密码
              </Button>
              <Button onClick={onLogout}>退出登录</Button>
            </Space>
          </Form>
        </Card>
      </Content>
    </Layout>
  );
}

function ProductsPage({ user }: { user: SessionUser }) {
  const [rows, setRows] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchProducts();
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

  const onCreate = async (values: { sku: string; name: string; unit: string; spec?: string }) => {
    try {
      await createProduct(values);
      void message.success('商品已创建');
      setOpen(false);
      await reload();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '创建失败');
    }
  };

  return (
    <Card
      title="商品（基础资料 · 最小版）"
      extra={
        has(user, 'product:create') ? (
          <Button type="primary" onClick={() => setOpen(true)}>
            新建商品
          </Button>
        ) : undefined
      }
    >
      <DataTable
        rowKey="id"
        loading={loading}
        dataSource={rows}
        columns={[
          { title: 'SKU', dataIndex: 'sku', width: 150 },
          { title: '名称', dataIndex: 'name', width: 220 },
          { title: '规格', dataIndex: 'spec', width: 180, render: (v: string | null) => v ?? '—' },
          { title: '单位', dataIndex: 'unit', width: 90 },
          {
            title: '状态',
            dataIndex: 'status',
            width: 90,
            render: (v: string) => (
              <Tag color={v === 'enabled' ? 'green' : 'red'}>
                {v === 'enabled' ? '启用' : '停用'}
              </Tag>
            ),
          },
        ]}
      />
      <Modal title="新建商品" open={open} footer={null} width="min(520px, calc(100vw - 32px))" onCancel={() => setOpen(false)}>
        <Form layout="vertical" onFinish={onCreate}>
          <Form.Item label="SKU" name="sku" rules={[{ required: true }]}>
            <Input placeholder="如 CCL-001" />
          </Form.Item>
          <Form.Item label="名称" name="name" rules={[{ required: true }]}>
            <Input placeholder="商品名称" />
          </Form.Item>
          <Form.Item label="规格" name="spec">
            <Input placeholder="可选" />
          </Form.Item>
          <Form.Item label="单位" name="unit" rules={[{ required: true }]}>
            <Input placeholder="如 张 / kg / 卷" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block>
            创建
          </Button>
        </Form>
      </Modal>
    </Card>
  );
}

function AdminPage({ user }: { user: SessionUser }) {
  const [users, setUsers] = useState<UserView[]>([]);
  const [roles, setRoles] = useState<RoleView[]>([]);
  const [permissions, setPermissions] = useState<{ code: string; name: string; module: string }[]>(
    [],
  );
  const [loading, setLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [permRole, setPermRole] = useState<RoleView | null>(null);
  const [permSelection, setPermSelection] = useState<string[]>([]);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [u, r, p] = await Promise.all([fetchUsers(), fetchRoles(), fetchPermissions()]);
      setUsers(u.list);
      setRoles(r);
      setPermissions(p);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const permissionOptions = useMemo(
    () => permissions.map((p) => ({ label: `${p.name}（${p.code}）`, value: p.code })),
    [permissions],
  );

  const toggleStatus = async (record: UserView) => {
    try {
      await updateUser(record.id, {
        status: record.status === 'enabled' ? 'disabled' : 'enabled',
      });
      void message.success('已更新');
      await reload();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '更新失败');
    }
  };

  const onCreateUser = async (values: {
    username: string;
    displayName: string;
    password: string
    roleCodes: string[];
  }) => {
    try {
      await createUser(values);
      void message.success('用户已创建（首次登录需改密）');
      setCreateOpen(false);
      await reload();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '创建失败');
    }
  };

  const onSavePermissions = async () => {
    if (!permRole) return;
    try {
      await updateRolePermissions(permRole.id, permSelection);
      void message.success('角色权限已更新');
      setPermRole(null);
      await reload();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '更新失败');
    }
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card
        title="用户"
        extra={
          has(user, 'user:create') ? (
            <Button type="primary" onClick={() => setCreateOpen(true)}>
              新建用户
            </Button>
          ) : undefined
        }
      >
        <DataTable
          rowKey="id"
          loading={loading}
          dataSource={users}
          columns={[
            { title: '用户名', dataIndex: 'username', width: 150 },
            { title: '姓名', dataIndex: 'displayName', width: 150 },
            {
              title: '角色',
              dataIndex: 'roles',
              width: 240,
              ellipsis: false,
              render: (v: string[]) => v.map((r) => <Tag key={r}>{r}</Tag>),
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 90,
              render: (v: string) => (
                <Tag color={v === 'enabled' ? 'green' : 'red'}>
                  {v === 'enabled' ? '启用' : '停用'}
                </Tag>
              ),
            },
            {
              title: '操作',
              width: 100,
              ellipsis: false,
              render: (_: unknown, record: UserView) =>
                has(user, 'user:update') ? (
                  <Button
                    size="small"
                    danger={record.status === 'enabled'}
                    onClick={() => void toggleStatus(record)}
                  >
                    {record.status === 'enabled' ? '停用' : '启用'}
                  </Button>
                ) : null,
            },
          ]}
        />
      </Card>

      <Card title="角色与权限分配">
        <DataTable
          rowKey="id"
          loading={loading}
          dataSource={roles}
          columns={[
            { title: '角色码', dataIndex: 'code', width: 150 },
            { title: '名称', dataIndex: 'name', width: 150 },
            {
              title: '说明',
              dataIndex: 'description',
              width: 280,
              render: (v: string | null) => v ?? '—',
            },
            {
              title: '权限数',
              width: 90,
              render: (_: unknown, record: RoleView) => record.permissions.length,
            },
            {
              title: '操作',
              width: 110,
              ellipsis: false,
              render: (_: unknown, record: RoleView) =>
                has(user, 'role:update') ? (
                  <Button
                    size="small"
                    onClick={() => {
                      setPermRole(record);
                      setPermSelection(record.permissions);
                    }}
                  >
                    分配权限
                  </Button>
                ) : null,
            },
          ]}
        />
      </Card>

      <Modal title="新建用户" open={createOpen} footer={null} width="min(520px, calc(100vw - 32px))" onCancel={() => setCreateOpen(false)}>
        <Form layout="vertical" onFinish={onCreateUser}>
          <Form.Item label="用户名" name="username" rules={[{ required: true, min: 3 }]}>
            <Input />
          </Form.Item>
          <Form.Item label="姓名" name="displayName" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="初始密码（至少 8 位）" name="password" rules={[{ required: true, min: 8 }]}>
            <Input.Password />
          </Form.Item>
          <Form.Item label="角色" name="roleCodes" rules={[{ required: true }]}>
            <Select
              mode="multiple"
              options={roles.map((r) => ({ label: `${r.name}（${r.code}）`, value: r.code }))}
            />
          </Form.Item>
          <Button type="primary" htmlType="submit" block>
            创建
          </Button>
        </Form>
      </Modal>

      <Modal
        title={permRole ? `分配权限：${permRole.name}（${permRole.code}）` : ''}
        open={!!permRole}
        onCancel={() => setPermRole(null)}
        onOk={() => void onSavePermissions()}
        width="min(720px, calc(100vw - 32px))"
      >
        <Checkbox.Group
          options={permissionOptions}
          value={permSelection}
          onChange={(values) => setPermSelection(values as string[])}
          style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}
        />
      </Modal>
    </Space>
  );
}
