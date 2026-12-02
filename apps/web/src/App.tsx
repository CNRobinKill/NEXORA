import { useEffect, useState } from 'react';
import { Alert, Button, Card, Form, Input, Layout, Tag, Typography, message } from 'antd';
import { fetchHealth, type HealthStatus } from './api';

const { Header, Content } = Layout;
const { Title, Paragraph, Text } = Typography;

type HealthState =
  | { kind: 'loading' }
  | { kind: 'ok'; data: HealthStatus }
  | { kind: 'error'; error: string };

/**
 * Skeleton shell: a login placeholder page (auth is NOT implemented yet)
 * plus a live panel showing the result of calling GET /api/v1/health,
 * which proves the web -> api wiring end to end.
 */
export default function App() {
  const [health, setHealth] = useState<HealthState>({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    fetchHealth(controller.signal)
      .then((data) => setHealth({ kind: 'ok', data }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setHealth({ kind: 'error', error: err instanceof Error ? err.message : String(err) });
      });
    return () => controller.abort();
  }, []);

  const onLoginPlaceholder = () => {
    void message.info('登录尚未实现：这是骨架占位页，RBAC 模块将在一期第一个模块中落地。');
  };

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Header style={{ display: 'flex', alignItems: 'center' }}>
        <Text style={{ color: '#fff', fontSize: 18, fontWeight: 600 }}>NEXORA</Text>
        <Tag color="gold" style={{ marginLeft: 12 }}>
          一期 · Web 骨架
        </Tag>
      </Header>
      <Content style={{ padding: 24, display: 'flex', gap: 24, flexWrap: 'wrap' }}>
        <Card style={{ width: 380, alignSelf: 'flex-start' }}>
          <Title level={3} style={{ marginTop: 0 }}>
            登录
          </Title>
          <Paragraph type="secondary">
            占位页面：账号、JWT 与权限校验将在「登录与权限（RBAC）」模块中实现。
          </Paragraph>
          <Form layout="vertical" onFinish={onLoginPlaceholder}>
            <Form.Item label="用户名" name="username">
              <Input placeholder="admin" autoComplete="username" />
            </Form.Item>
            <Form.Item label="密码" name="password">
              <Input.Password placeholder="••••••••" autoComplete="current-password" />
            </Form.Item>
            <Button type="primary" htmlType="submit" block>
              登录（未实现）
            </Button>
          </Form>
        </Card>

        <Card title="API 健康检查" style={{ width: 420, alignSelf: 'flex-start' }}>
          {health.kind === 'loading' && <Text type="secondary">正在调用 /api/v1/health …</Text>}
          {health.kind === 'ok' && (
            <>
              <Alert type="success" showIcon message="API 已连通" style={{ marginBottom: 12 }} />
              <Paragraph style={{ marginBottom: 4 }}>
                服务：<Text code>{health.data.service}</Text> 版本：{' '}
                <Text code>{health.data.version}</Text>
              </Paragraph>
              <Paragraph style={{ marginBottom: 4 }}>
                状态：<Text code>{health.data.status}</Text> 运行时长：{' '}
                <Text code>{health.data.uptimeSeconds}s</Text>
              </Paragraph>
              <Paragraph style={{ marginBottom: 0 }}>
                时间：<Text code>{health.data.timestamp}</Text>
              </Paragraph>
            </>
          )}
          {health.kind === 'error' && (
            <Alert
              type="error"
              showIcon
              message="API 未连通"
              description={`调用 /api/v1/health 失败：${health.error}。请确认 api 已启动（本地开发见仓库 README）。`}
            />
          )}
        </Card>
      </Content>
    </Layout>
  );
}
