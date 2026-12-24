import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StorageService } from '../../storage/storage.service';
import { Video } from '../entities/video.entity';
import { VideoLifecycleService } from '../lifecycle/video-lifecycle.service';
import { VideoStatus } from '../videos.constants';
import { MediaService } from './media.service';

/** Covers the slowest case: a 10GB file read more than once. */
const SOURCE_URL_TTL_SECONDS = 2 * 60 * 60;

@Injectable()
export class VideoProcessingService {
  private readonly logger = new Logger(VideoProcessingService.name);

  constructor(
    @InjectRepository(Video) private readonly videos: Repository<Video>,
    private readonly storage: StorageService,
    private readonly media: MediaService,
    private readonly lifecycle: VideoLifecycleService,
  ) {}

  /** Safe to repeat: the queue may deliver the same job more than once. */
  async process(videoId: string): Promise<void> {
    const video = await this.videos.findOneBy({ id: videoId });
    if (video?.status !== VideoStatus.PROCESSING) {
      this.logger.warn({
        event: 'job_ignored',
        video_id: videoId,
        status: video?.status ?? 'not_found',
      });
      return;
    }

    const url = await this.storage.signInternalReadUrl(
      video.storage_key,
      SOURCE_URL_TTL_SECONDS,
    );
    const { durationSeconds, metadata } = await this.media.inspect(
      url,
      video.content_type,
    );
    const thumbnail = await this.media.extractFrame(url, durationSeconds);
    const thumbnailKey = `videos/${video.id}/thumbnail.jpg`;
    await this.storage.putObject(thumbnailKey, thumbnail, 'image/jpeg');
    await this.lifecycle.markReady(video.id, {
      durationSeconds,
      metadata,
      thumbnailKey,
    });
  }
}
