import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import type { ApiResponse } from '@nexora/shared';
import { ok } from '@nexora/shared';

/**
 * Wraps handler results in the unified `{ code, data, message }` envelope
 * (design §2). Handlers return plain data; they never build the envelope
 * themselves. A handler that already returns an ApiResponse is left as-is.
 * Errors are shaped by HttpExceptionFilter (registered later with the auth
 * module); Nest's default error body applies until then.
 */
@Injectable()
export class ResponseInterceptor<T> implements NestInterceptor<T, ApiResponse<T>> {
  intercept(_context: ExecutionContext, next: CallHandler<T>): Observable<ApiResponse<T>> {
    return next.handle().pipe(
      map((data) => {
        // File downloads (document PDFs, design 2026-12-06 §3) are not JSON
        // and must not be wrapped in the response envelope.
        if (data instanceof StreamableFile || Buffer.isBuffer(data)) {
          return data as unknown as ApiResponse<T>;
        }
        if (
          data !== null &&
          typeof data === 'object' &&
          'code' in (data as Record<string, unknown>) &&
          'data' in (data as Record<string, unknown>) &&
          'message' in (data as Record<string, unknown>)
        ) {
          return data as unknown as ApiResponse<T>;
        }
        return ok(data as T);
      }),
    );
  }
}
