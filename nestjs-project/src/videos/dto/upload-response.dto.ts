import { ApiProperty } from '@nestjs/swagger';
import { VideoResponseDto } from './video-response.dto';

export class PendingPartDto {
  @ApiProperty({ example: 1 })
  part_number: number;

  @ApiProperty({
    description: 'Exact number of bytes to send; any other size is refused',
    example: 67108864,
  })
  size_bytes: number;

  @ApiProperty({
    description: 'Send the bytes of the part to this URL with PUT',
  })
  url: string;
}

export class UploadResponseDto {
  @ApiProperty({
    description:
      'Part N starts at byte (N - 1) * part_size_bytes; the last part is shorter',
    example: 67108864,
  })
  part_size_bytes: number;

  @ApiProperty({ example: 11 })
  total_parts: number;

  @ApiProperty({
    type: [Number],
    description: 'Parts already in storage',
    example: [],
  })
  received_parts: number[];

  @ApiProperty({ type: [PendingPartDto] })
  pending_parts: PendingPartDto[];

  @ApiProperty({
    format: 'date-time',
    description: 'When the URLs expire; resume the upload to get new ones',
  })
  expires_at: Date;
}

export class CreateVideoResponseDto {
  @ApiProperty({ type: VideoResponseDto })
  video: VideoResponseDto;

  @ApiProperty({ type: UploadResponseDto })
  upload: UploadResponseDto;
}
