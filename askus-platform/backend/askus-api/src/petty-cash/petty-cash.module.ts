import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdentityModule } from '../identity/identity.module';
import { PettyCashController } from './petty-cash.controller';
import { PettyCashEntry } from './petty-cash.entities';
import { PettyCashService } from './petty-cash.service';
import { PettyCashStorage } from './petty-cash.storage';

/** Office petty cash ledger: who received or spent what, with an optional receipt. */
@Module({
  imports: [IdentityModule, TypeOrmModule.forFeature([PettyCashEntry])],
  controllers: [PettyCashController],
  providers: [PettyCashService, PettyCashStorage],
})
export class PettyCashModule {}
