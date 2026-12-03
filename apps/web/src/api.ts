import type {
  ApiResponse,
  CreatePurchaseOrderRequest,
  DeliveryWarehouse,
  LoginResponse,
  Paginated,
  PermissionView,
  Product,
  PurchaseOrder,
  PurchaseOrderListItem,
  RoleView,
  Supplier,
  UserView,
} from '@nexora/shared';

export interface HealthStatus {
  status: string;
  service: string;
  version: string;
  uptimeSeconds: number;
  timestamp: string;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
const TOKEN_KEY = 'nexora_access_token';
const USER_KEY = 'nexora_user';

export type SessionUser = LoginResponse['user'];

export function loadSession(): { token: string; user: SessionUser } | null {
  const token = localStorage.getItem(TOKEN_KEY);
  const raw = localStorage.getItem(USER_KEY);
  if (!token || !raw) return null;
  try {
    return { token, user: JSON.parse(raw) as SessionUser };
  } catch {
    return null;
  }
}

export function saveSession(token: string, user: SessionUser): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function unwrap<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as ApiResponse<T> | null;
  if (!res.ok || !body || body.code !== 0) {
    throw new Error(body?.message || `HTTP ${res.status}`);
  }
  return body.data;
}

/**
 * Authenticated fetch. On a 401 it tries one silent refresh (the refresh
 * token lives in an httpOnly cookie) and retries the request once.
 */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const session = loadSession();
  const headers = new Headers(init.headers);
  if (session) headers.set('Authorization', `Bearer ${session.token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers, credentials: 'include' });
  if (res.status === 401 && session) {
    const refreshed = await tryRefresh();
    if (refreshed) return apiFetch(path, init);
    clearSession();
  }
  return unwrap<T>(res);
}

async function tryRefresh(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) return false;
    const body = (await res.json()) as ApiResponse<LoginResponse>;
    if (body.code !== 0) return false;
    saveSession(body.data.accessToken, body.data.user);
    return true;
  } catch {
    return false;
  }
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthStatus> {
  const res = await fetch(`${API_BASE}/api/v1/health`, { signal });
  return unwrap<HealthStatus>(res);
}

export async function login(username: string, password: string): Promise<LoginResponse> {
  const res = await fetch(`${API_BASE}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ username, password }),
  });
  const data = await unwrap<LoginResponse>(res);
  saveSession(data.accessToken, data.user);
  return data;
}

export async function logout(): Promise<void> {
  try {
    await apiFetch('/api/v1/auth/logout', { method: 'POST' });
  } catch {
    // Session is cleared locally regardless of the server result.
  }
  clearSession();
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await apiFetch('/api/v1/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  // The server revokes refresh tokens on password change; force a fresh login.
  clearSession();
}

export async function fetchProducts(): Promise<Paginated<Product>> {
  return apiFetch<Paginated<Product>>('/api/v1/products?page=1&pageSize=100');
}

export async function createProduct(input: {
  sku: string;
  name: string;
  unit: string;
  spec?: string;
}): Promise<Product> {
  return apiFetch<Product>('/api/v1/products', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchUsers(): Promise<Paginated<UserView>> {
  return apiFetch<Paginated<UserView>>('/api/v1/users?page=1&pageSize=100');
}

export async function createUser(input: {
  username: string;
  displayName: string;
  password: string;
  roleCodes: string[];
}): Promise<UserView> {
  return apiFetch<UserView>('/api/v1/users', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateUser(
  id: string,
  input: { displayName?: string; status?: 'enabled' | 'disabled'; roleCodes?: string[] },
): Promise<UserView> {
  return apiFetch<UserView>(`/api/v1/users/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function fetchSuppliers(): Promise<Paginated<Supplier>> {
  return apiFetch<Paginated<Supplier>>('/api/v1/suppliers?page=1&pageSize=100&status=enabled');
}

export async function fetchDeliveryWarehouses(): Promise<Paginated<DeliveryWarehouse>> {
  return apiFetch<Paginated<DeliveryWarehouse>>(
    '/api/v1/delivery-warehouses?page=1&pageSize=100&status=enabled',
  );
}

export async function fetchPurchaseOrders(): Promise<Paginated<PurchaseOrderListItem>> {
  return apiFetch<Paginated<PurchaseOrderListItem>>('/api/v1/purchase-orders?page=1&pageSize=100');
}

export async function fetchPurchaseOrder(id: string): Promise<PurchaseOrder> {
  return apiFetch<PurchaseOrder>(`/api/v1/purchase-orders/${id}`);
}

export async function createPurchaseOrder(
  input: CreatePurchaseOrderRequest,
): Promise<PurchaseOrder> {
  return apiFetch<PurchaseOrder>('/api/v1/purchase-orders', {
    method: 'POST',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify(input),
  });
}

export async function fetchRoles(): Promise<RoleView[]> {
  return apiFetch<RoleView[]>('/api/v1/roles');
}

export async function fetchPermissions(): Promise<PermissionView[]> {
  return apiFetch<PermissionView[]>('/api/v1/permissions');
}

export async function updateRolePermissions(
  roleId: string,
  permissionCodes: string[],
): Promise<RoleView> {
  return apiFetch<RoleView>(`/api/v1/roles/${roleId}/permissions`, {
    method: 'PATCH',
    body: JSON.stringify({ permissionCodes }),
  });
}
