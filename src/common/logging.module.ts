import { Global, Module } from '@nestjs/common';
import { StructuredLogger } from './logging';

@Global()
@Module({
  providers: [StructuredLogger],
  exports: [StructuredLogger],
})
export class LoggingModule {}
