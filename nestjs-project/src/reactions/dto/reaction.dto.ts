import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { ReactionType } from '../reactions.constants';

export class SetReactionDto {
  @ApiProperty({ enum: ReactionType, enumName: 'ReactionType' })
  @IsEnum(ReactionType)
  type: ReactionType;
}

export class ReactionSummaryDto {
  @ApiProperty({ example: 12 })
  likes: number;

  @ApiProperty({ example: 1 })
  dislikes: number;

  @ApiProperty({
    enum: ReactionType,
    enumName: 'ReactionType',
    nullable: true,
    description: 'Choice of who is asking; null when anonymous or none',
  })
  my_reaction: ReactionType | null;
}
