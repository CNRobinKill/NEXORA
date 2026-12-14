import type {
  ActivateEnterpriseEntityRequest,
  ApiResponse,
  ApprovePurchaseRequisitionRequest,
  AvailablePrLine,
  BillingProfile,
  CreateArchiveResult,
  CreateBillingProfileRequest,
  CreateDeliveryWarehouseRequest,
  CreateDictionaryOptionRequest,
  CreateDictionaryOptionResult,
  CreateEnterpriseEntityRequest,
  CreateManufacturerRequest,
  CreatePurchaseOrderRequest,
  CreatePurchaseRequisitionRequest,
  CreateSupplierRequest,
  DeliveryWarehouse,
  DictionaryOption,
  DictionaryOptionCheckResult,
  EnterpriseEntity,
  LoginResponse,
  Manufacturer,
  Material,
  MaterialAttributeField,
  MaterialDuplicateCheckResult,
  MaterialGroup,
  CreateMaterialGroupRequest,
  CreateMaterialRequest,
  ApproveMaterialRequest,
  UpdateCategoryProfileRequest,
  UpdateMaterialGroupRequest,
  UpdateMaterialRequest,
  PurchaseCategoryProfile,
  OptionType,
  Paginated,
  PermissionView,
  Product,
  PurchaseOrder,
  PurchaseOrderListItem,
  PurchaseRequisition,
  PurchaseRequisitionListItem,
  RoleView,
  Supplier,
  UpdateBillingProfileRequest,
  UpdateDeliveryWarehouseRequest,
  UpdateDictionaryOptionRequest,
  UpdateEnterpriseEntityRequest,
  UpdateManufacturerRequest,
  UpdateSupplierRequest,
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

export async function submitPurchaseOrder(id: string): Promise<PurchaseOrder> {
  return apiFetch<PurchaseOrder>(`/api/v1/purchase-orders/${id}/submit`, { method: 'POST' });
}

export async function cancelPurchaseOrder(id: string): Promise<PurchaseOrder> {
  return apiFetch<PurchaseOrder>(`/api/v1/purchase-orders/${id}/cancel`, { method: 'POST' });
}

// ------------------------------------------------------------- dictionaries
export async function fetchOptionTypes(): Promise<OptionType[]> {
  return apiFetch<OptionType[]>('/api/v1/option-types');
}

export async function updateOptionType(
  code: string,
  allowInlineCreate: boolean,
): Promise<OptionType> {
  return apiFetch<OptionType>(`/api/v1/option-types/${code}`, {
    method: 'PATCH',
    body: JSON.stringify({ allowInlineCreate }),
  });
}

export async function fetchDictionaryOptions(
  typeCode: string,
  status?: 'enabled' | 'disabled',
): Promise<Paginated<DictionaryOption>> {
  const statusQuery = status ? `&status=${status}` : '';
  return apiFetch<Paginated<DictionaryOption>>(
    `/api/v1/dictionaries/${typeCode}/options?page=1&pageSize=100${statusQuery}`,
  );
}

export async function checkDictionaryOption(
  typeCode: string,
  label: string,
): Promise<DictionaryOptionCheckResult> {
  return apiFetch<DictionaryOptionCheckResult>(
    `/api/v1/dictionaries/${typeCode}/options/check?label=${encodeURIComponent(label)}`,
  );
}

export async function createDictionaryOption(
  typeCode: string,
  input: CreateDictionaryOptionRequest,
): Promise<CreateDictionaryOptionResult> {
  return apiFetch<CreateDictionaryOptionResult>(`/api/v1/dictionaries/${typeCode}/options`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateDictionaryOption(
  typeCode: string,
  id: string,
  input: UpdateDictionaryOptionRequest,
): Promise<DictionaryOption> {
  return apiFetch<DictionaryOption>(`/api/v1/dictionaries/${typeCode}/options/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

// ------------------------------------------------------- archive master data
/** Maintenance view: every supplier, including disabled ones. */
export async function fetchAllSuppliers(): Promise<Paginated<Supplier>> {
  return apiFetch<Paginated<Supplier>>('/api/v1/suppliers?page=1&pageSize=100');
}

export async function createSupplier(
  input: CreateSupplierRequest,
): Promise<CreateArchiveResult<Supplier>> {
  return apiFetch<CreateArchiveResult<Supplier>>('/api/v1/suppliers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateSupplier(
  id: string,
  input: UpdateSupplierRequest,
): Promise<Supplier> {
  return apiFetch<Supplier>(`/api/v1/suppliers/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function fetchManufacturers(): Promise<Paginated<Manufacturer>> {
  return apiFetch<Paginated<Manufacturer>>('/api/v1/manufacturers?page=1&pageSize=100');
}

export async function fetchEnabledManufacturers(): Promise<Paginated<Manufacturer>> {
  return apiFetch<Paginated<Manufacturer>>(
    '/api/v1/manufacturers?page=1&pageSize=100&status=enabled',
  );
}

export async function createManufacturer(
  input: CreateManufacturerRequest,
): Promise<CreateArchiveResult<Manufacturer>> {
  return apiFetch<CreateArchiveResult<Manufacturer>>('/api/v1/manufacturers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateManufacturer(
  id: string,
  input: UpdateManufacturerRequest,
): Promise<Manufacturer> {
  return apiFetch<Manufacturer>(`/api/v1/manufacturers/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function fetchAllDeliveryWarehouses(): Promise<Paginated<DeliveryWarehouse>> {
  return apiFetch<Paginated<DeliveryWarehouse>>(
    '/api/v1/delivery-warehouses?page=1&pageSize=100',
  );
}

export async function createDeliveryWarehouse(
  input: CreateDeliveryWarehouseRequest,
): Promise<CreateArchiveResult<DeliveryWarehouse>> {
  return apiFetch<CreateArchiveResult<DeliveryWarehouse>>('/api/v1/delivery-warehouses', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateDeliveryWarehouse(
  id: string,
  input: UpdateDeliveryWarehouseRequest,
): Promise<DeliveryWarehouse> {
  return apiFetch<DeliveryWarehouse>(`/api/v1/delivery-warehouses/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

// ------------------------------------------- enterprise entities + billing
/** Maintenance view: every enterprise entity, including disabled ones. */
export async function fetchAllEnterpriseEntities(): Promise<Paginated<EnterpriseEntity>> {
  return apiFetch<Paginated<EnterpriseEntity>>('/api/v1/enterprise-entities?page=1&pageSize=100');
}

export async function fetchEnterpriseEntities(): Promise<Paginated<EnterpriseEntity>> {
  return apiFetch<Paginated<EnterpriseEntity>>(
    '/api/v1/enterprise-entities?page=1&pageSize=100&status=enabled',
  );
}

export async function createEnterpriseEntity(
  input: CreateEnterpriseEntityRequest,
): Promise<CreateArchiveResult<EnterpriseEntity>> {
  return apiFetch<CreateArchiveResult<EnterpriseEntity>>('/api/v1/enterprise-entities', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateEnterpriseEntity(
  id: string,
  input: UpdateEnterpriseEntityRequest,
): Promise<EnterpriseEntity> {
  return apiFetch<EnterpriseEntity>(`/api/v1/enterprise-entities/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

/**
 * Make an entity the single active （可用） subject (design 2026-12-11).
 * The server re-checks `confirmName` against the entity's full name and
 * refuses with 400 on mismatch; the UI only enables its confirm button
 * once the typed name matches.
 */
export async function activateEnterpriseEntity(
  id: string,
  input: ActivateEnterpriseEntityRequest,
): Promise<EnterpriseEntity> {
  return apiFetch<EnterpriseEntity>(`/api/v1/enterprise-entities/${id}/activate`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** Maintenance view: every billing profile, including disabled ones. */
export async function fetchBillingProfiles(): Promise<Paginated<BillingProfile>> {
  return apiFetch<Paginated<BillingProfile>>('/api/v1/billing-profiles?page=1&pageSize=100');
}

export async function createBillingProfile(
  input: CreateBillingProfileRequest,
): Promise<CreateArchiveResult<BillingProfile>> {
  return apiFetch<CreateArchiveResult<BillingProfile>>('/api/v1/billing-profiles', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateBillingProfile(
  id: string,
  input: UpdateBillingProfileRequest,
): Promise<BillingProfile> {
  return apiFetch<BillingProfile>(`/api/v1/billing-profiles/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

// ------------------------------------------------------ purchase requisitions
export async function fetchPurchaseRequisitions(): Promise<
  Paginated<PurchaseRequisitionListItem>
> {
  return apiFetch<Paginated<PurchaseRequisitionListItem>>(
    '/api/v1/purchase-requisitions?page=1&pageSize=100',
  );
}

export async function fetchPurchaseRequisition(id: string): Promise<PurchaseRequisition> {
  return apiFetch<PurchaseRequisition>(`/api/v1/purchase-requisitions/${id}`);
}

export async function createPurchaseRequisition(
  input: CreatePurchaseRequisitionRequest,
): Promise<PurchaseRequisition> {
  return apiFetch<PurchaseRequisition>('/api/v1/purchase-requisitions', {
    method: 'POST',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify(input),
  });
}

export async function submitPurchaseRequisition(id: string): Promise<PurchaseRequisition> {
  return apiFetch<PurchaseRequisition>(`/api/v1/purchase-requisitions/${id}/submit`, {
    method: 'POST',
  });
}

export async function approvePurchaseRequisition(
  id: string,
  input: ApprovePurchaseRequisitionRequest,
): Promise<PurchaseRequisition> {
  return apiFetch<PurchaseRequisition>(`/api/v1/purchase-requisitions/${id}/approve`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function closePrRemaining(
  id: string,
  itemId: string,
): Promise<PurchaseRequisition> {
  return apiFetch<PurchaseRequisition>(
    `/api/v1/purchase-requisitions/${id}/items/${itemId}/close-remaining`,
    { method: 'POST' },
  );
}

export async function fetchAvailablePrLines(): Promise<AvailablePrLine[]> {
  return apiFetch<AvailablePrLine[]>('/api/v1/purchase-requisitions/available-lines');
}

/**
 * Authenticated file download (document PDFs, design 2026-12-06 §3).
 * The server generates the PDF from persisted values; the browser just
 * saves it under the document-number filename.
 */
async function downloadFile(path: string, filename: string): Promise<void> {
  const session = loadSession();
  const headers = new Headers();
  if (session) headers.set('Authorization', `Bearer ${session.token}`);
  const res = await fetch(`${API_BASE}${path}`, { headers, credentials: 'include' });
  if (res.status === 401 && session) {
    const refreshed = await tryRefresh();
    if (refreshed) return downloadFile(path, filename);
    clearSession();
  }
  if (!res.ok) throw new Error(`下载失败（HTTP ${res.status}）`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function downloadPurchaseOrderPdf(id: string, poNo: string): Promise<void> {
  return downloadFile(`/api/v1/purchase-orders/${id}/pdf`, `${poNo}.pdf`);
}

export async function downloadPurchaseRequisitionPdf(id: string, prNo: string): Promise<void> {
  return downloadFile(`/api/v1/purchase-requisitions/${id}/pdf`, `${prNo}.pdf`);
}

// --------------------------------------------------------- material master data
export async function fetchMaterials(params?: {
  keyword?: string;
  status?: string;
  category?: string;
}): Promise<Paginated<Material>> {
  const q = new URLSearchParams({ page: '1', pageSize: '200' });
  if (params?.keyword) q.set('keyword', params.keyword);
  if (params?.status) q.set('status', params.status);
  if (params?.category) q.set('category', params.category);
  return apiFetch<Paginated<Material>>(`/api/v1/materials?${q.toString()}`);
}

/** Selector source for PR/PO line editors: active materials only. */
export async function fetchActiveMaterials(): Promise<Material[]> {
  return apiFetch<Material[]>('/api/v1/materials/active');
}

export async function fetchMaterial(id: string): Promise<Material> {
  return apiFetch<Material>(`/api/v1/materials/${id}`);
}

export async function createMaterial(input: CreateMaterialRequest): Promise<Material> {
  return apiFetch<Material>('/api/v1/materials', {
    method: 'POST',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify(input),
  });
}

export async function updateMaterial(id: string, input: UpdateMaterialRequest): Promise<Material> {
  return apiFetch<Material>(`/api/v1/materials/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function submitMaterial(id: string): Promise<Material> {
  return apiFetch<Material>(`/api/v1/materials/${id}/submit`, { method: 'POST' });
}

export async function approveMaterial(
  id: string,
  input: ApproveMaterialRequest,
): Promise<Material> {
  return apiFetch<Material>(`/api/v1/materials/${id}/approve`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deleteMaterial(id: string): Promise<{ id: string; deleted: boolean }> {
  return apiFetch<{ id: string; deleted: boolean }>(`/api/v1/materials/${id}`, {
    method: 'DELETE',
  });
}

export async function checkMaterialDuplicate(params: {
  name: string;
  specModel?: string;
  manufacturerId?: string;
  excludeId?: string;
}): Promise<MaterialDuplicateCheckResult> {
  const q = new URLSearchParams({ name: params.name });
  if (params.specModel) q.set('specModel', params.specModel);
  if (params.manufacturerId) q.set('manufacturerId', params.manufacturerId);
  if (params.excludeId) q.set('excludeId', params.excludeId);
  return apiFetch<MaterialDuplicateCheckResult>(
    `/api/v1/materials/check-duplicate?${q.toString()}`,
  );
}

export async function fetchMaterialProfiles(): Promise<PurchaseCategoryProfile[]> {
  return apiFetch<PurchaseCategoryProfile[]>('/api/v1/materials/profiles');
}

export async function updateMaterialProfile(
  category: string,
  input: UpdateCategoryProfileRequest,
): Promise<PurchaseCategoryProfile> {
  return apiFetch<PurchaseCategoryProfile>(`/api/v1/materials/profiles/${category}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function fetchMaterialGroups(category?: string): Promise<MaterialGroup[]> {
  const q = category ? `?category=${encodeURIComponent(category)}` : '';
  return apiFetch<MaterialGroup[]>(`/api/v1/materials/groups${q}`);
}

export async function createMaterialGroup(
  input: CreateMaterialGroupRequest,
): Promise<MaterialGroup> {
  return apiFetch<MaterialGroup>('/api/v1/materials/groups', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateMaterialGroup(
  id: string,
  input: UpdateMaterialGroupRequest,
): Promise<MaterialGroup> {
  return apiFetch<MaterialGroup>(`/api/v1/materials/groups/${id}`, {
    method: 'PATCH',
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

// ---------- Standard version batch 1: foundation ----------

export interface PlantView {
  id: string;
  plantCode: string;
  name: string;
  address: string | null;
  status: string;
  createdAt: string;
}

export interface LocationView {
  id: string;
  locationCode: string;
  warehouseId: string;
  warehouseName: string | null;
  plantId: string | null;
  zone: string | null;
  name: string | null;
  status: string;
  createdAt: string;
}

export interface NumberingRuleView {
  docType: string;
  prefix: string;
  seqLength: number;
  description: string | null;
}

export interface AttachmentView {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType: string | null;
  bizType: string;
  bizId: string | null;
  uploadedBy: string | null;
  createdAt: string;
}

export async function fetchPlants(): Promise<Paginated<PlantView>> {
  return apiFetch<Paginated<PlantView>>('/api/v1/plants?page=1&pageSize=100');
}

export async function createPlant(input: {
  plantCode: string;
  name: string;
  address?: string | null;
}): Promise<PlantView> {
  return apiFetch<PlantView>('/api/v1/plants', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updatePlant(
  id: string,
  input: Partial<{ plantCode: string; name: string; address: string | null; status: string }>,
): Promise<PlantView> {
  return apiFetch<PlantView>(`/api/v1/plants/${id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function fetchLocations(): Promise<Paginated<LocationView>> {
  return apiFetch<Paginated<LocationView>>('/api/v1/locations?page=1&pageSize=100');
}

export async function createLocation(input: {
  locationCode: string;
  warehouseId: string;
  plantId?: string | null;
  zone?: string | null;
  name?: string | null;
}): Promise<LocationView> {
  return apiFetch<LocationView>('/api/v1/locations', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateLocation(
  id: string,
  input: Partial<{
    locationCode: string;
    warehouseId: string;
    plantId: string | null;
    zone: string | null;
    name: string | null;
    status: string;
  }>,
): Promise<LocationView> {
  return apiFetch<LocationView>(`/api/v1/locations/${id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function fetchNumberingRules(): Promise<NumberingRuleView[]> {
  return apiFetch<NumberingRuleView[]>('/api/v1/numbering-rules');
}

export async function uploadAttachment(input: {
  fileName: string;
  mimeType?: string | null;
  contentBase64: string;
  bizType: string;
  bizId?: string | null;
}): Promise<AttachmentView> {
  return apiFetch<AttachmentView>('/api/v1/attachments', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchAttachments(
  bizType: string,
  bizId?: string,
): Promise<AttachmentView[]> {
  const q = bizId ? `?bizType=${bizType}&bizId=${bizId}` : `?bizType=${bizType}`;
  return apiFetch<AttachmentView[]>(`/api/v1/attachments${q}`);
}

// ---------- Standard version batch 2: lots & inventory ----------

export interface LotView {
  id: string;
  lotNo: string;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  sourceType: string;
  sourceDocNo: string | null;
  supplierId: string | null;
  supplierBatchNo: string | null;
  productionDate: string | null;
  expiryDate: string | null;
  retestDate: string | null;
  qcStatus: string;
  lotStatus: string;
  qtyOnHand: string;
  createdAt: string;
}

export interface BalanceView {
  id: string;
  warehouseId: string;
  warehouseName: string | null;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  lotId: string | null;
  lotNo: string | null;
  expiryDate: string | null;
  stockStatus: string;
  qtyOnHand: string;
  qtyReserved: string;
  qtyAvailable: string;
  uom: string;
}

export interface TxnView {
  id: string;
  txnNo: string;
  txnType: string;
  materialId: string;
  materialCode: string | null;
  lotId: string | null;
  lotNo: string | null;
  qty: string;
  uom: string;
  sourceDocType: string | null;
  sourceDocNo: string | null;
  createdAt: string;
}

export async function fetchLots(params = ''): Promise<Paginated<LotView>> {
  return apiFetch<Paginated<LotView>>(`/api/v1/lots?page=1&pageSize=100${params}`);
}

export async function createLot(input: Record<string, unknown>): Promise<LotView> {
  return apiFetch<LotView>('/api/v1/lots', { method: 'POST', body: JSON.stringify(input) });
}

export async function updateLot(
  id: string,
  input: Record<string, unknown>,
): Promise<LotView> {
  return apiFetch<LotView>(`/api/v1/lots/${id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function fetchBalances(params = ''): Promise<Paginated<BalanceView>> {
  return apiFetch<Paginated<BalanceView>>(
    `/api/v1/inventory/balances?page=1&pageSize=100${params}`,
  );
}

export async function fetchTransactions(params = ''): Promise<Paginated<TxnView>> {
  return apiFetch<Paginated<TxnView>>(
    `/api/v1/inventory/transactions?page=1&pageSize=100${params}`,
  );
}

export async function adjustStock(input: Record<string, unknown>): Promise<{ txnNo: string }> {
  return apiFetch<{ txnNo: string }>('/api/v1/inventory/adjust', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export interface TransferView {
  id: string;
  transferNo: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  transferDate: string;
  status: string;
  remarks: string | null;
  items: {
    id: string;
    materialId: string;
    materialCode: string | null;
    lotId: string | null;
    lotNo: string | null;
    qty: string;
    uom: string;
  }[];
}

export async function fetchTransfers(): Promise<Paginated<TransferView>> {
  return apiFetch<Paginated<TransferView>>('/api/v1/transfer-orders?page=1&pageSize=50');
}

export async function createTransfer(
  input: Record<string, unknown>,
): Promise<TransferView> {
  return apiFetch<TransferView>('/api/v1/transfer-orders', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function confirmTransfer(id: string): Promise<TransferView> {
  return apiFetch<TransferView>(`/api/v1/transfer-orders/${id}/confirm`, { method: 'POST' });
}

export interface StockCountView {
  id: string;
  countNo: string;
  warehouseId: string;
  countDate: string;
  status: string;
  remarks: string | null;
  items: {
    id: string;
    materialId: string;
    materialCode: string | null;
    lotId: string | null;
    lotNo: string | null;
    bookQty: string;
    actualQty: string | null;
    diffQty: string | null;
    diffReason: string | null;
  }[];
}

export async function fetchStockCounts(): Promise<Paginated<StockCountView>> {
  return apiFetch<Paginated<StockCountView>>('/api/v1/stock-counts?page=1&pageSize=50');
}

export async function createStockCount(
  input: Record<string, unknown>,
): Promise<StockCountView> {
  return apiFetch<StockCountView>('/api/v1/stock-counts', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchStockCount(id: string): Promise<StockCountView> {
  return apiFetch<StockCountView>(`/api/v1/stock-counts/${id}`);
}

export async function submitStockCount(
  id: string,
  items: { itemId: string; actualQty: string; diffReason?: string | null }[],
): Promise<StockCountView> {
  return apiFetch<StockCountView>(`/api/v1/stock-counts/${id}/submit`, {
    method: 'POST',
    body: JSON.stringify({ items }),
  });
}

// ---------- Standard version batch 3: receiving & supplier extras ----------

export interface GoodsReceiptView {
  id: string;
  grNo: string;
  poId: string;
  poNo: string | null;
  supplierId: string | null;
  receiptDate: string;
  deliveryNoteNo: string | null;
  warehouseId: string;
  status: string;
  remarks: string | null;
  items: {
    id: string;
    poItemId: string | null;
    materialId: string | null;
    materialCode: string | null;
    productName: string;
    qtyReceived: string;
    supplierBatchNo: string | null;
    productionDate: string | null;
    expiryDate: string | null;
    lotId: string | null;
    lotNo: string | null;
    qcStatus: string;
    acceptedQty: string;
    rejectedQty: string;
    uom: string;
  }[];
}

export async function fetchGoodsReceipts(): Promise<Paginated<GoodsReceiptView>> {
  return apiFetch<Paginated<GoodsReceiptView>>('/api/v1/goods-receipts?page=1&pageSize=50');
}

export async function createGoodsReceipt(
  input: Record<string, unknown>,
): Promise<GoodsReceiptView> {
  return apiFetch<GoodsReceiptView>('/api/v1/goods-receipts', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function acceptGoodsReceipt(
  id: string,
  items: { itemId: string; acceptedQty: string; rejectedQty: string }[],
): Promise<GoodsReceiptView> {
  return apiFetch<GoodsReceiptView>(`/api/v1/goods-receipts/${id}/accept`, {
    method: 'POST',
    body: JSON.stringify({ items }),
  });
}

export interface PurchaseReturnView {
  id: string;
  returnNo: string;
  supplierId: string;
  receiptId: string | null;
  returnDate: string;
  reason: string | null;
  status: string;
  items: {
    id: string;
    materialId: string;
    materialCode: string | null;
    lotId: string | null;
    lotNo: string | null;
    qty: string;
    unitPrice: string;
    amount: string;
    uom: string;
  }[];
}

export async function fetchPurchaseReturns(): Promise<Paginated<PurchaseReturnView>> {
  return apiFetch<Paginated<PurchaseReturnView>>('/api/v1/purchase-returns?page=1&pageSize=50');
}

export async function createPurchaseReturn(
  input: Record<string, unknown>,
): Promise<PurchaseReturnView> {
  return apiFetch<PurchaseReturnView>('/api/v1/purchase-returns', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function confirmPurchaseReturn(id: string): Promise<PurchaseReturnView> {
  return apiFetch<PurchaseReturnView>(`/api/v1/purchase-returns/${id}/confirm`, {
    method: 'POST',
  });
}

export interface SupplierContactView {
  id: string;
  supplierId: string;
  name: string;
  role: string | null;
  phone: string | null;
  email: string | null;
  isPrimary: boolean;
}

export interface SupplierCertificateView {
  id: string;
  supplierId: string;
  certType: string;
  certNo: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  daysUntilExpiry: number | null;
  expiringSoon: boolean;
}

export async function fetchSupplierContacts(
  supplierId: string,
): Promise<SupplierContactView[]> {
  return apiFetch<SupplierContactView[]>(`/api/v1/suppliers/${supplierId}/contacts`);
}

export async function createSupplierContact(
  supplierId: string,
  input: Record<string, unknown>,
): Promise<SupplierContactView> {
  return apiFetch<SupplierContactView>(`/api/v1/suppliers/${supplierId}/contacts`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchSupplierCertificates(
  supplierId: string,
): Promise<SupplierCertificateView[]> {
  return apiFetch<SupplierCertificateView[]>(`/api/v1/suppliers/${supplierId}/certificates`);
}

export async function createSupplierCertificate(
  supplierId: string,
  input: Record<string, unknown>,
): Promise<SupplierCertificateView> {
  return apiFetch<SupplierCertificateView>(`/api/v1/suppliers/${supplierId}/certificates`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export interface SupplierMaterialView {
  id: string;
  supplierId: string;
  materialId: string;
  materialCode: string | null;
  manufacturerId: string | null;
  brand: string | null;
  supplierMaterialCode: string | null;
  certStatus: string;
  leadTimeDays: number | null;
  minOrderQty: string | null;
  validFrom: string | null;
  validTo: string | null;
}

export async function fetchSupplierMaterials(
  supplierId?: string,
): Promise<Paginated<SupplierMaterialView>> {
  const q = supplierId ? `&supplierId=${supplierId}` : '';
  return apiFetch<Paginated<SupplierMaterialView>>(
    `/api/v1/supplier-materials?page=1&pageSize=100${q}`,
  );
}

export async function createSupplierMaterial(
  input: Record<string, unknown>,
): Promise<SupplierMaterialView> {
  return apiFetch<SupplierMaterialView>('/api/v1/supplier-materials', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// ---------- Standard version batch 4: production ----------

export interface BomView {
  id: string;
  bomNo: string;
  productMaterialId: string;
  productCode: string | null;
  bomLevel: string;
  version: string;
  baseQty: string;
  baseUom: string;
  status: string;
  items: Array<Record<string, unknown>>;
}

export async function fetchBoms(): Promise<BomView[]> {
  return apiFetch<BomView[]>('/api/v1/boms');
}

export async function createBom(input: Record<string, unknown>): Promise<BomView> {
  return apiFetch<BomView>('/api/v1/boms', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function publishBom(id: string): Promise<BomView> {
  return apiFetch<BomView>(`/api/v1/boms/${id}/publish`, { method: 'POST' });
}

export interface RecipeView {
  id: string;
  recipeNo: string;
  productMaterialId: string;
  productCode: string | null;
  version: string;
  status: string;
  batchQty: string;
  items: Array<Record<string, unknown>>;
}

export async function fetchRecipes(): Promise<RecipeView[]> {
  return apiFetch<RecipeView[]>('/api/v1/recipes');
}

export async function createRecipe(
  input: Record<string, unknown>,
): Promise<RecipeView> {
  return apiFetch<RecipeView>('/api/v1/recipes', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function publishRecipe(id: string): Promise<RecipeView> {
  return apiFetch<RecipeView>(`/api/v1/recipes/${id}/publish`, { method: 'POST' });
}

export async function fetchWorkCenters(): Promise<Array<Record<string, unknown>>> {
  return apiFetch('/api/v1/work-centers');
}

export async function createWorkCenter(
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return apiFetch('/api/v1/work-centers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchEquipment(): Promise<Array<Record<string, unknown>>> {
  return apiFetch('/api/v1/equipment');
}

export async function createEquipment(
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return apiFetch('/api/v1/equipment', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export interface RoutingView {
  id: string;
  routingNo: string;
  materialId: string | null;
  version: string;
  status: string;
  operations: Array<Record<string, unknown>>;
}

export async function fetchRoutings(): Promise<RoutingView[]> {
  return apiFetch<RoutingView[]>('/api/v1/routings');
}

export async function createRouting(
  input: Record<string, unknown>,
): Promise<RoutingView> {
  return apiFetch<RoutingView>('/api/v1/routings', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export interface PickingItemView {
  id: string;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  qtyEstimated: string;
  qtyRequested: string;
  lossFactor: string;
  lotRecommendedId: string | null;
  lotRecommendedNo: string | null;
  lotActualId: string | null;
  qtyIssued: string;
  returnQty: string;
  uom: string;
  designatedLotId: string | null;
  designatedLotNo: string | null;
  qtyTheoretical: string | null;
  qtyDeducted: string | null;
  packageQty: string | null;
}

export interface PickingView {
  id: string;
  pickingNo: string;
  workOrderId: string;
  status: string;
  signedAttachmentId: string | null;
  items: PickingItemView[];
}

export interface WorkOrderView {
  id: string;
  moNo: string;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  planQty: string;
  completedQty: string;
  scrapQty: string;
  uom: string;
  status: string;
  warehouseId: string | null;
  picking: PickingView | null;
}

export async function fetchWorkOrders(): Promise<WorkOrderView[]> {
  return apiFetch<WorkOrderView[]>('/api/v1/work-orders');
}

export async function fetchWorkOrder(id: string): Promise<WorkOrderView> {
  return apiFetch<WorkOrderView>(`/api/v1/work-orders/${id}`);
}

export async function createWorkOrder(
  input: Record<string, unknown>,
): Promise<WorkOrderView> {
  return apiFetch<WorkOrderView>('/api/v1/work-orders', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function releaseWorkOrder(id: string): Promise<WorkOrderView> {
  return apiFetch<WorkOrderView>(`/api/v1/work-orders/${id}/release`, {
    method: 'POST',
  });
}

export async function completeWorkOrder(
  id: string,
  input: Record<string, unknown>,
): Promise<{ workOrder: WorkOrderView; outputLot: { id: string; lotNo: string } }> {
  return apiFetch(`/api/v1/work-orders/${id}/complete`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function modifyPicking(
  id: string,
  input: Record<string, unknown>,
): Promise<PickingView> {
  return apiFetch<PickingView>(`/api/v1/picking/${id}/modify`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function signedUploadPicking(
  id: string,
  attachmentId: string,
): Promise<PickingView> {
  return apiFetch<PickingView>(`/api/v1/picking/${id}/signed-upload`, {
    method: 'POST',
    body: JSON.stringify({ attachmentId }),
  });
}

export async function confirmPicking(id: string): Promise<PickingView> {
  return apiFetch<PickingView>(`/api/v1/picking/${id}/confirm`, { method: 'POST' });
}

export async function generatePlanSheet(
  workOrderId: string,
): Promise<Record<string, unknown>> {
  return apiFetch(`/api/v1/work-orders/${workOrderId}/plan-sheets`, {
    method: 'POST',
  });
}

export async function fetchMixBatches(): Promise<Array<Record<string, unknown>>> {
  return apiFetch('/api/v1/mix-batches');
}

export async function createMixBatch(
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return apiFetch('/api/v1/mix-batches', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function createProcessRecord(
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return apiFetch('/api/v1/process-records', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchGenealogy(
  lotId: string,
): Promise<Array<Record<string, unknown>>> {
  return apiFetch(`/api/v1/lots/${lotId}/genealogy`);
}

export async function fetchWhereUsed(
  lotId: string,
): Promise<Array<Record<string, unknown>>> {
  return apiFetch(`/api/v1/lots/${lotId}/where-used`);
}

// ---------- Standard version batch 5: quality ----------

export interface InspectionStandardView {
  id: string;
  standardNo: string;
  name: string;
  inspectionType: string;
  category: string | null;
  status: string;
  items: Array<Record<string, unknown>>;
}

export async function fetchInspectionStandards(): Promise<InspectionStandardView[]> {
  return apiFetch<InspectionStandardView[]>('/api/v1/inspection-standards');
}

export async function createInspectionStandard(
  input: Record<string, unknown>,
): Promise<InspectionStandardView> {
  return apiFetch<InspectionStandardView>('/api/v1/inspection-standards', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export interface InspectionOrderView {
  id: string;
  inspNo: string;
  inspectionType: string;
  materialCode: string | null;
  lotNo: string | null;
  status: string;
  conclusion: string | null;
  results: Array<Record<string, unknown>>;
}

export async function fetchInspectionOrders(): Promise<InspectionOrderView[]> {
  return apiFetch<InspectionOrderView[]>('/api/v1/inspection-orders');
}

export async function createInspectionOrder(
  input: Record<string, unknown>,
): Promise<InspectionOrderView> {
  return apiFetch<InspectionOrderView>('/api/v1/inspection-orders', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function submitInspectionResults(
  id: string,
  input: Record<string, unknown>,
): Promise<InspectionOrderView> {
  return apiFetch<InspectionOrderView>(`/api/v1/inspection-orders/${id}/results`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function approveInspectionOrder(
  id: string,
): Promise<InspectionOrderView> {
  return apiFetch<InspectionOrderView>(`/api/v1/inspection-orders/${id}/approve`, {
    method: 'POST',
  });
}

export async function fetchNcrs(): Promise<Array<Record<string, unknown>>> {
  return apiFetch('/api/v1/ncr-records');
}

export async function createNcr(
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return apiFetch('/api/v1/ncr-records', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchRetests(): Promise<Array<Record<string, unknown>>> {
  return apiFetch('/api/v1/retest-requests');
}

export async function createRetest(
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return apiFetch('/api/v1/retest-requests', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function approveRetest(
  id: string,
  newExpiryDate: string,
): Promise<Record<string, unknown>> {
  return apiFetch(`/api/v1/retest-requests/${id}/approve`, {
    method: 'POST',
    body: JSON.stringify({ newExpiryDate }),
  });
}

export async function freezeExpiredLots(): Promise<{ frozen: number }> {
  return apiFetch('/api/v1/quality/freeze-expired', { method: 'POST' });
}

export async function fetchCoas(): Promise<Array<Record<string, unknown>>> {
  return apiFetch('/api/v1/coa-records');
}

export async function createCoa(
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return apiFetch('/api/v1/coa-records', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function downloadCoaPdf(id: string, coaNo: string): Promise<void> {
  return downloadFile(`/api/v1/coa-records/${id}/pdf`, `${coaNo}.pdf`);
}

// ---------- Standard version batch 6: sales & cost ----------

export interface CustomerView {
  id: string;
  customerNo: string;
  name: string;
  status: string;
  contacts: Array<Record<string, unknown>>;
}

export async function fetchCustomers(): Promise<CustomerView[]> {
  return apiFetch<CustomerView[]>('/api/v1/customers');
}

export async function createCustomer(
  input: Record<string, unknown>,
): Promise<CustomerView> {
  return apiFetch<CustomerView>('/api/v1/customers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export interface PriceListView {
  id: string;
  priceNo: string;
  customerName: string | null;
  status: string;
  items: Array<Record<string, unknown>>;
}

export async function fetchPriceLists(): Promise<PriceListView[]> {
  return apiFetch<PriceListView[]>('/api/v1/price-lists');
}

export async function createPriceList(
  input: Record<string, unknown>,
): Promise<PriceListView> {
  return apiFetch<PriceListView>('/api/v1/price-lists', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export interface SalesOrderView {
  id: string;
  soNo: string;
  customerName: string | null;
  totalAmount: string;
  status: string;
  items: Array<Record<string, unknown>>;
}

export async function fetchSalesOrders(): Promise<SalesOrderView[]> {
  return apiFetch<SalesOrderView[]>('/api/v1/sales-orders');
}

export async function createSalesOrder(
  input: Record<string, unknown>,
): Promise<SalesOrderView> {
  return apiFetch<SalesOrderView>('/api/v1/sales-orders', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function submitSalesOrder(id: string): Promise<SalesOrderView> {
  return apiFetch<SalesOrderView>(`/api/v1/sales-orders/${id}/submit`, {
    method: 'POST',
  });
}

export async function confirmSalesOrder(id: string): Promise<SalesOrderView> {
  return apiFetch<SalesOrderView>(`/api/v1/sales-orders/${id}/confirm`, {
    method: 'POST',
  });
}

export interface DeliveryNoteView {
  id: string;
  dnNo: string;
  soNo: string | null;
  status: string;
  items: Array<Record<string, unknown>>;
}

export async function fetchDeliveryNotes(): Promise<DeliveryNoteView[]> {
  return apiFetch<DeliveryNoteView[]>('/api/v1/delivery-notes');
}

export async function createDeliveryNote(
  input: Record<string, unknown>,
): Promise<DeliveryNoteView> {
  return apiFetch<DeliveryNoteView>('/api/v1/delivery-notes', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function confirmDeliveryNote(id: string): Promise<DeliveryNoteView> {
  return apiFetch<DeliveryNoteView>(`/api/v1/delivery-notes/${id}/confirm`, {
    method: 'POST',
  });
}

export async function fetchSalesReturns(): Promise<Array<Record<string, unknown>>> {
  return apiFetch('/api/v1/sales-returns');
}

export async function createSalesReturn(
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return apiFetch('/api/v1/sales-returns', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function confirmSalesReturn(
  id: string,
): Promise<Record<string, unknown>> {
  return apiFetch(`/api/v1/sales-returns/${id}/confirm`, { method: 'POST' });
}

export async function fetchWorkOrderCost(
  workOrderId: string,
): Promise<Record<string, unknown>> {
  return apiFetch(`/api/v1/work-order-costs/${workOrderId}`);
}

export async function calculateWorkOrderCost(
  workOrderId: string,
): Promise<Record<string, unknown>> {
  return apiFetch(`/api/v1/work-order-costs/${workOrderId}/calculate`, {
    method: 'POST',
  });
}

// --------------------------------------------------------- trial version (2026-12-15)
import type {
  CreateTrialWorkOrderRequest,
  GlueProduct,
  PurchaseHistoryCombo,
  TrialWorkOrderResult,
} from '@nexora/shared';

export async function fetchMaterialAttributeFields(
  groupId?: string,
): Promise<MaterialAttributeField[]> {
  const q = groupId ? `?groupId=${encodeURIComponent(groupId)}` : '';
  return apiFetch<MaterialAttributeField[]>(`/api/v1/materials/attribute-fields${q}`);
}

export async function fetchMaterialOriginalFactoryNo(
  id: string,
): Promise<{ materialId: string; materialCode: string; originalFactoryNo: string | null }> {
  return apiFetch(`/api/v1/materials/${id}/original-factory-no`);
}

export async function fetchPurchaseHistoryCombos(params?: {
  supplierId?: string;
  materialId?: string;
  manufacturerId?: string;
}): Promise<PurchaseHistoryCombo[]> {
  const q = new URLSearchParams();
  if (params?.supplierId) q.set('supplierId', params.supplierId);
  if (params?.materialId) q.set('materialId', params.materialId);
  if (params?.manufacturerId) q.set('manufacturerId', params.manufacturerId);
  const qs = q.toString();
  return apiFetch<PurchaseHistoryCombo[]>(
    `/api/v1/purchase-orders/history-combos${qs ? `?${qs}` : ''}`,
  );
}

export async function directStockInReceipt(id: string): Promise<GoodsReceiptView> {
  return apiFetch<GoodsReceiptView>(`/api/v1/goods-receipts/${id}/direct-stock-in`, {
    method: 'POST',
  });
}

export async function fetchGlueProducts(): Promise<GlueProduct[]> {
  return apiFetch<GlueProduct[]>('/api/v1/glue-products');
}

export async function createTrialWorkOrder(
  input: CreateTrialWorkOrderRequest,
): Promise<TrialWorkOrderResult> {
  return apiFetch<TrialWorkOrderResult>('/api/v1/work-orders/trial', {
    method: 'POST',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify(input),
  });
}

export async function designatePicking(
  pickingId: string,
  items: Array<{ itemId: string; lotId: string }>,
): Promise<PickingView> {
  return apiFetch<PickingView>(`/api/v1/picking/${pickingId}/designate`, {
    method: 'POST',
    body: JSON.stringify({ items }),
  });
}

export async function approvePicking(pickingId: string): Promise<PickingView> {
  return apiFetch<PickingView>(`/api/v1/picking/${pickingId}/approve`, {
    method: 'POST',
  });
}

export async function downloadPickingPdf(id: string, pickingNo: string): Promise<void> {
  return downloadFile(`/api/v1/picking/${id}/pdf`, `${pickingNo}.pdf`);
}
