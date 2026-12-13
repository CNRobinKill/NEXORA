import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ResponseInterceptor } from './common/response.interceptor';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { DatabaseModule } from './db/database.module';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { PermissionsGuard } from './auth/permissions.guard';
import { MasterDataModule } from './master-data/master-data.module';
import { PurchaseModule } from './purchase/purchase.module';
import { AuditModule } from './audit/audit.module';
import { FoundationModule } from './foundation/foundation.module';
import { InventoryModule } from './inventory/inventory.module';
import { ProductionModule } from './production/production.module';
import { QualityModule } from './quality/quality.module';
import { SalesModule } from './sales/sales.module';
import { ReceivingModule } from './receiving/receiving.module';

@Module({
  imports: [
    DatabaseModule,
    HealthModule,
    AuthModule,
    MasterDataModule,
    PurchaseModule,
    AuditModule,
    FoundationModule,
    InventoryModule,
    ReceivingModule,
    ProductionModule,
    QualityModule,
    SalesModule,
  ],
  providers: [
    // Design §2: wrap every successful response in { code, data, message }.
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    // Design §3: global RBAC — authentication first, then permission codes.
    // The backend is authoritative; the frontend only hides UI.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
