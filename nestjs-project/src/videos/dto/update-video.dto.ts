import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsString, ValidateIf } from 'class-validator';
import { IsVarchar } from '../../common/validation/is-varchar.decorator';
import {
  MAX_DESCRIPTION_LENGTH,
  VideoCategory,
  VideoVisibility,
} from '../videos.constants';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Only the fields sent are changed. */
export class UpdateVideoDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @Transform(trim)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @IsVarchar(100)
  title?: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: MAX_DESCRIPTION_LENGTH,
  })
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsVarchar(MAX_DESCRIPTION_LENGTH)
  description?: string | null;

  @ApiPropertyOptional({
    enum: VideoCategory,
    enumName: 'VideoCategory',
    nullable: true,
  })
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsEnum(VideoCategory)
  category?: VideoCategory | null;

  @ApiPropertyOptional({ enum: VideoVisibility, enumName: 'VideoVisibility' })
  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(VideoVisibility)
  visibility?: VideoVisibility;
}
