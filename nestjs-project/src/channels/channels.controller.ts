import { Body, Controller, Get, Param, Patch } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { JwtPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import { ChannelsService } from './channels.service';
import { ChannelResponseDto, UpdateChannelDto } from './dto/channel.dto';
import type { Channel } from './entities/channel.entity';

const ERROR_SCHEMA = { $ref: getSchemaPath(ApiErrorEnvelope) };
/** Read by every channel page and by the screens of its owner. */
const ThrottleChannelRead = () =>
  Throttle({ default: { limit: 600, ttl: 60_000 } });

@ApiTags('channels')
@Controller('channels')
export class ChannelsController {
  constructor(private readonly channelsService: ChannelsService) {}

  // Declared before `:nickname`, which would otherwise take "me".
  @Get('me')
  @ThrottleChannelRead()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Get your channel' })
  @ApiResponse({ status: 200, type: ChannelResponseDto })
  @ApiResponse({
    status: 401,
    description: 'Missing or invalid access token',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 404,
    description: 'Channel not found',
    schema: ERROR_SCHEMA,
  })
  async getOwn(@CurrentUser() user: JwtPayload): Promise<ChannelResponseDto> {
    return toResponse(await this.channelsService.getByUserId(user.sub));
  }

  @Patch('me')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Edit your channel' })
  @ApiResponse({ status: 200, type: ChannelResponseDto })
  @ApiResponse({
    status: 400,
    description: 'Validation failed',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 401,
    description: 'Missing or invalid access token',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 409,
    description: 'Nickname already in use',
    schema: ERROR_SCHEMA,
  })
  async updateOwn(
    @CurrentUser() user: JwtPayload,
    @Body() dto: UpdateChannelDto,
  ): Promise<ChannelResponseDto> {
    return toResponse(await this.channelsService.updateByUserId(user.sub, dto));
  }

  @Public()
  @Get(':nickname')
  @ThrottleChannelRead()
  @ApiOperation({ summary: 'Get a channel by its nickname' })
  @ApiResponse({ status: 200, type: ChannelResponseDto })
  @ApiResponse({
    status: 404,
    description: 'Channel not found',
    schema: ERROR_SCHEMA,
  })
  async getPublic(
    @Param('nickname') nickname: string,
  ): Promise<ChannelResponseDto> {
    return toResponse(await this.channelsService.getByNickname(nickname));
  }
}

function toResponse(channel: Channel): ChannelResponseDto {
  return {
    nickname: channel.nickname,
    name: channel.name,
    description: channel.description,
    created_at: channel.created_at,
    updated_at: channel.updated_at,
  };
}
