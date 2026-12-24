import { randomUUID } from 'node:crypto';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import storageConfig from '../config/storage.config';
import { resetTestBucket } from '../test/storage';
import { StorageModule } from './storage.module';
import { StorageService } from './storage.service';

const MINIMUM_PART_SIZE = 5 * 1024 ** 2;
const FIRST_PART = Buffer.alloc(MINIMUM_PART_SIZE, 'a');
const LAST_PART = Buffer.from('the end');
const URL_TTL_SECONDS = 10 * 60;
const ONE_HOUR_MS = 60 * 60_000;

const put = (url: string, body: Buffer) =>
  fetch(url, { method: 'PUT', body: new Uint8Array(body) });

describe('StorageService (integration)', () => {
  let module: TestingModule;
  let storage: StorageService;
  let key: string;

  beforeAll(async () => {
    await resetTestBucket();
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [storageConfig] }),
        StorageModule,
      ],
    }).compile();
    storage = module.get(StorageService);
  });

  afterAll(async () => {
    await module.close();
  });

  beforeEach(() => {
    key = `videos/${randomUUID()}/original.mp4`;
  });

  const signPart = async (uploadId: string, body: Buffer, partNumber = 1) => {
    const parts = [{ partNumber, sizeBytes: body.length }];
    const [url] = await storage.signUploadParts(
      key,
      uploadId,
      parts,
      URL_TTL_SECONDS,
    );
    return url;
  };

  it('should receive a file in parts and join it', async () => {
    const uploadId = await storage.createMultipartUpload(key, 'video/mp4');
    const first = await put(await signPart(uploadId, FIRST_PART), FIRST_PART);
    const last = await put(await signPart(uploadId, LAST_PART, 2), LAST_PART);
    expect([first.status, last.status]).toEqual([200, 200]);

    const parts = await storage.listParts(key, uploadId);
    expect(parts).toMatchObject([
      { partNumber: 1, sizeBytes: FIRST_PART.length },
      { partNumber: 2, sizeBytes: LAST_PART.length },
    ]);
    await expect(storage.getObjectSize(key)).resolves.toBeNull();

    await storage.completeMultipartUpload(key, uploadId, parts!);

    await expect(storage.getObjectSize(key)).resolves.toBe(
      FIRST_PART.length + LAST_PART.length,
    );
    await expect(storage.listParts(key, uploadId)).resolves.toBeNull();
    await expect(
      storage.completeMultipartUpload(key, uploadId, parts!),
    ).resolves.toBeUndefined();
  });

  it('should refuse a part with a size other than the signed one', async () => {
    const uploadId = await storage.createMultipartUpload(key, 'video/mp4');
    const url = await signPart(uploadId, LAST_PART);

    const response = await put(url, Buffer.from('more bytes than declared'));

    expect(response.status).toBe(403);
    await expect(storage.listParts(key, uploadId)).resolves.toEqual([]);
  });

  it('should refuse a signed URL moved to another part or file', async () => {
    const uploadId = await storage.createMultipartUpload(key, 'video/mp4');
    const url = await signPart(uploadId, LAST_PART);

    const otherPart = url.replace('partNumber=1', 'partNumber=2');
    const otherFile = url.replace('original.mp4', 'thumbnail.jpg');
    expect(otherPart).not.toBe(url);
    expect(otherFile).not.toBe(url);

    expect((await put(otherPart, LAST_PART)).status).toBe(403);
    expect((await put(otherFile, LAST_PART)).status).toBe(403);
  });

  it('should report an unreachable storage as a failure, never as a missing file', async () => {
    const offlineModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [storageConfig] }),
        StorageModule,
      ],
    })
      .overrideProvider(storageConfig.KEY)
      .useValue({ ...storageConfig(), endpoint: 'http://127.0.0.1:1' })
      .compile();
    const offline = offlineModule.get(StorageService);

    await expect(offline.getObjectSize(key)).rejects.toThrow();
    await expect(offline.listParts(key, 'upload')).rejects.toThrow();
    await expect(
      offline.completeMultipartUpload(key, 'upload', []),
    ).rejects.toThrow();
    await offlineModule.close();
  });

  it('should keep the parts when the declared ones do not match', async () => {
    const uploadId = await storage.createMultipartUpload(key, 'video/mp4');
    await put(await signPart(uploadId, LAST_PART), LAST_PART);
    const [part] = (await storage.listParts(key, uploadId))!;

    await expect(
      storage.completeMultipartUpload(key, uploadId, [
        { ...part, etag: '"00000000000000000000000000000000"' },
      ]),
    ).rejects.toThrow();

    await expect(storage.getObjectSize(key)).resolves.toBeNull();
    await expect(storage.listParts(key, uploadId)).resolves.toHaveLength(1);
  });

  describe('reading', () => {
    const content = Buffer.from('0123456789');

    beforeEach(async () => {
      await storage.putObject(key, content, 'video/mp4');
    });

    it('should deliver only the requested range', async () => {
      const url = await storage.signPublicReadUrl(key, {
        expiresInSeconds: URL_TTL_SECONDS,
      });

      const range = await fetch(url, { headers: { Range: 'bytes=2-4' } });
      const beyond = await fetch(url, { headers: { Range: 'bytes=50-60' } });

      expect(range.status).toBe(206);
      expect(range.headers.get('content-range')).toBe('bytes 2-4/10');
      await expect(range.text()).resolves.toBe('234');
      expect(beyond.status).toBe(416);
    });

    it('should name the downloaded file, whatever characters it has', async () => {
      const url = await storage.signPublicReadUrl(key, {
        expiresInSeconds: URL_TTL_SECONDS,
        downloadFilename: 'férias "2026" (1).mp4',
      });

      const response = await fetch(url);

      expect(response.status).toBe(200);
      expect(response.headers.get('content-disposition')).toBe(
        `attachment; filename="f_rias _2026_ (1).mp4"; filename*=UTF-8''f%C3%A9rias%20%222026%22%20%281%29.mp4`,
      );
    });

    it('should refuse an expired URL and a request without signature', async () => {
      const sign = () => storage.signInternalReadUrl(key, URL_TTL_SECONDS);
      const valid = await sign();
      // Signed in the past: waiting for a short URL to expire would depend on
      // the clock of the machine running steadily.
      jest.useFakeTimers({
        now: Date.now() - ONE_HOUR_MS,
        doNotFake: ['nextTick', 'queueMicrotask'],
      });
      const expired = await sign().finally(() => jest.useRealTimers());

      expect((await fetch(valid)).status).toBe(200);
      expect((await fetch(expired)).status).toBe(403);
      expect((await fetch(valid.split('?')[0])).status).toBe(403);
    });
  });
});
