import { Test } from '@nestjs/testing';
import { type Job, UnrecoverableError } from 'bullmq';
import { MetricsService } from '../../observability/metrics.service';
import { VideoLifecycleService } from '../lifecycle/video-lifecycle.service';
import type { ProcessVideoJobData } from '../lifecycle/video-queue.service';
import { VideoErrorCode } from '../videos.constants';
import { InvalidMediaError, MediaToolError } from './media.errors';
import { VideoProcessingService } from './video-processing.service';
import { VideoProcessor } from './video.processor';
import { SILENT_LOGGER } from '../../test/silent-logger';

const makeJob = (attemptsMade: number) =>
  ({
    name: 'process-video',
    data: { videoId: 'video-1' },
    attemptsMade,
    opts: { attempts: 3 },
  }) as Job<ProcessVideoJobData>;

describe('VideoProcessor', () => {
  let processor: VideoProcessor;
  const processing = { process: jest.fn() };
  const lifecycle = { markError: jest.fn() };
  const metrics = { recordJob: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        VideoProcessor,
        { provide: VideoProcessingService, useValue: processing },
        { provide: VideoLifecycleService, useValue: lifecycle },
        { provide: MetricsService, useValue: metrics },
      ],
    })
      .setLogger(SILENT_LOGGER)
      .compile();
    processor = module.get(VideoProcessor);
  });

  const expectResult = (result: string) =>
    expect(metrics.recordJob).toHaveBeenCalledWith(
      'process-video',
      result,
      expect.any(Number),
    );

  it('should process the video of the job', async () => {
    await processor.process(makeJob(0));

    expect(processing.process).toHaveBeenCalledWith('video-1');
    expect(lifecycle.markError).not.toHaveBeenCalled();
    expectResult('completed');
  });

  it('should mark an invalid file as error on the first attempt, without retries', async () => {
    processing.process.mockRejectedValue(new InvalidMediaError('broken'));

    await expect(processor.process(makeJob(0))).rejects.toThrow(
      UnrecoverableError,
    );

    expect(lifecycle.markError).toHaveBeenCalledWith(
      'video-1',
      VideoErrorCode.INVALID_FILE,
    );
    expectResult('failed');
  });

  it.each([0, 1])(
    'should keep the status when attempt index %i fails temporarily',
    async (attemptsMade) => {
      const failure = new MediaToolError('storage unavailable');
      processing.process.mockRejectedValue(failure);

      await expect(processor.process(makeJob(attemptsMade))).rejects.toBe(
        failure,
      );

      expect(lifecycle.markError).not.toHaveBeenCalled();
      expectResult('retried');
    },
  );

  it('should mark the video as error when the last attempt fails', async () => {
    processing.process.mockRejectedValue(new MediaToolError('unavailable'));

    await expect(processor.process(makeJob(2))).rejects.toThrow(MediaToolError);

    expect(lifecycle.markError).toHaveBeenCalledWith(
      'video-1',
      VideoErrorCode.PROCESSING_FAILED,
    );
    expectResult('failed');
  });
});
