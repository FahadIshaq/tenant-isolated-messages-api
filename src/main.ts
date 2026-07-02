import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { emitJsonLog, JsonConsoleLogger } from './common/json-logger';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    logger: new JsonConsoleLogger(),
  });

  // Ensures SIGTERM (Docker stop) triggers onModuleDestroy so the pg pool closes cleanly.
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  emitJsonLog({ level: 'info', event: 'server_started', port });
}

bootstrap().catch((err: unknown) => {
  emitJsonLog({ level: 'error', event: 'server_start_failed', reason: String(err) });
  process.exit(1);
});
