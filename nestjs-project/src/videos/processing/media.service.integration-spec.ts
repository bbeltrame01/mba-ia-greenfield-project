import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Test } from '@nestjs/testing';
import {
  createAudioOnlyMp4,
  createFaststartMp4,
  createFragmentedMp4,
  createHevcMp4,
  createMatroskaH264,
  createMp4,
  createMp4With,
  createQuickTime,
  createSingleFrameMp4,
  createWebm,
} from '../../test/media-fixtures';
import { InvalidMediaError, MediaToolError } from './media.errors';
import { MediaService } from './media.service';

const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

/** Position of the first byte of media, right after the header. */
const mediaStart = (file: Buffer): number => file.indexOf('mdat') + 4;

/** Position of the last fragment of a fragmented MP4. */
const lastFragment = (file: Buffer): number => file.lastIndexOf('moof') - 4;

/** Writes the duration of the track, which fragmented files usually omit. */
function announceDuration(file: Buffer, seconds: number): Buffer {
  const track = file.indexOf('mdhd') + 4;
  const timescale = file.readUInt32BE(track + 12);
  file.writeUInt32BE(timescale * seconds, track + 16);
  return file;
}

/** Width and height in the SOF0 marker of a JPEG. */
function jpegSize(image: Buffer): { width: number; height: number } {
  const marker = image.indexOf(Buffer.from([0xff, 0xc0]));
  return {
    height: image.readUInt16BE(marker + 5),
    width: image.readUInt16BE(marker + 7),
  };
}

describe('MediaService (integration)', () => {
  let media: MediaService;
  let server: Server;
  let baseUrl: string;
  let requests: string[];
  /** Whether storage drops the connection of a request, counted from 1. */
  let isDropped: (request: number) => boolean;
  /** Answer of storage to the size check, the only one with closed ranges. */
  let answerSizeCheck: ((res: ServerResponse) => void) | null;
  const files = new Map<string, Buffer>();

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [MediaService],
    }).compile();
    media = module.get(MediaService);

    // Plays the role of storage, with Range support.
    server = createServer((req, res) => {
      requests.push(req.url!);
      if (isDropped(requests.length)) {
        req.socket.destroy();
        return;
      }
      const file = files.get(req.url!.split('?')[0]);
      if (!file) {
        res.writeHead(503).end();
        return;
      }
      const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
      if (!range || file.length === 0) {
        res.writeHead(200, {
          'Content-Length': file.length,
          'Accept-Ranges': 'bytes',
        });
        res.end(file);
        return;
      }
      if (range[2] && answerSizeCheck) {
        answerSizeCheck(res);
        return;
      }
      const start = Number(range[1]);
      const body = file.subarray(start, range[2] ? +range[2] + 1 : undefined);
      res.writeHead(206, {
        'Content-Length': body.length,
        'Content-Range': `bytes ${start}-${start + body.length - 1}/${file.length}`,
      });
      res.end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    requests = [];
    isDropped = () => false;
    answerSizeCheck = null;
  });

  const serve = (name: string, content: Buffer): string => {
    files.set(`/${name}`, content);
    return `${baseUrl}/${name}?X-Amz-Signature=secret`;
  };

  it('should inspect an MP4 and extract a thumbnail', async () => {
    const url = serve('video.mp4', createMp4(3));

    const info = await media.inspect(url, 'video/mp4');
    const frame = await media.extractFrame(url, info.durationSeconds);

    expect(info.durationSeconds).toBeCloseTo(3, 0);
    expect(info.metadata).toMatchObject({
      container: 'mp4',
      video_codec: 'h264',
      audio_codec: 'aac',
      width: 320,
      height: 240,
      frame_rate: 10,
    });
    expect(frame.subarray(0, 3)).toEqual(JPEG_SIGNATURE);
    expect(jpegSize(frame)).toEqual({ width: 320, height: 240 });
  });

  it('should limit the thumbnail to 1280 pixels wide', async () => {
    const url = serve('large.mp4', createMp4(1, '1920x1080'));

    const frame = await media.extractFrame(url, 1);

    expect(jpegSize(frame)).toEqual({ width: 1280, height: 720 });
  });

  it('should measure a WebM whose header has no duration', async () => {
    const url = serve('live.webm', createWebm(2, { live: true }));

    const info = await media.inspect(url, 'video/webm');

    expect(info.durationSeconds).toBeCloseTo(2, 0);
    expect(info.metadata).toMatchObject({
      container: 'webm',
      video_codec: 'vp8',
      audio_codec: 'opus',
    });
  });

  it('should use the first frame when the position is past the end', async () => {
    const url = serve('frame.mp4', createSingleFrameMp4());

    const frame = await media.extractFrame(url, 1_000);

    expect(frame.subarray(0, 3)).toEqual(JPEG_SIGNATURE);
  });

  it.each([
    [
      'vertical.mp4',
      () => createFaststartMp4(1, '1080x1920'),
      { width: 1080, height: 1920, audio_codec: null },
    ],
    ['fragmented.mp4', () => createFragmentedMp4(), { video_codec: 'h264' }],
    [
      'indexed.mp4',
      () => createFragmentedMp4(4, { indexed: true }),
      { video_codec: 'h264' },
    ],
    ['hevc.mp4', createHevcMp4, { video_codec: 'hevc' }],
  ])(
    'should inspect %s and extract a thumbnail',
    async (name, create, metadata) => {
      const url = serve(name, create());

      const info = await media.inspect(url, 'video/mp4');
      const frame = await media.extractFrame(url, info.durationSeconds);

      expect(info.metadata).toMatchObject(metadata);
      expect(info.durationSeconds).toBeGreaterThan(0);
      expect(frame.subarray(0, 3)).toEqual(JPEG_SIGNATURE);
    },
  );

  it('should refuse a file with a valid header and unreadable media', async () => {
    const file = createFaststartMp4();
    const url = serve('zeroed.mp4', file.fill(0, mediaStart(file)));

    const { durationSeconds } = await media.inspect(url, 'video/mp4');

    await expect(media.extractFrame(url, durationSeconds)).rejects.toThrow(
      InvalidMediaError,
    );
  });

  it('should refuse as invalid a file cut right after its header', async () => {
    const file = createFaststartMp4();
    const url = serve('header.mp4', file.subarray(0, mediaStart(file)));

    await expect(media.inspect(url, 'video/mp4')).rejects.toThrow(
      InvalidMediaError,
    );
    await expect(media.extractFrame(url, 2)).rejects.toThrow(InvalidMediaError);
  });

  describe('when the end of the file is missing', () => {
    const half = (file: Buffer) => file.subarray(0, file.length / 2);

    it.each([
      ['MP4', 'video/mp4', () => half(createFaststartMp4(4))],
      ['MP4', 'video/mp4', () => createFaststartMp4(4).subarray(0, -1)],
      [
        'fragmented MP4',
        'video/mp4',
        () => {
          const file = createFragmentedMp4(4, { indexed: true });
          return file.subarray(0, lastFragment(file));
        },
      ],
      ['WebM', 'video/webm', () => half(createWebm(4))],
    ])(
      'should refuse the %s whose header announces more',
      async (_name, contentType, create) => {
        const url = serve('cut', create());

        await expect(media.inspect(url, contentType)).rejects.toThrow(
          InvalidMediaError,
        );
      },
    );

    it('should accept a live recording with the duration it really has', async () => {
      const url = serve('cut-live.webm', half(createWebm(4, { live: true })));

      const info = await media.inspect(url, 'video/webm');

      expect(info.durationSeconds).toBeGreaterThan(1);
      expect(info.durationSeconds).toBeLessThan(3.5);
    });

    it('should report a temporary failure when storage drops while the size is checked', async () => {
      const url = serve('checked.mp4', createFaststartMp4());
      await media.inspect(url, 'video/mp4');
      const lastRequest = requests.length;
      requests = [];
      isDropped = (request) => request >= lastRequest;

      await expect(media.inspect(url, 'video/mp4')).rejects.toThrow(
        MediaToolError,
      );
    });
  });

  it.each([
    ['an edit list', ['-ss', '1.3', '-movflags', '+faststart']],
    ['space reserved for the header', ['-moov_size', '60000']],
    ['streaming hints', ['-movflags', '+faststart+rtphint']],
    ['fragments and no closing index', ['-movflags', '+cmaf+skip_trailer']],
  ])('should accept a complete MP4 with %s', async (_name, outputArgs) => {
    const url = serve('complete.mp4', createMp4With(outputArgs));

    const info = await media.inspect(url, 'video/mp4');
    const frame = await media.extractFrame(url, info.durationSeconds);

    expect(info.durationSeconds).toBeGreaterThan(1);
    expect(frame.subarray(0, 3)).toEqual(JPEG_SIGNATURE);
  });

  it.each([
    [
      'refuses the signature',
      (res: ServerResponse) => res.writeHead(403).end(),
    ],
    ['is unavailable', (res: ServerResponse) => res.writeHead(503).end()],
    ['ignores the range', (res: ServerResponse) => res.writeHead(200).end('x')],
    [
      'stops in the middle of the answer',
      (res: ServerResponse) => {
        res.writeHead(206, {
          'Content-Length': 16,
          'Content-Range': 'bytes 0-15/16',
        });
        res.write('half', () => res.destroy());
      },
    ],
  ])(
    'should never blame the file when storage %s during the size check',
    async (_name, answer) => {
      const url = serve('blameless.mp4', createFaststartMp4());
      answerSizeCheck = answer;

      const failure = await media
        .inspect(url, 'video/mp4')
        .catch((err: unknown) => err);

      expect(failure).toBeInstanceOf(MediaToolError);
      expect((failure as Error).message).toMatch(/^Storage /);
      expect((failure as Error).message).not.toContain('X-Amz-Signature');
    },
  );

  describe('when a fragmented MP4 without index is cut', () => {
    const SECONDS = 4;
    const shownDuration = async (file: Buffer): Promise<number> => {
      const url = serve('cut-fragments.mp4', file);
      return (await media.inspect(url, 'video/mp4')).durationSeconds;
    };

    it('should show only what is left when whole fragments are missing', async () => {
      const file = createFragmentedMp4(SECONDS);

      const duration = await shownDuration(
        file.subarray(0, lastFragment(file)),
      );

      expect(duration).toBeCloseTo(SECONDS - 1, 1);
    });

    it('should not show the original duration that the track announces', async () => {
      const file = announceDuration(createFragmentedMp4(SECONDS), SECONDS);

      const duration = await shownDuration(
        file.subarray(0, lastFragment(file)),
      );

      expect(duration).toBeCloseTo(SECONDS - 1, 1);
    });

    it('should not count the last fragment when its media is missing', async () => {
      const file = createFragmentedMp4(SECONDS);
      const media = file.indexOf('mdat', lastFragment(file)) + 4;

      const duration = await shownDuration(file.subarray(0, media));

      expect(duration).toBeCloseTo(SECONDS - 1, 1);
    });
  });

  it('should never shorten a complete fragmented MP4 because of one dropped connection', async () => {
    const SECONDS = 8;
    const file = createFragmentedMp4(SECONDS, { size: '1280x720' });
    const url = serve('fragments.mp4', file);
    await media.inspect(url, 'video/mp4');
    const total = requests.length;
    expect(total).toBeGreaterThan(SECONDS);

    for (let dropped = 1; dropped <= total; dropped++) {
      requests = [];
      isDropped = (request) => request === dropped;
      try {
        const info = await media.inspect(url, 'video/mp4');
        expect(info.durationSeconds).toBeCloseTo(SECONDS, 0);
      } catch (err) {
        expect(err).toBeInstanceOf(MediaToolError);
      }
    }
  }, 30_000);

  it('should report a temporary failure when storage drops the connection halfway', async () => {
    // The header is at the end, so FFmpeg asks for the media in a new request.
    const url = serve('dropped.mp4', createMp4());
    isDropped = (request) => request > 1;

    await expect(media.extractFrame(url, 2)).rejects.toThrow(MediaToolError);
    expect(requests.length).toBeGreaterThan(1);
  });

  it('should extract the frame when storage comes back after a drop that looked like a broken file', async () => {
    const url = serve('back.mp4', createMp4(20, '1280x720'));
    isDropped = (request) => request > 1 && request <= 4;

    const frame = await media.extractFrame(url, 20);

    expect(frame.subarray(0, 3)).toEqual(JPEG_SIGNATURE);
  });

  describe('when storage drops the connection before the header is read', () => {
    let url: string;

    beforeAll(() => {
      // Large enough for FFmpeg to jump to the header, which is at the end.
      url = serve('header-last.mp4', createMp4(20, '1280x720'));
    });

    it('should report a temporary failure while storage is away', async () => {
      isDropped = (request) => request > 1;

      await expect(media.inspect(url, 'video/mp4')).rejects.toThrow(
        MediaToolError,
      );
      expect(requests.length).toBeGreaterThan(1);
    });

    it('should read the file when storage is back', async () => {
      // Every request of the first reading after the one that opens the file.
      isDropped = (request) => request > 1 && request <= 4;

      const info = await media.inspect(url, 'video/mp4');

      expect(info.durationSeconds).toBeCloseTo(20, 0);
    });
  });

  it.each([
    ['text', () => Buffer.from('this is not a video'), 'video/mp4'],
    ['empty.mp4', () => Buffer.alloc(0), 'video/mp4'],
    [
      'truncated.mp4',
      () => {
        const file = createMp4();
        return file.subarray(0, file.length / 2);
      },
      'video/mp4',
    ],
    ['audio.mp4', createAudioOnlyMp4, 'video/mp4'],
    ['quicktime.mp4', createQuickTime, 'video/mp4'],
    ['matroska.webm', createMatroskaH264, 'video/webm'],
  ])('should refuse %s as invalid', async (name, create, contentType) => {
    const url = serve(name, create());

    await expect(media.inspect(url, contentType)).rejects.toThrow(
      InvalidMediaError,
    );
  });

  it('should never open the addresses of a playlist disguised as a video', async () => {
    const target = serve('internal', Buffer.from('private'));
    const url = serve(
      'playlist.mp4',
      Buffer.from(
        `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\n${target}\n#EXT-X-ENDLIST\n`,
      ),
    );

    await expect(media.inspect(url, 'video/mp4')).rejects.toThrow(
      InvalidMediaError,
    );
    expect(requests.filter((path) => path.startsWith('/internal'))).toEqual([]);
  });

  it.each([
    ['answers with an error', () => `${baseUrl}/missing.mp4?X-Amz-Signature=s`],
    ['is unreachable', () => 'http://127.0.0.1:1/a.mp4?X-Amz-Signature=s'],
  ])(
    'should report a temporary failure when storage %s, without leaking the URL',
    async (_name, url) => {
      const failure = await media
        .inspect(url(), 'video/mp4')
        .catch((err: unknown) => err);

      expect(failure).toBeInstanceOf(MediaToolError);
      expect((failure as Error).message).not.toContain('X-Amz-Signature');
    },
  );
});
