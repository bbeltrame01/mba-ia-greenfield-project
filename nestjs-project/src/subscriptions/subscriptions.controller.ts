import {
  Controller,
  Delete,
  Get,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import type { JwtPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import {
  ThrottleInteraction,
  ThrottleOwnRead,
} from '../common/decorators/interaction-throttle.decorators';
import { PageQueryDto } from '../common/dto/page-query.dto';
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import { ThrottlePublicRead } from '../videos/decorators/video-throttle.decorators';
import { VideoListResponseDto } from '../videos/dto/video-list.dto';
import {
  SubscriptionListResponseDto,
  SubscriptionStatusDto,
} from './dto/subscription.dto';
import { SubscriptionsService } from './subscriptions.service';

const ERROR_SCHEMA = { $ref: getSchemaPath(ApiErrorEnvelope) };
const ApiError = (status: number, description: string) =>
  ApiResponse({ status, description, schema: ERROR_SCHEMA });

@ApiTags('subscriptions')
@Controller()
export class SubscriptionsController {
  constructor(private readonly subscriptionsService: SubscriptionsService) {}

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get('channels/:nickname/subscription')
  @ThrottlePublicRead()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Get the subscribers of a channel' })
  @ApiResponse({ status: 200, type: SubscriptionStatusDto })
  @ApiError(404, 'Channel not found')
  async getStatus(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('nickname') nickname: string,
  ): Promise<SubscriptionStatusDto> {
    return this.subscriptionsService.getStatus(nickname, user?.sub);
  }

  @Put('channels/:nickname/subscription')
  @ThrottleInteraction()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Subscribe to the channel of someone else' })
  @ApiResponse({ status: 200, type: SubscriptionStatusDto })
  @ApiError(401, 'Missing or invalid access token')
  @ApiError(403, 'The channel is your own')
  @ApiError(404, 'Channel not found')
  async subscribe(
    @CurrentUser() user: JwtPayload,
    @Param('nickname') nickname: string,
  ): Promise<SubscriptionStatusDto> {
    return this.subscriptionsService.subscribe(user.sub, nickname);
  }

  @Delete('channels/:nickname/subscription')
  @ThrottleInteraction()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Stop following a channel' })
  @ApiResponse({ status: 200, type: SubscriptionStatusDto })
  @ApiError(401, 'Missing or invalid access token')
  @ApiError(404, 'Channel not found')
  async unsubscribe(
    @CurrentUser() user: JwtPayload,
    @Param('nickname') nickname: string,
  ): Promise<SubscriptionStatusDto> {
    return this.subscriptionsService.unsubscribe(user.sub, nickname);
  }

  @Get('subscriptions')
  @ThrottleOwnRead()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'List the channels you follow' })
  @ApiResponse({ status: 200, type: SubscriptionListResponseDto })
  @ApiError(401, 'Missing or invalid access token')
  async listChannels(
    @CurrentUser() user: JwtPayload,
    @Query() query: PageQueryDto,
  ): Promise<SubscriptionListResponseDto> {
    return this.subscriptionsService.listChannels(user.sub, query);
  }

  @Get('subscriptions/videos')
  @ThrottleOwnRead()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'List the videos of the channels you follow' })
  @ApiResponse({ status: 200, type: VideoListResponseDto })
  @ApiError(401, 'Missing or invalid access token')
  async listVideos(
    @CurrentUser() user: JwtPayload,
    @Query() query: PageQueryDto,
  ): Promise<VideoListResponseDto> {
    return this.subscriptionsService.listVideos(user.sub, query);
  }
}
