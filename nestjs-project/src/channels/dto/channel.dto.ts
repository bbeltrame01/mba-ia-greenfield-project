import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { IsVarchar } from '../../common/validation/is-varchar.decorator';

export const MAX_CHANNEL_DESCRIPTION_LENGTH = 5000;

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Only the fields sent are changed. */
export class UpdateChannelDto {
  @ApiPropertyOptional({ maxLength: 50 })
  @Transform(trim)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @IsVarchar(50)
  name?: string;

  @ApiPropertyOptional({
    description: 'Lowercase letters, numbers and underscore',
    minLength: 3,
    maxLength: 50,
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MinLength(3)
  @MaxLength(50)
  @Matches(/^[a-z0-9_]+$/, {
    message: 'nickname accepts only lowercase letters, numbers and underscore',
  })
  nickname?: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: MAX_CHANNEL_DESCRIPTION_LENGTH,
  })
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsVarchar(MAX_CHANNEL_DESCRIPTION_LENGTH)
  description?: string | null;
}

export class ChannelResponseDto {
  @ApiProperty({ example: 'maria' })
  nickname: string;

  @ApiProperty({ example: 'Maria Souza' })
  name: string;

  @ApiProperty({ type: String, nullable: true })
  description: string | null;

  @ApiProperty({ format: 'date-time' })
  created_at: Date;

  @ApiProperty({ format: 'date-time' })
  updated_at: Date;
}
