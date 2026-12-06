import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../identity/identity.entities';
import { SolutionsModule } from '../solutions/solutions.module';
import { CallRegistry } from './chat.calls';
import { ChatController } from './chat.controller';
import { ChatConversation, ChatMember, ChatMessage } from './chat.entities';
import { ChatHub } from './chat.hub';
import { ChatBus, ChatService } from './chat.service';

/** Team chat, calls and file sharing for staff (Super Admin, Admin, Employee). */
@Module({
  imports: [SolutionsModule, TypeOrmModule.forFeature([ChatConversation, ChatMember, ChatMessage, User])],
  controllers: [ChatController],
  providers: [ChatBus, ChatService, ChatHub, { provide: CallRegistry, useFactory: () => new CallRegistry() }],
})
export class ChatModule {}
