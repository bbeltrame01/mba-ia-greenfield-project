import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';
import { ChannelsService } from '../../channels/channels.service';
import { StorageService } from '../../storage/storage.service';
import { Video } from '../entities/video.entity';
import { VideoLifecycleService } from '../lifecycle/video-lifecycle.service';
import { VideoQueueService } from '../lifecycle/video-queue.service';
import {
  MAX_VIDEO_SIZE_BYTES,
  UPLOAD_PART_SIZE_BYTES,
  VideoStatus,
} from '../videos.constants';
import {
  ChannelNotFoundException,
  InvalidVideoStatusException,
  ProcessingQueueUnavailableException,
  UnsupportedVideoFormatException,
  UploadIncompleteException,
  UploadNotResumableException,
  VideoTooLargeException,
} from '../videos.exceptions';
import { VideosService } from '../videos.service';
import { VideoUploadsService } from './video-uploads.service';
import { SILENT_LOGGER } from '../../test/silent-logger';

const SIZE = UPLOAD_PART_SIZE_BYTES + 10;
const PART_1 = { partNumber: 1, sizeBytes: UPLOAD_PART_SIZE_BYTES, etag: 'a' };
const PART_2 = { partNumber: 2, sizeBytes: 10, etag: 'b' };

const dto = {
  title: 'Holidays',
  file_name: 'holidays.mp4',
  content_type: 'video/mp4',
  size_bytes: SIZE,
};
const makeVideo = (status = VideoStatus.DRAFT) =>
  ({
    id: 'video-1',
    public_id: 'abcdefghijk',
    status,
    size_bytes: SIZE,
    storage_key: 'videos/video-1/original.mp4',
  }) as Video;
const uniqueViolation = (column: string) =>
  Object.assign(new QueryFailedError('INSERT', [], new Error()), {
    code: '23505',
    detail: `Key (${column})=(x) already exists.`,
  });

describe('VideoUploadsService', () => {
  let service: VideoUploadsService;
  const repository = {
    create: jest.fn(),
    insert: jest.fn(),
    findOneOrFail: jest.fn(),
  };
  const channels = { findByUserId: jest.fn() };
  const videos = { getOwned: jest.fn() };
  const storage = {
    createMultipartUpload: jest.fn(),
    signUploadParts: jest.fn(),
    listParts: jest.fn(),
    completeMultipartUpload: jest.fn(),
    getObjectSize: jest.fn(),
  };
  const lifecycle = { startProcessing: jest.fn(), returnToDraft: jest.fn() };
  const queue = { publish: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    repository.create.mockImplementation((data: object) => ({ ...data }));
    repository.findOneOrFail.mockResolvedValue({ upload_id: 'upload-1' });
    channels.findByUserId.mockResolvedValue({ id: 'channel-1' });
    videos.getOwned.mockResolvedValue(makeVideo());
    storage.createMultipartUpload.mockResolvedValue('upload-1');
    storage.signUploadParts.mockImplementation(
      async (_key: string, _id: string, parts: object[]) =>
        parts.map(() => 'http://storage/part'),
    );
    storage.listParts.mockResolvedValue([PART_1, PART_2]);
    storage.getObjectSize.mockResolvedValue(SIZE);
    lifecycle.startProcessing.mockResolvedValue(true);

    const module = await Test.createTestingModule({
      providers: [
        VideoUploadsService,
        { provide: getRepositoryToken(Video), useValue: repository },
        { provide: ChannelsService, useValue: channels },
        { provide: VideosService, useValue: videos },
        { provide: StorageService, useValue: storage },
        { provide: VideoLifecycleService, useValue: lifecycle },
        { provide: VideoQueueService, useValue: queue },
      ],
    })
      .setLogger(SILENT_LOGGER)
      .compile();
    service = module.get(VideoUploadsService);
  });

  describe('start', () => {
    it('should create the draft and return every part as pending', async () => {
      const { video, upload } = await service.start('user-1', dto);

      expect(video).toMatchObject({
        channel_id: 'channel-1',
        title: 'Holidays',
        upload_id: 'upload-1',
      });
      expect(upload).toMatchObject({ total_parts: 2, received_parts: [] });
      expect(upload.pending_parts.map((part) => part.size_bytes)).toEqual([
        UPLOAD_PART_SIZE_BYTES,
        10,
      ]);
    });

    it('should try another public id when the first one already exists', async () => {
      repository.insert.mockRejectedValueOnce(uniqueViolation('public_id'));

      const { video } = await service.start('user-1', dto);

      const [[first], [second]] = repository.insert.mock.calls as [Video][];
      expect(repository.insert).toHaveBeenCalledTimes(2);
      expect(second.public_id).not.toBe(first.public_id);
      expect(video.public_id).toBe(second.public_id);
    });

    it('should give up after 5 collisions', async () => {
      repository.insert.mockRejectedValue(uniqueViolation('public_id'));

      await expect(service.start('user-1', dto)).rejects.toThrow(
        QueryFailedError,
      );
      expect(repository.insert).toHaveBeenCalledTimes(5);
    });

    it('should not retry other database errors', async () => {
      repository.insert.mockRejectedValue(new Error('connection lost'));

      await expect(service.start('user-1', dto)).rejects.toThrow(
        'connection lost',
      );
      expect(repository.insert).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['another type', { content_type: 'video/quicktime' }],
      ['another extension', { file_name: 'holidays.mov' }],
      ['an extension of the other format', { file_name: 'holidays.webm' }],
    ])('should refuse %s', async (_name, change) => {
      await expect(
        service.start('user-1', { ...dto, ...change }),
      ).rejects.toThrow(UnsupportedVideoFormatException);
      expect(storage.createMultipartUpload).not.toHaveBeenCalled();
    });

    it('should accept exactly 10GB and refuse one byte more', async () => {
      const start = (size_bytes: number) =>
        service.start('user-1', { ...dto, size_bytes });

      await expect(start(MAX_VIDEO_SIZE_BYTES)).resolves.toBeDefined();
      await expect(start(MAX_VIDEO_SIZE_BYTES + 1)).rejects.toThrow(
        VideoTooLargeException,
      );
    });

    it('should refuse a user without a channel', async () => {
      channels.findByUserId.mockResolvedValue(null);

      await expect(service.start('user-1', dto)).rejects.toThrow(
        ChannelNotFoundException,
      );
    });
  });

  describe('resume', () => {
    it('should sign only the missing parts', async () => {
      storage.listParts.mockResolvedValue([PART_1]);

      const upload = await service.resume('user-1', 'abcdefghijk');

      expect(upload.received_parts).toEqual([1]);
      expect(upload.pending_parts).toEqual([
        { part_number: 2, size_bytes: 10, url: 'http://storage/part' },
      ]);
    });

    it('should report every part as received when only the completion is missing', async () => {
      storage.listParts.mockResolvedValue(null);

      const upload = await service.resume('user-1', 'abcdefghijk');

      expect(upload).toMatchObject({
        received_parts: [1, 2],
        pending_parts: [],
      });
    });

    it('should refuse an upload that expired in storage', async () => {
      storage.listParts.mockResolvedValue(null);
      storage.getObjectSize.mockResolvedValue(null);

      await expect(service.resume('user-1', 'abcdefghijk')).rejects.toThrow(
        UploadNotResumableException,
      );
    });

    it('should refuse a video that is no longer a draft', async () => {
      videos.getOwned.mockResolvedValue(makeVideo(VideoStatus.PROCESSING));

      await expect(service.resume('user-1', 'abcdefghijk')).rejects.toThrow(
        UploadNotResumableException,
      );
    });
  });

  describe('complete', () => {
    const complete = () => service.complete('user-1', 'abcdefghijk');

    it('should join the parts, change the status and publish the job', async () => {
      await complete();

      expect(storage.completeMultipartUpload).toHaveBeenCalledWith(
        'videos/video-1/original.mp4',
        'upload-1',
        [PART_1, PART_2],
      );
      expect(lifecycle.startProcessing).toHaveBeenCalledWith('video-1');
      expect(queue.publish).toHaveBeenCalledWith('video-1');
    });

    it('should return to draft when the queue is unavailable', async () => {
      queue.publish.mockRejectedValue(new Error('redis is down'));

      await expect(complete()).rejects.toThrow(
        ProcessingQueueUnavailableException,
      );
      expect(lifecycle.returnToDraft).toHaveBeenCalledWith('video-1');
    });

    it('should continue when a previous call had already joined the parts', async () => {
      storage.listParts.mockResolvedValue(null);

      await complete();

      expect(storage.completeMultipartUpload).not.toHaveBeenCalled();
      expect(queue.publish).toHaveBeenCalledTimes(1);
    });

    it('should not publish when a simultaneous call won', async () => {
      lifecycle.startProcessing.mockResolvedValue(false);

      await complete();

      expect(queue.publish).not.toHaveBeenCalled();
    });

    it.each([VideoStatus.PROCESSING, VideoStatus.READY])(
      'should change nothing when the video is %s',
      async (status) => {
        videos.getOwned.mockResolvedValue(makeVideo(status));

        await expect(complete()).resolves.toMatchObject({ status });
        expect(lifecycle.startProcessing).not.toHaveBeenCalled();
        expect(queue.publish).not.toHaveBeenCalled();
      },
    );

    it('should refuse a video in error', async () => {
      videos.getOwned.mockResolvedValue(makeVideo(VideoStatus.ERROR));

      await expect(complete()).rejects.toThrow(InvalidVideoStatusException);
    });

    it('should refuse an upload with missing parts', async () => {
      storage.listParts.mockResolvedValue([PART_1]);

      await expect(complete()).rejects.toThrow(UploadIncompleteException);
      expect(storage.completeMultipartUpload).not.toHaveBeenCalled();
      expect(lifecycle.startProcessing).not.toHaveBeenCalled();
    });

    it.each([null, SIZE - 1])(
      'should refuse when storage holds %s bytes',
      async (size) => {
        storage.getObjectSize.mockResolvedValue(size);

        await expect(complete()).rejects.toThrow(UploadIncompleteException);
        expect(lifecycle.startProcessing).not.toHaveBeenCalled();
      },
    );
  });
});
