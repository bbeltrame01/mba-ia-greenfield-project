import type { LoggerService } from '@nestjs/common';

/** For suites that provoke failures on purpose and would flood the output. */
export const SILENT_LOGGER: LoggerService = {
  log: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};
