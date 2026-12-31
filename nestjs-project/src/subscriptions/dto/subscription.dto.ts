import { ApiProperty } from '@nestjs/swagger';

export class SubscriptionStatusDto {
  @ApiProperty({ example: 42 })
  subscribers: number;

  @ApiProperty({ description: 'Who is asking follows the channel' })
  subscribed: boolean;

  @ApiProperty({
    description: 'The channel belongs to who is asking, who cannot follow it',
  })
  own: boolean;
}

export class SubscribedChannelDto {
  @ApiProperty({ example: 'maria' })
  nickname: string;

  @ApiProperty({ example: 'Maria Souza' })
  name: string;
}

export class SubscriptionListResponseDto {
  @ApiProperty({ type: [SubscribedChannelDto] })
  items: SubscribedChannelDto[];

  @ApiProperty({ example: 3 })
  total: number;

  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 12 })
  limit: number;
}
