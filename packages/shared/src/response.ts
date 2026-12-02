/**
 * Unified API response wrapper (design §2).
 * Every API response is `{ code, data, message }`; `code: 0` means success.
 */
export interface ApiResponse<T> {
  code: number;
  data: T;
  message: string;
}

export function ok<T>(data: T, message = 'ok'): ApiResponse<T> {
  return { code: 0, data, message };
}

export function fail(code: number, message: string): ApiResponse<null> {
  return { code, data: null, message };
}
