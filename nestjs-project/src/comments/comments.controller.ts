import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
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
import { ThrottleInteraction } from '../common/decorators/interaction-throttle.decorators';
import { PageQueryDto } from '../common/dto/page-query.dto';
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import {
  ReactionSummaryDto,
  SetReactionDto,
} from '../reactions/dto/reaction.dto';
import { ThrottlePublicRead } from '../videos/decorators/video-throttle.decorators';
import { CommentReactionsService } from './comment-reactions.service';
import { CommentNotFoundException } from './comments.exceptions';
import { CommentsService } from './comments.service';
import {
  CommentListResponseDto,
  CommentResponseDto,
  CreateCommentDto,
  VideoCommentListResponseDto,
} from './dto/comment.dto';

const ERROR_SCHEMA = { $ref: getSchemaPath(ApiErrorEnvelope) };
const ApiError = (status: number, description: string) =>
  ApiResponse({ status, description, schema: ERROR_SCHEMA });

/** An id that is not a UUID names no comment. */
const CommentId = () =>
  Param(
    'commentId',
    new ParseUUIDPipe({
      exceptionFactory: () => new CommentNotFoundException(),
    }),
  );

@ApiTags('comments')
@Controller()
export class CommentsController {
  constructor(
    private readonly commentsService: CommentsService,
    private readonly reactionsService: CommentReactionsService,
  ) {}

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get('videos/:publicId/comments')
  @ThrottlePublicRead()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'List the comments of a published video' })
  @ApiResponse({ status: 200, type: VideoCommentListResponseDto })
  @ApiError(404, 'Video not found')
  @ApiError(409, 'Video not published')
  async list(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('publicId') publicId: string,
    @Query() query: PageQueryDto,
  ): Promise<VideoCommentListResponseDto> {
    return this.commentsService.listOfVideo(publicId, query, user?.sub);
  }

  @Post('videos/:publicId/comments')
  @ThrottleInteraction()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Comment on a video or reply to a comment' })
  @ApiResponse({ status: 201, type: CommentResponseDto })
  @ApiError(400, 'Validation failed, or reply to a reply')
  @ApiError(401, 'Missing or invalid access token')
  @ApiError(404, 'Video or comment not found')
  @ApiError(409, 'Video not published')
  async create(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
    @Body() dto: CreateCommentDto,
  ): Promise<CommentResponseDto> {
    return this.commentsService.create(user.sub, publicId, dto);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get('comments/:commentId/replies')
  @ThrottlePublicRead()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'List the replies to a comment' })
  @ApiResponse({ status: 200, type: CommentListResponseDto })
  @ApiError(404, 'Comment not found')
  async listReplies(
    @CurrentUser() user: JwtPayload | undefined,
    @CommentId() commentId: string,
    @Query() query: PageQueryDto,
  ): Promise<CommentListResponseDto> {
    return this.commentsService.listReplies(commentId, query, user?.sub);
  }

  @Delete('comments/:commentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ThrottleInteraction()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Delete your comment and its replies' })
  @ApiResponse({ status: 204 })
  @ApiError(401, 'Missing or invalid access token')
  @ApiError(403, 'The comment was written by someone else')
  @ApiError(404, 'Comment not found')
  async remove(
    @CurrentUser() user: JwtPayload,
    @CommentId() commentId: string,
  ): Promise<void> {
    await this.commentsService.remove(user.sub, commentId);
  }

  @Put('comments/:commentId/reaction')
  @ThrottleInteraction()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Like or dislike a comment' })
  @ApiResponse({ status: 200, type: ReactionSummaryDto })
  @ApiError(400, 'Validation failed')
  @ApiError(401, 'Missing or invalid access token')
  @ApiError(404, 'Comment not found')
  async react(
    @CurrentUser() user: JwtPayload,
    @CommentId() commentId: string,
    @Body() dto: SetReactionDto,
  ): Promise<ReactionSummaryDto> {
    return this.reactionsService.react(user.sub, commentId, dto.type);
  }

  @Delete('comments/:commentId/reaction')
  @ThrottleInteraction()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Take your like or dislike of a comment back' })
  @ApiResponse({ status: 200, type: ReactionSummaryDto })
  @ApiError(401, 'Missing or invalid access token')
  @ApiError(404, 'Comment not found')
  async removeReaction(
    @CurrentUser() user: JwtPayload,
    @CommentId() commentId: string,
  ): Promise<ReactionSummaryDto> {
    return this.reactionsService.remove(user.sub, commentId);
  }
}
