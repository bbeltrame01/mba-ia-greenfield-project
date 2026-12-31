import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsInt, Max, Min } from 'class-validator';
import {
  MAX_THUMBNAIL_SIZE_BYTES,
  THUMBNAIL_FORMATS,
} from '../videos.constants';

export class ThumbnailUploadDto {
  @ApiProperty({ enum: Object.keys(THUMBNAIL_FORMATS) })
  @IsIn(Object.keys(THUMBNAIL_FORMATS))
  content_type: string;

  @ApiProperty({ maximum: MAX_THUMBNAIL_SIZE_BYTES, minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(MAX_THUMBNAIL_SIZE_BYTES)
  size_bytes: number;
}

export class ThumbnailUploadResponseDto {
  @ApiProperty({
    description:
      'Send the image with PUT, with the same Content-Type and size informed',
  })
  url: string;
}
