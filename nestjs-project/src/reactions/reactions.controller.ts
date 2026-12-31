import {
  Body,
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
import { ReactionSummaryDto, SetReactionDto } from './dto/reaction.dto';
import { VideoReactionsService } from './video-reactions.service';

const ERROR_SCHEMA = { $ref: getSchemaPath(ApiErrorEnvelope) };
const ApiError = (status: number, description: string) =>
  ApiResponse({ status, description, schema: ERROR_SCHEMA });

@ApiTags('reactions')
@Controller()
export class ReactionsController {
  constructor(private readonly reactionsService: VideoReactionsService) {}

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get('videos/:publicId/reaction')
  @ThrottlePublicRead()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Get the likes and dislikes of a published video' })
  @ApiResponse({ status: 200, type: ReactionSummaryDto })
  @ApiError(404, 'Video not found')
  @ApiError(409, 'Video not published')
  async getSummary(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('publicId') publicId: string,
  ): Promise<ReactionSummaryDto> {
    return this.reactionsService.getSummary(publicId, user?.sub);
  }

  @Put('videos/:publicId/reaction')
  @ThrottleInteraction()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Like or dislike a published video' })
  @ApiResponse({ status: 200, type: ReactionSummaryDto })
  @ApiError(400, 'Validation failed')
  @ApiError(401, 'Missing or invalid access token')
  @ApiError(404, 'Video not found')
  @ApiError(409, 'Video not published')
  async react(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
    @Body() dto: SetReactionDto,
  ): Promise<ReactionSummaryDto> {
    return this.reactionsService.react(user.sub, publicId, dto.type);
  }

  @Delete('videos/:publicId/reaction')
  @ThrottleInteraction()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Take your like or dislike back' })
  @ApiResponse({ status: 200, type: ReactionSummaryDto })
  @ApiError(401, 'Missing or invalid access token')
  @ApiError(404, 'Video not found')
  @ApiError(409, 'Video not published')
  async remove(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<ReactionSummaryDto> {
    return this.reactionsService.remove(user.sub, publicId);
  }

  @Get('liked-videos')
  @ThrottleOwnRead()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'List the videos you like' })
  @ApiResponse({ status: 200, type: VideoListResponseDto })
  @ApiError(401, 'Missing or invalid access token')
  async listLiked(
    @CurrentUser() user: JwtPayload,
    @Query() query: PageQueryDto,
  ): Promise<VideoListResponseDto> {
    return this.reactionsService.listLiked(user.sub, query);
  }
}
