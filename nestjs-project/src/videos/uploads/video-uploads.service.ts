import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChannelsService } from '../../channels/channels.service';
import { isPgUniqueViolationOnColumn } from '../../common/database/pg-errors.util';
import { errorMessage } from '../../common/error-message.util';
import {
  type PartSize,
  StorageService,
  type StoredPart,
} from '../../storage/storage.service';
import type { CreateVideoDto } from '../dto/create-video.dto';
import type { UploadResponseDto } from '../dto/upload-response.dto';
import { Video } from '../entities/video.entity';
import { VideoLifecycleService } from '../lifecycle/video-lifecycle.service';
import { VideoQueueService } from '../lifecycle/video-queue.service';
import { generatePublicId } from '../public-id.util';
import { planUploadParts } from '../upload-plan.util';
import {
  MAX_VIDEO_SIZE_BYTES,
  UPLOAD_PART_SIZE_BYTES,
  UPLOAD_URL_TTL_SECONDS,
  VIDEO_FORMATS,
  VideoStatus,
  VideoVisibility,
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

const MAX_PUBLIC_ID_ATTEMPTS = 5;

/** Upload control. The bytes go straight from the client to storage. */
@Injectable()
export class VideoUploadsService {
  private readonly logger = new Logger(VideoUploadsService.name);

  constructor(
    @InjectRepository(Video) private readonly videos: Repository<Video>,
    private readonly channelsService: ChannelsService,
    private readonly videosService: VideosService,
    private readonly storage: StorageService,
    private readonly lifecycle: VideoLifecycleService,
    private readonly queue: VideoQueueService,
  ) {}

  async start(
    userId: string,
    dto: CreateVideoDto,
  ): Promise<{ video: Video; upload: UploadResponseDto }> {
    const extension = VIDEO_FORMATS[dto.content_type];
    if (!extension || extname(dto.file_name).toLowerCase() !== `.${extension}`)
      throw new UnsupportedVideoFormatException();
    if (dto.size_bytes > MAX_VIDEO_SIZE_BYTES)
      throw new VideoTooLargeException();

    const channel = await this.channelsService.findByUserId(userId);
    if (!channel) throw new ChannelNotFoundException();

    const id = randomUUID();
    const storageKey = `videos/${id}/original.${extension}`;
    const uploadId = await this.storage.createMultipartUpload(
      storageKey,
      dto.content_type,
    );
    const video = await this.insertWithUniquePublicId({
      id,
      channel_id: channel.id,
      title: dto.title,
      original_filename: dto.file_name,
      content_type: dto.content_type,
      size_bytes: dto.size_bytes,
      storage_key: storageKey,
      upload_id: uploadId,
      thumbnail_key: null,
      duration_seconds: null,
      metadata: null,
      error_code: null,
      processing_started_at: null,
      description: null,
      category: null,
      visibility: VideoVisibility.PUBLIC,
      published_at: null,
      views: 0,
      custom_thumbnail_key: null,
    });
    video.channel = channel;

    this.log('upload_started', video, { size_bytes: video.size_bytes });
    return { video, upload: await this.describeUpload(video, uploadId, []) };
  }

  async resume(userId: string, publicId: string): Promise<UploadResponseDto> {
    const video = await this.videosService.getOwned(publicId, userId);
    if (video.status !== VideoStatus.DRAFT)
      throw new UploadNotResumableException();

    const uploadId = await this.getUploadId(video);
    const received = await this.listReceivedParts(video, uploadId);

    this.log('upload_resumed', video, { received_parts: received.length });
    return this.describeUpload(video, uploadId, received);
  }

  /** Safe to repeat: a video already sent for processing is returned as is. */
  async complete(userId: string, publicId: string): Promise<Video> {
    const video = await this.videosService.getOwned(publicId, userId);
    if (video.status === VideoStatus.ERROR)
      throw new InvalidVideoStatusException();
    if (video.status !== VideoStatus.DRAFT) return video;

    await this.finishFile(video);

    // False when a simultaneous request completed the same upload first.
    if (await this.lifecycle.startProcessing(video.id)) {
      await this.publishOrUndo(video);
      this.log('upload_completed', video);
    }
    return this.videosService.getOwned(publicId, userId);
  }

  private async publishOrUndo(video: Video): Promise<void> {
    try {
      await this.queue.publish(video.id);
    } catch (err) {
      await this.lifecycle.returnToDraft(video.id);
      this.logger.error({
        event: 'publish_failed',
        video_id: video.id,
        video_public_id: video.public_id,
        error: errorMessage(err),
      });
      throw new ProcessingQueueUnavailableException();
    }
  }

  /** Joins the parts and confirms that storage holds the whole file. */
  private async finishFile(video: Video): Promise<void> {
    const uploadId = await this.getUploadId(video);
    const parts = await this.storage.listParts(video.storage_key, uploadId);

    // Null when a previous completion joined the parts and failed after it.
    if (parts) {
      if (keepPlannedParts(video, parts).length !== planOf(video).length)
        throw new UploadIncompleteException();
      await this.storage.completeMultipartUpload(
        video.storage_key,
        uploadId,
        parts,
      );
    }

    if (!(await this.isFileStored(video)))
      throw new UploadIncompleteException();
  }

  private async listReceivedParts(
    video: Video,
    uploadId: string,
  ): Promise<PartSize[]> {
    const parts = await this.storage.listParts(video.storage_key, uploadId);
    if (parts) return keepPlannedParts(video, parts);

    // The parts were joined but processing did not start: only the completion
    // is missing. Otherwise the upload expired in storage.
    if (await this.isFileStored(video)) return planOf(video);
    throw new UploadNotResumableException();
  }

  private async isFileStored(video: Video): Promise<boolean> {
    const size = await this.storage.getObjectSize(video.storage_key);
    return size === video.size_bytes;
  }

  private async describeUpload(
    video: Video,
    uploadId: string,
    received: PartSize[],
  ): Promise<UploadResponseDto> {
    const receivedNumbers = received.map((part) => part.partNumber);
    const plan = planOf(video);
    const pending = plan.filter(
      (part) => !receivedNumbers.includes(part.partNumber),
    );
    const expiresAt = new Date(Date.now() + UPLOAD_URL_TTL_SECONDS * 1000);
    const urls = await this.storage.signUploadParts(
      video.storage_key,
      uploadId,
      pending,
      UPLOAD_URL_TTL_SECONDS,
    );

    return {
      part_size_bytes: UPLOAD_PART_SIZE_BYTES,
      total_parts: plan.length,
      received_parts: receivedNumbers,
      pending_parts: pending.map((part, index) => ({
        part_number: part.partNumber,
        size_bytes: part.sizeBytes,
        url: urls[index],
      })),
      expires_at: expiresAt,
    };
  }

  private async insertWithUniquePublicId(
    data: Omit<
      Video,
      'public_id' | 'status' | 'channel' | 'created_at' | 'updated_at'
    >,
  ): Promise<Video> {
    for (let attempt = 1; ; attempt++) {
      const video = this.videos.create({
        ...data,
        public_id: generatePublicId(),
      });
      try {
        await this.videos.insert(video);
        return video;
      } catch (err) {
        const collided = isPgUniqueViolationOnColumn(err, 'public_id');
        if (!collided || attempt === MAX_PUBLIC_ID_ATTEMPTS) throw err;
      }
    }
  }

  /** The upload id gives write access to the file, so queries leave it out. */
  private async getUploadId(video: Video): Promise<string> {
    const { upload_id } = await this.videos.findOneOrFail({
      where: { id: video.id },
      select: { id: true, upload_id: true },
    });
    return upload_id;
  }

  private log(event: string, video: Video, extra: object = {}): void {
    this.logger.log({
      event,
      video_id: video.id,
      video_public_id: video.public_id,
      ...extra,
    });
  }
}

function planOf(video: Video): PartSize[] {
  return planUploadParts(video.size_bytes);
}

function keepPlannedParts(video: Video, parts: StoredPart[]): StoredPart[] {
  const plan = planOf(video);
  return parts.filter(
    (part) => plan[part.partNumber - 1]?.sizeBytes === part.sizeBytes,
  );
}
