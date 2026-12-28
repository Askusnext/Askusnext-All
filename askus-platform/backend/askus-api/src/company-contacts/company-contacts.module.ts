import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdentityModule } from '../identity/identity.module';
import { CompanyContactsController } from './company-contacts.controller';
import { CompanyContact } from './company-contacts.entities';
import { CompanyContactsService } from './company-contacts.service';

@Module({
  imports: [IdentityModule, TypeOrmModule.forFeature([CompanyContact])],
  controllers: [CompanyContactsController],
  providers: [CompanyContactsService],
})
export class CompanyContactsModule {}
