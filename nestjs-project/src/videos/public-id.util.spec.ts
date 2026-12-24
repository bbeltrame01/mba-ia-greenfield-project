import { generatePublicId, isPublicId } from './public-id.util';

describe('generatePublicId', () => {
  it('should return 11 URL-safe characters', () => {
    expect(generatePublicId()).toMatch(/^[A-Za-z0-9_-]{11}$/);
  });

  it('should return a different id on each call', () => {
    const ids = Array.from({ length: 1000 }, generatePublicId);

    expect(new Set(ids).size).toBe(1000);
  });
});

describe('isPublicId', () => {
  it('should accept every generated id', () => {
    const ids = Array.from({ length: 1000 }, generatePublicId);

    expect(ids.every(isPublicId)).toBe(true);
  });

  it.each([
    ['a null character', 'abcdefghij\u0000'],
    ['a line break at the end', 'abcdefghijk\n'],
    ['a shorter text', 'abc'],
    ['a longer text', 'abcdefghijkl'],
    ['an empty text', ''],
  ])('should reject %s', (_name, text) => {
    expect(isPublicId(text)).toBe(false);
  });
});
