import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsNotEmpty, IsString, Min } from 'class-validator';
import { IsVarchar } from '../../common/validation/is-varchar.decorator';

export class CreateVideoDto {
  @ApiProperty({ example: 'My first video', maxLength: 100 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @IsVarchar(100)
  title: string;

  @ApiProperty({
    description: 'Original file name, ending in .mp4 or .webm',
    example: 'holidays.mp4',
    maxLength: 255,
  })
  @IsString()
  @IsNotEmpty()
  @IsVarchar(255)
  file_name: string;

  @ApiProperty({ enum: ['video/mp4', 'video/webm'], example: 'video/mp4' })
  @IsString()
  @IsNotEmpty()
  content_type: string;

  @ApiProperty({
    description: 'Exact file size in bytes, up to 10737418240 (10GB)',
    example: 734003200,
    minimum: 1,
  })
  @IsInt()
  @Min(1)
  size_bytes: number;
}
