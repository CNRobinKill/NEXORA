import { Injectable, NotImplementedException } from '@nestjs/common';
import {
  createProductRequestSchema,
  type CreateProductRequest,
  type Paginated,
  type PaginationQuery,
  type Product,
} from '@nexora/shared';

/**
 * STUB — products service (design §4). Not implemented in the skeleton.
 *
 * This service method is the only entry point for creating a product
 * (design §8 "actions are tools"): the web UI calls it, and a future AI
 * tool call will call the exact same method with the exact same zod-validated
 * input, the caller's permission code (`product:create`) checked by the
 * guard, an idempotency key honoured by the write path, and an audit_logs
 * entry written in the same transaction.
 */
@Injectable()
export class ProductsService {
  async list(_query: PaginationQuery): Promise<Paginated<Product>> {
    throw new NotImplementedException('Products are not implemented in the skeleton yet');
  }

  async create(input: CreateProductRequest, _idempotencyKey?: string): Promise<Product> {
    createProductRequestSchema.parse(input);
    throw new NotImplementedException('Products are not implemented in the skeleton yet');
  }
}
