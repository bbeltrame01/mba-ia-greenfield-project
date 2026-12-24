import type { LoggerService } from '@nestjs/common';

/** Keeps every log entry in memory, for suites that check what is logged. */
export function createRecordingLogger(): {
  logger: LoggerService;
  output: () => string;
} {
  const entries: unknown[][] = [];
  const record = (...entry: unknown[]) => {
    entries.push(entry);
  };
  return {
    logger: { log: record, warn: record, error: record },
    output: () => JSON.stringify(entries),
  };
}
