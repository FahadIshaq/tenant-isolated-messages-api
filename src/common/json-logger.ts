import { LoggerService } from '@nestjs/common';

/**
 * Writes exactly one JSON object per line to stdout so log aggregators can
 * parse every line without stripping a pretty-printed prefix.
 */
export function emitJsonLog(payload: Record<string, unknown>): void {
  process.stdout.write(
    `${JSON.stringify({ timestamp: new Date().toISOString(), ...payload })}\n`,
  );
}

/** Routes NestJS framework logs (bootstrap, router mapping) through the same JSON format. */
export class JsonConsoleLogger implements LoggerService {
  log(message: unknown, context?: string): void {
    emitJsonLog({ level: 'info', context, message: String(message) });
  }

  warn(message: unknown, context?: string): void {
    emitJsonLog({ level: 'warn', context, message: String(message) });
  }

  error(message: unknown, trace?: string, context?: string): void {
    emitJsonLog({ level: 'error', context, message: String(message), trace });
  }
}
