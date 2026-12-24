import { at, fragment, MOOV, samples, VIDEO } from '../../test/mp4-boxes';
import { checkContainer } from './container-size.util';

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

describe('checkContainer', () => {
  let reads: number;

  beforeEach(() => {
    reads = 0;
  });

  const isCut = async (file: Buffer, contentType = 'video/mp4') => {
    const result = await checkContainer(contentType, (offset, length) => {
      reads++;
      return Promise.resolve({
        bytes: file.subarray(offset, offset + length),
        fileSize: file.length,
      });
    });
    return result.isCut;
  };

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
    await expect(isCut(Buffer.concat(parts))).resolves.toBe(false);
  });

  it.each([
    ['media', [HEADER, box('mdat', 500, 499)]],
    ['64-bit media', [HEADER, largeBox('mdat', 5_000_000_000, 500)]],
    ['64-bit size itself', [HEADER, box('mdat', 1, 12)]],
    ['second media block', [HEADER, box('mdat', 90), box('mdat', 500, 100)]],
  ])('should notice an MP4 cut in its %s', async (_name, parts) => {
    await expect(isCut(Buffer.concat(parts))).resolves.toBe(true);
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
        index(version, [100, 0x80000000 + 200]),
        Buffer.concat(media).subarray(0, length),
      ];

      await expect(isCut(Buffer.concat(file))).resolves.toBe(expected);
    },
  );

  it('should stop reading a file made of countless tiny boxes', async () => {
    const fileSize = 10 * 1024 ** 3;

    const result = await checkContainer('video/mp4', (_offset, length) => {
      reads++;
      const bytes = Buffer.alloc(length, box('free', 8));
      return Promise.resolve({ bytes, fileSize });
    });

    expect(result).toEqual({ isCut: false, fragmentsSeconds: null });
    expect(reads).toBeLessThanOrEqual(200);
  });

  it('should measure the complete fragments, however far from the header', async () => {
    const FAR = 100_000;
    const file = Buffer.concat([
      MOOV,
      box('free', FAR),
      fragment(VIDEO, at(0), samples(10)),
      box('mdat', FAR),
      fragment(VIDEO, at(1_000), samples(10)),
      box('mdat', FAR),
    ]);
    const measure = (length: number) =>
      checkContainer('video/mp4', (offset, size) =>
        Promise.resolve({
          bytes: file.subarray(offset, Math.min(offset + size, length)),
          fileSize: length,
        }),
      );

    await expect(measure(file.length)).resolves.toEqual({
      isCut: false,
      fragmentsSeconds: 2,
    });
    await expect(measure(file.length - 1)).resolves.toEqual({
      isCut: false,
      fragmentsSeconds: 1,
    });
    // Not even one fragment is complete.
    await expect(measure(FAR + 2_000)).resolves.toMatchObject({ isCut: true });
  });

  it('should notice a cut after a header of many megabytes, without reading it', async () => {
    const MOOV_SIZE = 100 * 1024 ** 2;
    const file = [box('moov', MOOV_SIZE, 8), box('mdat', 500, 8)];
    let bytesRead = 0;
    const isLongFileCut = async (fileSize: number) => {
      const result = await checkContainer('video/mp4', (offset, length) => {
        bytesRead += length;
        const bytes = Buffer.alloc(length);
        file[offset === 0 ? 0 : 1].copy(bytes);
        return Promise.resolve({ bytes, fileSize });
      });
      return result.isCut;
    };

    await expect(isLongFileCut(MOOV_SIZE + 500)).resolves.toBe(false);
    await expect(isLongFileCut(MOOV_SIZE + 499)).resolves.toBe(true);
    expect(bytesRead).toBeLessThan(1024 ** 2);
  });

  it('should notice every possible cut of an MP4', async () => {
    const file = Buffer.concat([HEADER, box('free', 20), largeBox('mdat', 60)]);

    for (let length = 0; length < file.length; length++)
      await expect(isCut(file.subarray(0, length))).resolves.toBe(true);
    await expect(isCut(file)).resolves.toBe(false);
  });

  describe('with a file of 10 GiB', () => {
    const SIZE = 10 * 1024 ** 3;
    const mp4 = Buffer.concat([
      HEADER,
      largeBox('mdat', SIZE - HEADER.length, 16),
    ]);
    const webm = segment('01'.padEnd(16, '0'), 0);
    webm.writeUIntBE(SIZE - webm.length, webm.length - 6, 6);

    /** Only the first bytes exist: nothing after them should be read. */
    const isStartCut = async (
      start: Buffer,
      fileSize: number,
      contentType: string,
    ) => {
      const result = await checkContainer(contentType, (offset, length) => {
        expect(offset).toBeLessThan(start.length);
        const bytes = start.subarray(offset, offset + length);
        return Promise.resolve({ bytes, fileSize });
      });
      return result.isCut;
    };

    it.each([
      ['MP4', 'video/mp4', mp4],
      ['WebM', 'video/webm', webm],
    ])(
      'should judge the %s by its start alone',
      async (_name, contentType, start) => {
        const judge = (size: number) => isStartCut(start, size, contentType);

        await expect(judge(SIZE)).resolves.toBe(false);
        await expect(judge(SIZE - 1)).resolves.toBe(true);
        // What is left when a size loses its high 32 bits.
        await expect(judge(SIZE % 2 ** 32)).resolves.toBe(true);
      },
    );
  });

  it.each([
    ['complete', '4064', 100, false],
    ['cut', '4064', 99, true],
    ['of unknown size, as in live recordings', '01ffffffffffffff', 5, false],
  ])('should judge a WebM %s', async (_name, size, length, expected) => {
    await expect(isCut(segment(size, length), 'video/webm')).resolves.toBe(
      expected,
    );
  });
});
