import { buildMessage, ValidateBy } from 'class-validator';

const NULL_CHARACTER = '\u0000';

/**
 * Text that fits a PostgreSQL `varchar(length)` column. `@MaxLength` is not
 * enough: it ignores the variation selectors of emojis, which the database
 * counts, and accepts the null character, which the database refuses.
 */
export function IsVarchar(length: number): PropertyDecorator {
  return ValidateBy({
    name: 'isVarchar',
    constraints: [length],
    validator: {
      validate: (value: unknown): boolean =>
        typeof value === 'string' &&
        !value.includes(NULL_CHARACTER) &&
        // Iterating a string counts characters as the database does.
        Array.from(value).length <= length,
      defaultMessage: buildMessage(
        (prefix) =>
          `${prefix}$property must have at most $constraint1 characters and no null character`,
      ),
    },
  });
}
