import { Controller, Get, Headers, Post, Body, Query, Req } from '@nestjs/common';
import {
  PERMISSIONS,
  type CreateProductRequest,
  type Paginated,
  type PaginationQuery,
  type Product,
} from '@nexora/shared';
import { ProductsService } from './products.service';
import { RequirePermissions } from '../auth/decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';

/**
 * Thin controller (design §8): parsing + delegation only. Permission
 * enforcement (`product:read` / `product:create`) is done by the global
 * RBAC guard; the `Idempotency-Key` header is forwarded to the service so
 * clients (human or AI) can rely on it.
 */
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  async list(@Query() query: PaginationQuery): Promise<Paginated<Product>> {
    return this.productsService.list(query);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PRODUCT_CREATE)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateProductRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<Product> {
    return this.productsService.create(body, req.user.id, idempotencyKey);
  }
}
