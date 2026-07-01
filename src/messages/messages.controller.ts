import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { ApiKeyAuthGuard } from '../auth/api-key-auth.guard';
import { StructuredLogger } from '../common/logging';
import { MessagesService } from './messages.service';

@Controller('threads')
@UseGuards(ApiKeyAuthGuard)
export class MessagesController {
  constructor(
    private readonly messagesService: MessagesService,
    private readonly structuredLogger: StructuredLogger,
  ) {}

  @Get(':threadId/messages')
  async getMessages(
    @Param('threadId', new ParseUUIDPipe()) threadId: string,
    @Query('cursor') cursor: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: Request,
  ) {
    const requestId = req.requestContext?.requestId ?? 'unknown';
    const principal = req.principal!;

    const result = await this.messagesService.getThreadMessages({
      threadId,
      principal,
      cursorRaw: cursor,
      limitRaw: limit,
    });

    this.structuredLogger.logSuccess({
      event: 'fetch_thread_messages',
      requestId,
      tenantId: principal.tenantId,
      tenantName: principal.tenantName,
      outcome: result.messages.length === 0 ? 'empty' : 'success',
      httpStatus: 200,
      threadId,
    });

    return {
      threadId: result.threadId,
      messages: result.messages.map((message) => ({
        id: message.id,
        body: message.body,
        createdAt: message.createdAt.toISOString(),
      })),
      pagination: {
        nextCursor: result.nextCursor,
        hasMore: result.hasMore,
      },
    };
  }
}
