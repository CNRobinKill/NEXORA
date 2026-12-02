import type { ApiResponse } from '@nexora/shared';

export interface HealthStatus {
  status: string;
  service: string;
  version: string;
  uptimeSeconds: number;
  timestamp: string;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';

/**
 * Calls GET /api/v1/health and unwraps the unified response envelope
 * `{ code, data, message }` (design §2). Throws on a non-zero code.
 */
export async function fetchHealth(signal?: AbortSignal): Promise<HealthStatus> {
  const res = await fetch(`${API_BASE}/api/v1/health`, { signal });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const body = (await res.json()) as ApiResponse<HealthStatus>;
  if (body.code !== 0) {
    throw new Error(body.message || `API code ${body.code}`);
  }
  return body.data;
}
