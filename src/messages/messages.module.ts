import { Module } from '@nestjs/common';
import { StructuredLogger } from '../common/logging';
import { MessagesController } from './messages.controller';
import { MessagesService } from './messages.service';

@Module({
  controllers: [MessagesController],
  providers: [MessagesService, StructuredLogger],
})
export class MessagesModule {}
