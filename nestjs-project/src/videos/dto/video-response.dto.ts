import { ApiProperty } from '@nestjs/swagger';
import {
  VideoCategory,
  VideoErrorCode,
  VideoStatus,
  VideoVisibility,
} from '../videos.constants';

export class VideoMetadataDto {
  @ApiProperty({ enum: ['mp4', 'webm'] })
  container: 'mp4' | 'webm';

  @ApiProperty({ example: 'h264' })
  video_codec: string;

  @ApiProperty({ type: String, nullable: true, example: 'aac' })
  audio_codec: string | null;

  @ApiProperty({ example: 1920 })
  width: number;

  @ApiProperty({ example: 1080 })
  height: number;

  @ApiProperty({ type: Number, nullable: true, example: 29.97 })
  frame_rate: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 4500000 })
  bit_rate: number | null;
}

export class VideoChannelDto {
  @ApiProperty({ example: 'maria' })
  nickname: string;

  @ApiProperty({ example: 'Maria Souza' })
  name: string;
}

export class VideoResponseDto {
  @ApiProperty({ type: VideoChannelDto })
  channel: VideoChannelDto;

  @ApiProperty({ type: String, nullable: true })
  description: string | null;

  @ApiProperty({
    enum: VideoCategory,
    enumName: 'VideoCategory',
    nullable: true,
  })
  category: VideoCategory | null;

  @ApiProperty({ enum: VideoVisibility, enumName: 'VideoVisibility' })
  visibility: VideoVisibility;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Null while the video is a draft',
  })
  published_at: Date | null;

  @ApiProperty({ example: 1200 })
  views: number;

  @ApiProperty({ example: 'holidays.mp4' })
  original_filename: string;

  @ApiProperty({ example: 'dQw4w9WgXcQ' })
  public_id: string;

  @ApiProperty({
    description: 'Unique URL of the video',
    example: 'http://localhost:3000/videos/dQw4w9WgXcQ',
  })
  url: string;

  @ApiProperty({ example: 'My first video' })
  title: string;

  @ApiProperty({ enum: VideoStatus, enumName: 'VideoStatus' })
  status: VideoStatus;

  @ApiProperty({ example: 'video/mp4' })
  content_type: string;

  @ApiProperty({ example: 734003200 })
  size_bytes: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Available when the video is ready',
    example: 212.4,
  })
  duration_seconds: number | null;

  @ApiProperty({
    type: VideoMetadataDto,
    nullable: true,
    description: 'Available when the video is ready',
  })
  metadata: VideoMetadataDto | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Temporary URL, available when the video is ready',
  })
  thumbnail_url: string | null;

  @ApiProperty({
    enum: VideoErrorCode,
    enumName: 'VideoErrorCode',
    nullable: true,
    description: 'Why the processing failed, when the status is error',
  })
  error_code: VideoErrorCode | null;

  @ApiProperty({ format: 'date-time' })
  created_at: Date;
}
