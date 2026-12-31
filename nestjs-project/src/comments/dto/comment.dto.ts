import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';
import { IsVarchar } from '../../common/validation/is-varchar.decorator';
import { ReactionSummaryDto } from '../../reactions/dto/reaction.dto';
import { MAX_COMMENT_LENGTH } from '../comments.constants';

export class CreateCommentDto {
  @ApiProperty({ maxLength: MAX_COMMENT_LENGTH })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @IsVarchar(MAX_COMMENT_LENGTH)
  body: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Comment being replied to; it cannot be a reply itself',
  })
  @IsOptional()
  @IsUUID()
  parent_id?: string;
}

export class CommentAuthorDto {
  @ApiProperty({ example: 'maria' })
  nickname: string;

  @ApiProperty({ example: 'Maria Souza' })
  name: string;
}

export class CommentResponseDto extends ReactionSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  parent_id: string | null;

  @ApiProperty()
  body: string;

  @ApiProperty({ type: CommentAuthorDto })
  author: CommentAuthorDto;

  @ApiProperty({ description: 'Written by who is asking' })
  own: boolean;

  @ApiProperty({ example: 2 })
  reply_count: number;

  @ApiProperty({ format: 'date-time' })
  created_at: Date;
}

export class CommentListResponseDto {
  @ApiProperty({ type: [CommentResponseDto] })
  items: CommentResponseDto[];

  @ApiProperty({ description: 'Entries in this list', example: 8 })
  total: number;

  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 12 })
  limit: number;
}

export class VideoCommentListResponseDto extends CommentListResponseDto {
  @ApiProperty({
    description: 'Comments of the video, replies included',
    example: 11,
  })
  comment_count: number;
}
