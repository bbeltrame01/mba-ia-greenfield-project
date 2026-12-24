import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Test } from '@nestjs/testing';
import {
  createAudioOnlyMp4,
  createFaststartMp4,
  createFragmentedMp4,
  createHevcMp4,
  createMatroskaH264,
  createMp4,
  createQuickTime,
  createSingleFrameMp4,
  createWebm,
} from '../../test/media-fixtures';
import { InvalidMediaError, MediaToolError } from './media.errors';
import { MediaService } from './media.service';

const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

/** Position of the first byte of media, right after the header. */
const mediaStart = (file: Buffer): number => file.indexOf('mdat') + 4;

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
          return file.subarray(0, file.lastIndexOf('moof') - 4);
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

  it('should report a temporary failure when storage drops the connection halfway', async () => {
    // The header is at the end, so FFmpeg asks for the media in a new request.
    const url = serve('dropped.mp4', createMp4());
    isDropped = (request) => request > 1;

    await expect(media.extractFrame(url, 2)).rejects.toThrow(MediaToolError);
    expect(requests.length).toBeGreaterThan(1);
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
