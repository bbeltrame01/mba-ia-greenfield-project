import { QueryFailedError } from 'typeorm';
import { isPgUniqueViolationOnColumn } from './pg-errors.util';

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
