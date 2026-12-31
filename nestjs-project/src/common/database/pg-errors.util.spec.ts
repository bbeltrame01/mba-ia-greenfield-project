import { QueryFailedError } from 'typeorm';
import {
  isPgForeignKeyViolationOnColumn,
  isPgUniqueViolationOnColumn,
} from './pg-errors.util';

const failure = (fields: object) =>
  Object.assign(new QueryFailedError('INSERT', [], new Error()), fields);

describe('isPgUniqueViolationOnColumn', () => {
  it('should recognise a unique violation on the column', () => {
    const err = failure({
      code: '23505',
      detail: 'Key (public_id)=(abc) already exists.',
    });

    expect(isPgUniqueViolationOnColumn(err, 'public_id')).toBe(true);
    expect(isPgUniqueViolationOnColumn(err, 'nickname')).toBe(false);
  });

  it('should reject other errors', () => {
    const foreignKey = failure({ code: '23503', detail: 'Key (public_id)' });

    expect(isPgUniqueViolationOnColumn(foreignKey, 'public_id')).toBe(false);
    expect(isPgUniqueViolationOnColumn(new Error(), 'public_id')).toBe(false);
  });
});

describe('isPgForeignKeyViolationOnColumn', () => {
  const missing = failure({
    code: '23503',
    detail: 'Key (parent_id)=(abc) is not present in table "comments".',
  });

  it('should recognise a missing target of the column', () => {
    expect(isPgForeignKeyViolationOnColumn(missing, 'parent_id')).toBe(true);
    expect(isPgForeignKeyViolationOnColumn(missing, 'user_id')).toBe(false);
  });

  it('should reject other errors', () => {
    const unique = failure({ code: '23505', detail: 'Key (parent_id)' });

    expect(isPgForeignKeyViolationOnColumn(unique, 'parent_id')).toBe(false);
    expect(isPgForeignKeyViolationOnColumn(new Error(), 'parent_id')).toBe(
      false,
    );
  });
});
