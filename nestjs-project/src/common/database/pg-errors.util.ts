import { QueryFailedError } from 'typeorm';

const PG_FOREIGN_KEY_VIOLATION = '23503';
const PG_UNIQUE_VIOLATION = '23505';

export function isPgUniqueViolationOnColumn(
  err: unknown,
  column: string,
): boolean {
  return isViolationOnColumn(err, PG_UNIQUE_VIOLATION, column);
}

/** The row that the column points to does not exist (any more). */
export function isPgForeignKeyViolationOnColumn(
  err: unknown,
  column: string,
): boolean {
  return isViolationOnColumn(err, PG_FOREIGN_KEY_VIOLATION, column);
}

function isViolationOnColumn(
  err: unknown,
  violation: string,
  column: string,
): boolean {
  if (!(err instanceof QueryFailedError)) return false;
  const { code, detail } = err as QueryFailedError & {
    code?: string;
    detail?: string;
  };
  return code === violation && !!detail?.includes(column);
}
