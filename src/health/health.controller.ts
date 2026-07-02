import { Controller, Get } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

/**
 * Unauthenticated liveness/readiness probe for Docker HEALTHCHECK and
 * orchestrators. Exposes no tenant data.
 */
@Controller('healthz')
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  async check(): Promise<{ status: string }> {
    await this.database.ping();
    return { status: 'ok' };
  }
}
