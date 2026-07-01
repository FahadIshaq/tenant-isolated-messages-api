import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    logger: ['log', 'error', 'warn'],
  });

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  console.log(
    JSON.stringify({
      event: 'server_started',
      port,
    }),
  );
}

bootstrap().catch((err: unknown) => {
  console.error(JSON.stringify({ event: 'server_start_failed', error: String(err) }));
  process.exit(1);
});
