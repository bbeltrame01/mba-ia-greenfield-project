import { endsBeforeAnnounced } from './container-size.util';

const box = (type: string, size: number, length = size): Buffer => {
  const bytes = Buffer.alloc(length);
  bytes.writeUInt32BE(size);
  bytes.write(type, 4, 'latin1');
  return bytes;
};
/** Box with the 64-bit size that files over 4 GiB use. */
const largeBox = (type: string, size: number, length = size): Buffer => {
  const bytes = box(type, 1, length);
  bytes.writeBigUInt64BE(BigInt(size), 8);
  return bytes;
};
/** Index of fragments, with a gap of 10 bytes before the first one. */
const index = (version: 0 | 1, sizes: number[]): Buffer => {
  const entries = version === 1 ? 40 : 32;
  const bytes = box('sidx', entries + sizes.length * 12);
  bytes[8] = version;
  if (version === 1) bytes.writeBigUInt64BE(10n, 28);
  else bytes.writeUInt32BE(10, 24);
  bytes.writeUInt16BE(sizes.length, entries - 2);
  sizes.forEach((size, i) => bytes.writeUInt32BE(size, entries + i * 12));
  return bytes;
};
const HEADER = Buffer.concat([box('ftyp', 32), box('moov', 200)]);

const EBML_HEADER = Buffer.from('1a45dfa38442868101', 'hex');
const segment = (size: string, length: number): Buffer =>
  Buffer.concat([
    EBML_HEADER,
    Buffer.from(`18538067${size}`, 'hex'),
    Buffer.alloc(length),
  ]);

describe('endsBeforeAnnounced', () => {
  let reads: number;

  beforeEach(() => {
    reads = 0;
  });

  const check = (file: Buffer, contentType = 'video/mp4') =>
    endsBeforeAnnounced(contentType, (offset, length) => {
      reads++;
      return Promise.resolve({
        bytes: file.subarray(offset, offset + length),
        fileSize: file.length,
      });
    });

  it.each([
    ['header first', [HEADER, box('mdat', 500)]],
    ['header last', [box('ftyp', 32), box('mdat', 500), box('moov', 200)]],
    ['64-bit size', [HEADER, largeBox('mdat', 500)]],
    ['media up to the end of the file', [HEADER, box('mdat', 0, 500)]],
    [
      'loose bytes at the end',
      [HEADER, box('mdat', 500), box('junk', 9_999, 20)],
    ],
    ['padding at the end', [HEADER, box('mdat', 500), Buffer.alloc(100)]],
  ])('should accept a complete MP4 with %s', async (_name, parts) => {
    await expect(check(Buffer.concat(parts))).resolves.toBe(false);
  });

  it.each([
    ['media', [HEADER, box('mdat', 500, 499)]],
    ['64-bit media', [HEADER, largeBox('mdat', 5_000_000_000, 500)]],
    ['64-bit size itself', [HEADER, box('mdat', 1, 12)]],
    ['second media block', [HEADER, box('mdat', 90), box('mdat', 500, 100)]],
  ])('should notice an MP4 cut in its %s', async (_name, parts) => {
    await expect(check(Buffer.concat(parts))).resolves.toBe(true);
  });

  it.each([
    [0, 310, false],
    [0, 309, true],
    [1, 310, false],
    [1, 309, true],
  ] as const)(
    'should compare the fragments of a version %i index with the %i bytes after it',
    async (version, length, expected) => {
      const media = [box('free', 10), box('moof', 100), box('mdat', 200)];
      const file = [
        HEADER,
        index(version, [100, 200]),
        Buffer.concat(media).subarray(0, length),
      ];

      await expect(check(Buffer.concat(file))).resolves.toBe(expected);
    },
  );

  it('should leave a fragmented MP4 without index to FFmpeg', async () => {
    const file = [HEADER, box('moof', 50), box('mdat', 500, 100)];

    await expect(check(Buffer.concat(file))).resolves.toBe(false);
  });

  it('should stop reading a file made of countless tiny boxes', async () => {
    const file = Buffer.concat(Array(5_000).fill(box('free', 8)));

    await expect(check(file)).resolves.toBe(false);
    expect(reads).toBeLessThanOrEqual(100);
  });

  it.each([
    ['complete', '4064', 100, false],
    ['cut', '4064', 99, true],
    ['of unknown size, as in live recordings', '01ffffffffffffff', 5, false],
  ])('should judge a WebM %s', async (_name, size, length, expected) => {
    await expect(check(segment(size, length), 'video/webm')).resolves.toBe(
      expected,
    );
  });
});
