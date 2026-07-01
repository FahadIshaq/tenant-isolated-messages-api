import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import {
  HttpExceptionLoggingFilter,
  UnauthorizedLoggingFilter,
} from './common/http-exception.filter';
import { RequestContextMiddleware, StructuredLogger } from './common/logging';
import { DatabaseModule } from './database/database.module';
import { MessagesModule } from './messages/messages.module';

@Module({
  imports: [DatabaseModule, MessagesModule],
  providers: [
    StructuredLogger,
    {
      provide: APP_FILTER,
      useClass: UnauthorizedLoggingFilter,
    },
    {
      provide: APP_FILTER,
      useClass: HttpExceptionLoggingFilter,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('*');
  }
}
