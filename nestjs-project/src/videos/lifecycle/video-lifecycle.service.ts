import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type FindOptionsWhere, LessThan, Repository } from 'typeorm';
import { Video } from '../entities/video.entity';
import { VideoErrorCode, VideoStatus } from '../videos.constants';
import type { VideoMetadata } from '../videos.types';

export interface ProcessingResult {
  durationSeconds: number;
  metadata: VideoMetadata;
  thumbnailKey: string;
}

/**
 * Every status change goes through here. Each one is a single UPDATE that also
 * checks the current status, so two processes can never both make the same
 * change. The methods return whether this call made it.
 */
@Injectable()
export class VideoLifecycleService {
  constructor(
    @InjectRepository(Video) private readonly videos: Repository<Video>,
  ) {}

  async startProcessing(videoId: string): Promise<boolean> {
    return this.change(
      { id: videoId, status: VideoStatus.DRAFT },
      { status: VideoStatus.PROCESSING, processing_started_at: new Date() },
    );
  }

  /** Undoes `startProcessing` when the job could not be published. */
  async returnToDraft(videoId: string): Promise<boolean> {
    return this.change(
      { id: videoId, status: VideoStatus.PROCESSING },
      { status: VideoStatus.DRAFT, processing_started_at: null },
    );
  }

  async markReady(videoId: string, result: ProcessingResult): Promise<boolean> {
    return this.change(
      { id: videoId, status: VideoStatus.PROCESSING },
      {
        status: VideoStatus.READY,
        duration_seconds: result.durationSeconds,
        metadata: result.metadata,
        thumbnail_key: result.thumbnailKey,
      },
    );
  }

  async markError(videoId: string, code: VideoErrorCode): Promise<boolean> {
    return this.change(
      { id: videoId, status: VideoStatus.PROCESSING },
      { status: VideoStatus.ERROR, error_code: code },
    );
  }

  /** Restarts the deadline of a video whose job was published again. */
  async restartDeadline(videoId: string): Promise<boolean> {
    return this.change(
      { id: videoId, status: VideoStatus.PROCESSING },
      { processing_started_at: new Date() },
    );
  }

  async findProcessingSince(limit: Date): Promise<Video[]> {
    return this.videos.findBy({
      status: VideoStatus.PROCESSING,
      processing_started_at: LessThan(limit),
    });
  }

  private async change(
    where: FindOptionsWhere<Video>,
    values: Parameters<Repository<Video>['update']>[1],
  ): Promise<boolean> {
    const { affected } = await this.videos.update(where, values);
    return affected === 1;
  }
}
