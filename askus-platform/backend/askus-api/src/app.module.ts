import { Controller, Get } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, RouterModule } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ActivityModule } from './activity/activity.module';
import { AdminModule } from './admin/admin.module';
import { AuditModule } from './audit/audit.module';
import { ChatModule } from './chat/chat.module';
import { requestLimits } from './common/request-limit';
import { BusinessModule } from './business/business.module';
import { CustomerModule } from './customer/customer.module';
import { DocumentsModule } from './documents/documents.module';
import { IdentityModule } from './identity/identity.module';
import { InsuranceModule } from './insurance/insurance.module';
import { KHATA_MIGRATIONS } from './khata/common/migrations';
import { KhataModule } from './khata/khata.module';
import { LoansModule } from './loans/loans.module';
import { NotificationModule } from './notification/notification.module';
import { OrganicModule } from './organic/organic.module';
import { CompanyContactsModule } from './company-contacts/company-contacts.module';
import { PettyCashModule } from './petty-cash/petty-cash.module';
import { ReportingModule } from './reporting/reporting.module';
import { SnakeNamingStrategy } from './common/snake-naming.strategy';
import { SolutionsModule } from './solutions/solutions.module';
import { StorageModule } from './storage/storage.module';
import { TaxiModule } from './taxi/taxi.module';

@Controller('health')
class HealthController {
  @Get()
  check() {
    return { status: 'ok' };
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRootAsync({
      inject: [JwtService],
      useFactory: (jwt: JwtService) => {
        const { limit, tracker } = requestLimits(jwt);
        return {
          throttlers: [{ ttl: 60_000, limit }],
          getTracker: tracker,
          // Test-only escape hatch: it is ignored in production, so it can never switch rate limiting off there.
          skipIf: () => process.env.NODE_ENV !== 'production' && process.env.DISABLE_RATE_LIMIT === 'true',
        };
      },
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        url: config.getOrThrow<string>('DATABASE_URL'),
        ssl: config.get('DATABASE_SSL') === 'true' ? { rejectUnauthorized: true } : false,
        autoLoadEntities: true,
        namingStrategy: new SnakeNamingStrategy(),
        uuidExtension: 'pgcrypto' as const,
        // Dev only; use migrations in production.
        synchronize: config.get('NODE_ENV') !== 'production',
        migrations: KHATA_MIGRATIONS, // KhataModule runs them, and only outside production
      }),
    }),
    IdentityModule,
    CustomerModule,
    AdminModule,
    AuditModule,
    ActivityModule,
    NotificationModule,
    StorageModule,
    TaxiModule,
    InsuranceModule,
    LoansModule,
    OrganicModule,
    ReportingModule,
    SolutionsModule,
    BusinessModule,
    DocumentsModule,
    PettyCashModule,
    CompanyContactsModule,
    ChatModule,
    KhataModule,
    RouterModule.register([{ path: 'khata', module: KhataModule }]),
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
