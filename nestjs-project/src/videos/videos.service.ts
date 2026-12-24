import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import appConfig from '../config/app.config';
import { StorageService } from '../storage/storage.service';
import type { VideoResponseDto } from './dto/video-response.dto';
import { Video } from './entities/video.entity';
import { READ_URL_TTL_SECONDS, VideoStatus } from './videos.constants';
import { isPublicId } from './public-id.util';
import {
  VideoAccessDeniedException,
  VideoNotFoundException,
  VideoNotReadyException,
} from './videos.exceptions';

@Injectable()
export class VideosService {
  constructor(
    @InjectRepository(Video) private readonly videos: Repository<Video>,
    private readonly storage: StorageService,
    @Inject(appConfig.KEY)
    private readonly app: ConfigType<typeof appConfig>,
  ) {}

  /** A ready video is public; in any other status only its owner sees it. */
  async getVisible(publicId: string, userId?: string): Promise<Video> {
    const video = await this.find(publicId);
    if (video.status !== VideoStatus.READY) assertOwner(video, userId);
    return video;
  }

  async getOwned(publicId: string, userId: string): Promise<Video> {
    const video = await this.find(publicId);
    assertOwner(video, userId);
    return video;
  }

  async getStreamUrl(publicId: string): Promise<string> {
    const video = await this.getReady(publicId);
    return this.storage.signPublicReadUrl(video.storage_key, {
      expiresInSeconds: READ_URL_TTL_SECONDS,
    });
  }

  async getDownloadUrl(publicId: string): Promise<string> {
    const video = await this.getReady(publicId);
    return this.storage.signPublicReadUrl(video.storage_key, {
      expiresInSeconds: READ_URL_TTL_SECONDS,
      downloadFilename: video.original_filename,
    });
  }

  async toResponse(video: Video): Promise<VideoResponseDto> {
    return {
      public_id: video.public_id,
      url: `${this.app.url}/videos/${video.public_id}`,
      title: video.title,
      status: video.status,
      content_type: video.content_type,
      size_bytes: video.size_bytes,
      duration_seconds: video.duration_seconds,
      metadata: video.metadata,
      thumbnail_url: video.thumbnail_key
        ? await this.storage.signPublicReadUrl(video.thumbnail_key, {
            expiresInSeconds: READ_URL_TTL_SECONDS,
          })
        : null,
      error_code: video.error_code,
      created_at: video.created_at,
    };
  }

  private async getReady(publicId: string): Promise<Video> {
    const video = await this.find(publicId);
    if (video.status !== VideoStatus.READY) throw new VideoNotReadyException();
    return video;
  }

  private async find(publicId: string): Promise<Video> {
    // The id comes from the URL and may hold text that the database refuses.
    if (!isPublicId(publicId)) throw new VideoNotFoundException();
    const video = await this.videos.findOne({
      where: { public_id: publicId },
      relations: { channel: true },
    });
    if (!video) throw new VideoNotFoundException();
    return video;
  }
}

function assertOwner(video: Video, userId: string | undefined): void {
  if (video.channel.user_id !== userId) throw new VideoAccessDeniedException();
}
