import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { ZodError } from 'zod';
import { fail } from '@nexora/shared';

/**
 * Shapes every error into the unified `{ code, data, message }` envelope
 * (design §2), with the HTTP status mirrored in `code`. Zod validation
 * failures become 400 with the first issue's message.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    let status: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'internal server error';
    if (exception instanceof ZodError) {
      status = HttpStatus.BAD_REQUEST;
      const first = exception.issues[0];
      message = first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'validation failed';
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object' && 'message' in body) {
        const raw = (body as { message: unknown }).message;
        message = Array.isArray(raw) ? raw.join('; ') : String(raw);
      } else {
        message = exception.message;
      }
    } else if (exception instanceof Error) {
      this.logger.error(exception.stack ?? exception.message);
    }
    response.status(status).json(fail(status, message));
  }
}
