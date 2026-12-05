import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdentityModule } from '../identity/identity.module';
import { DocumentsController, DocumentsStaffController } from './documents.controller';
import { DocFolder, DocItem, DocItemVersion } from './documents.entities';
import { DocumentsService } from './documents.service';
import { DocumentsStorage } from './documents.storage';

/** Staff-only Documents library: folders, PDF / Word files, videos and notes. */
@Module({
  imports: [IdentityModule, TypeOrmModule.forFeature([DocFolder, DocItem, DocItemVersion])],
  controllers: [DocumentsController, DocumentsStaffController],
  providers: [DocumentsService, DocumentsStorage],
})
export class DocumentsModule {}
