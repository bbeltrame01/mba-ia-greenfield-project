import { validateSync } from 'class-validator';
import { IsVarchar } from './is-varchar.decorator';

class Sample {
  @IsVarchar(3)
  text: unknown;
}

const isValid = (text: unknown): boolean =>
  validateSync(Object.assign(new Sample(), { text })).length === 0;

describe('IsVarchar', () => {
  it.each([
    ['text of the exact length', 'abc'],
    ['emojis of two UTF-16 units, one character each', '\u{1F600}'.repeat(3)],
    ['an empty text', ''],
  ])('should accept %s', (_name, text) => {
    expect(isValid(text)).toBe(true);
  });

  it.each([
    ['one character more', 'abcd'],
    [
      'emojis with variation selectors above the length',
      '\u2764\ufe0f\u2764\ufe0f',
    ],
    ['a null character', 'a\u0000'],
    ['a value that is not text', 123],
    ['a missing value', undefined],
  ])('should reject %s', (_name, text) => {
    expect(isValid(text)).toBe(false);
  });
});
