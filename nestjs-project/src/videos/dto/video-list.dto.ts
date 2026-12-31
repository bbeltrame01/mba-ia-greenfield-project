import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  VideoCategory,
  VideoSort,
  VideoVisibility,
} from '../videos.constants';
import { VideoResponseDto } from './video-response.dto';

export class PageQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  @IsOptional()
  page?: number = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  @IsOptional()
  limit?: number = DEFAULT_PAGE_SIZE;

  /** Text searched in the title and in the channel name. */
  @IsString()
  @MaxLength(100)
  @IsOptional()
  q?: string;

  @IsEnum(VideoSort)
  @IsOptional()
  sort?: VideoSort = VideoSort.LATEST;
}

export class ListVideosQueryDto extends PageQueryDto {
  @IsEnum(VideoCategory)
  @IsOptional()
  category?: VideoCategory;

  /** Nickname of a channel. */
  @IsString()
  @MaxLength(50)
  @IsOptional()
  channel?: string;
}

export class ListOwnVideosQueryDto extends PageQueryDto {
  @IsEnum(VideoVisibility)
  @IsOptional()
  visibility?: VideoVisibility;
}

export class VideoListResponseDto {
  @ApiProperty({ type: [VideoResponseDto] })
  items: VideoResponseDto[];

  @ApiProperty({ example: 24 })
  total: number;

  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 12 })
  limit: number;
}
