import { generatePublicId } from './public-id.util';

describe('generatePublicId', () => {
  it('should return 11 URL-safe characters', () => {
    expect(generatePublicId()).toMatch(/^[A-Za-z0-9_-]{11}$/);
  });

  it('should return a different id on each call', () => {
    const ids = Array.from({ length: 1000 }, generatePublicId);

    expect(new Set(ids).size).toBe(1000);
  });
});
