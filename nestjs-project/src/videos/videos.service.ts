import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository, type SelectQueryBuilder } from 'typeorm';
import appConfig from '../config/app.config';
import { StorageService } from '../storage/storage.service';
import type { ThumbnailUploadDto } from './dto/thumbnail.dto';
import type { UpdateVideoDto } from './dto/update-video.dto';
import type {
  ListOwnVideosQueryDto,
  ListVideosQueryDto,
  PageQueryDto,
  VideoListResponseDto,
} from './dto/video-list.dto';
import type { VideoResponseDto } from './dto/video-response.dto';
import { Video } from './entities/video.entity';
import {
  DEFAULT_PAGE_SIZE,
  READ_URL_TTL_SECONDS,
  THUMBNAIL_FORMATS,
  UPLOAD_URL_TTL_SECONDS,
  VideoSort,
  VideoStatus,
  VideoVisibility,
} from './videos.constants';
import { isPublicId } from './public-id.util';
import {
  UploadIncompleteException,
  VideoAccessDeniedException,
  VideoNotFoundException,
  VideoNotPublishedException,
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

  /** A published video is open to anyone; a draft only to its owner. */
  async getVisible(publicId: string, userId?: string): Promise<Video> {
    const video = await this.find(publicId);
    if (!isPublished(video)) assertOwner(video, userId);
    return video;
  }

  /** The video that people can react to and comment on. */
  async getPublished(publicId: string, userId?: string): Promise<Video> {
    const video = await this.getVisible(publicId, userId);
    if (!isPublished(video)) throw new VideoNotPublishedException();
    return video;
  }

  /** Published videos that `scope` picks and orders, for lists of a person. */
  async listChosen(
    { page = 1, limit = DEFAULT_PAGE_SIZE }: { page?: number; limit?: number },
    scope: (builder: SelectQueryBuilder<Video>) => void,
  ): Promise<VideoListResponseDto> {
    const builder = this.listing({})
      .andWhere('video.status = :status', { status: VideoStatus.READY })
      .andWhere('video.published_at IS NOT NULL');
    scope(builder);
    // Every join is to one row per video, so a plain offset counts videos.
    const [videos, total] = await builder
      .offset((page - 1) * limit)
      .limit(limit)
      .getManyAndCount();
    const items = await Promise.all(
      videos.map((video) => this.toResponse(video)),
    );
    return { items, total, page, limit };
  }

  /** Public and published videos, for the home page and the channel pages. */
  async listPublished(
    query: ListVideosQueryDto,
  ): Promise<VideoListResponseDto> {
    const builder = this.listing(query)
      .andWhere('video.status = :status', { status: VideoStatus.READY })
      .andWhere('video.published_at IS NOT NULL')
      .andWhere('video.visibility = :visibility', {
        visibility: VideoVisibility.PUBLIC,
      });
    if (query.category)
      builder.andWhere('video.category = :category', {
        category: query.category,
      });
    if (query.channel)
      builder.andWhere('channel.nickname = :nickname', {
        nickname: query.channel,
      });
    return this.paginate(builder, query, 'video.published_at');
  }

  /** Every video of the person's channel, drafts included. */
  async listOwn(
    userId: string,
    query: ListOwnVideosQueryDto,
  ): Promise<VideoListResponseDto> {
    const builder = this.listing(query).andWhere('channel.user_id = :userId', {
      userId,
    });
    if (query.visibility)
      builder.andWhere('video.visibility = :visibility', {
        visibility: query.visibility,
      });
    return this.paginate(builder, query, 'video.created_at');
  }

  async update(
    userId: string,
    publicId: string,
    changes: UpdateVideoDto,
  ): Promise<Video> {
    const video = await this.getOwned(publicId, userId);
    const defined = Object.fromEntries(
      Object.entries(changes).filter(([, value]) => value !== undefined),
    );
    if (Object.keys(defined).length === 0) return video;
    await this.videos.update(video.id, defined);
    return this.getOwned(publicId, userId);
  }

  async publish(userId: string, publicId: string): Promise<Video> {
    const video = await this.getOwned(publicId, userId);
    if (video.status !== VideoStatus.READY) throw new VideoNotReadyException();
    // Publishing again keeps the date of the first time.
    await this.videos.update(
      { id: video.id, published_at: IsNull() },
      { published_at: new Date() },
    );
    return this.getOwned(publicId, userId);
  }

  async unpublish(userId: string, publicId: string): Promise<Video> {
    const video = await this.getOwned(publicId, userId);
    await this.videos.update(
      { id: video.id, published_at: Not(IsNull()) },
      { published_at: null },
    );
    return this.getOwned(publicId, userId);
  }

  async startThumbnailUpload(
    userId: string,
    publicId: string,
    dto: ThumbnailUploadDto,
  ): Promise<{ url: string }> {
    const video = await this.getOwned(publicId, userId);
    return {
      url: await this.storage.signPutUrl(thumbnailKey(video, dto), {
        contentType: dto.content_type,
        sizeBytes: dto.size_bytes,
        expiresInSeconds: UPLOAD_URL_TTL_SECONDS,
      }),
    };
  }

  async completeThumbnailUpload(
    userId: string,
    publicId: string,
    dto: ThumbnailUploadDto,
  ): Promise<Video> {
    const video = await this.getOwned(publicId, userId);
    const key = thumbnailKey(video, dto);
    if ((await this.storage.getObjectSize(key)) !== dto.size_bytes)
      throw new UploadIncompleteException();
    await this.videos.update(video.id, { custom_thumbnail_key: key });
    return this.getOwned(publicId, userId);
  }

  /** Counts only views of published videos; a draft preview does not count. */
  async registerView(publicId: string): Promise<void> {
    const video = await this.find(publicId);
    if (!isPublished(video)) return;
    // `updated_at` tells when the video changed, and a view does not change it.
    await this.videos
      .createQueryBuilder()
      .update()
      .set({ views: () => 'views + 1', updated_at: () => 'updated_at' })
      .where('id = :id', { id: video.id })
      .execute();
  }

  async getOwned(publicId: string, userId: string): Promise<Video> {
    const video = await this.find(publicId);
    assertOwner(video, userId);
    return video;
  }

  async getStreamUrl(publicId: string, userId?: string): Promise<string> {
    const video = await this.getReady(publicId, userId);
    return this.storage.signPublicReadUrl(video.storage_key, {
      expiresInSeconds: READ_URL_TTL_SECONDS,
    });
  }

  async getDownloadUrl(publicId: string, userId?: string): Promise<string> {
    const video = await this.getReady(publicId, userId);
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
      channel: {
        nickname: video.channel.nickname,
        name: video.channel.name,
      },
      description: video.description,
      category: video.category,
      visibility: video.visibility,
      published_at: video.published_at,
      views: video.views,
      original_filename: video.original_filename,
      status: video.status,
      content_type: video.content_type,
      size_bytes: video.size_bytes,
      duration_seconds: video.duration_seconds,
      metadata: video.metadata,
      thumbnail_url: await this.signThumbnail(video),
      error_code: video.error_code,
      created_at: video.created_at,
    };
  }

  private async signThumbnail(video: Video): Promise<string | null> {
    const key = video.custom_thumbnail_key ?? video.thumbnail_key;
    if (!key) return null;
    return this.storage.signPublicReadUrl(key, {
      expiresInSeconds: READ_URL_TTL_SECONDS,
    });
  }

  private listing({ q }: PageQueryDto): SelectQueryBuilder<Video> {
    const builder = this.videos
      .createQueryBuilder('video')
      .innerJoinAndSelect('video.channel', 'channel');
    const term = q?.trim().replaceAll('\u0000', '');
    if (term)
      builder.andWhere(
        '(video.title ILIKE :term OR channel.name ILIKE :term)',
        // `%` and `_` typed by the person are plain characters.
        { term: `%${term.replace(/[\\%_]/g, '\\$&')}%` },
      );
    return builder;
  }

  private async paginate(
    builder: SelectQueryBuilder<Video>,
    { page = 1, limit = DEFAULT_PAGE_SIZE, sort }: PageQueryDto,
    dateColumn: 'video.published_at' | 'video.created_at',
  ): Promise<VideoListResponseDto> {
    const direction = sort === VideoSort.OLDEST ? 'ASC' : 'DESC';
    if (sort === VideoSort.POPULAR) builder.orderBy('video.views', 'DESC');
    const [videos, total] = await builder
      .addOrderBy(dateColumn, direction)
      // Keeps the pages stable when two videos share the date.
      .addOrderBy('video.id', direction)
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    const items = await Promise.all(
      videos.map((video) => this.toResponse(video)),
    );
    return { items, total, page, limit };
  }

  /** A video that is not ready has nothing to play, whoever is asking. */
  private async getReady(publicId: string, userId?: string): Promise<Video> {
    const video = await this.find(publicId);
    if (video.status !== VideoStatus.READY) throw new VideoNotReadyException();
    if (!isPublished(video)) assertOwner(video, userId);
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

export function isPublished(video: Video): boolean {
  return video.status === VideoStatus.READY && video.published_at !== null;
}

/** One key per format: sending a new image replaces the previous one. */
function thumbnailKey(video: Video, dto: ThumbnailUploadDto): string {
  const extension = THUMBNAIL_FORMATS[dto.content_type];
  return `videos/${video.id}/custom-thumbnail.${extension}`;
}

function assertOwner(video: Video, userId: string | undefined): void {
  if (video.channel.user_id !== userId) throw new VideoAccessDeniedException();
}
