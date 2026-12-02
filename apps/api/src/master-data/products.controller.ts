import { Controller, Get, Headers, Post, Body, Query } from '@nestjs/common';
import type {
  CreateProductRequest,
  Paginated,
  PaginationQuery,
  Product,
} from '@nexora/shared';
import { ProductsService } from './products.service';

/**
 * STUB — thin controller (design §8): parsing + delegation only.
 * Permission enforcement (`product:read` / `product:create`) lands with the
 * RBAC guard in module 1; the `Idempotency-Key` header is already accepted
 * and forwarded so clients (human or AI) can rely on it from the start.
 */
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  async list(@Query() query: PaginationQuery): Promise<Paginated<Product>> {
    return this.productsService.list(query);
  }

  @Post()
  async create(
    @Body() body: CreateProductRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<Product> {
    return this.productsService.create(body, idempotencyKey);
  }
}
