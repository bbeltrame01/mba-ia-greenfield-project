import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Redirect,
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
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import {
  ThrottlePublicRead,
  ThrottleUpload,
} from './decorators/video-throttle.decorators';
import { CreateVideoDto } from './dto/create-video.dto';
import {
  ThumbnailUploadDto,
  ThumbnailUploadResponseDto,
} from './dto/thumbnail.dto';
import { UpdateVideoDto } from './dto/update-video.dto';
import {
  ListOwnVideosQueryDto,
  ListVideosQueryDto,
  VideoListResponseDto,
} from './dto/video-list.dto';
import {
  CreateVideoResponseDto,
  UploadResponseDto,
} from './dto/upload-response.dto';
import { VideoResponseDto } from './dto/video-response.dto';
import { VideoUploadsService } from './uploads/video-uploads.service';
import { VideosService } from './videos.service';

const ERROR_SCHEMA = { $ref: getSchemaPath(ApiErrorEnvelope) };

@ApiTags('videos')
@Controller('videos')
export class VideosController {
  constructor(
    private readonly videosService: VideosService,
    private readonly uploadsService: VideoUploadsService,
  ) {}

  @Post()
  @ThrottleUpload()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Start a video upload',
    description:
      'Registers the video as a draft in the channel of the authenticated user and returns one temporary URL per part of the file. The parts are sent straight to storage, in any order; the file never goes through the API.',
  })
  @ApiResponse({
    status: 201,
    description: 'Draft created',
    type: CreateVideoResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Validation failed (missing title or invalid file data)',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 401,
    description: 'Missing or invalid access token',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 404,
    description: 'The user does not have a channel',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 413,
    description: 'Video larger than 10GB',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 415,
    description: 'Format other than MP4 and WebM',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    schema: ERROR_SCHEMA,
  })
  async create(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateVideoDto,
  ): Promise<CreateVideoResponseDto> {
    const { video, upload } = await this.uploadsService.start(user.sub, dto);
    return { video: await this.videosService.toResponse(video), upload };
  }

  @Get(':publicId/upload')
  @ThrottleUpload()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Resume a video upload',
    description:
      'Lists the parts storage already has and returns new temporary URLs for the missing ones. Also used when the URLs expire.',
  })
  @ApiResponse({
    status: 200,
    description: 'Received and missing parts',
    type: UploadResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'Missing or invalid access token',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 403,
    description: 'The video belongs to another channel',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 409,
    description: 'Upload already completed or no longer available',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    schema: ERROR_SCHEMA,
  })
  async resumeUpload(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<UploadResponseDto> {
    return this.uploadsService.resume(user.sub, publicId);
  }

  @Post(':publicId/upload/completion')
  @HttpCode(HttpStatus.ACCEPTED)
  @ThrottleUpload()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Complete a video upload',
    description:
      'Confirms the file in storage and sends the video for background processing. Repeating the call is safe and does not process the video twice.',
  })
  @ApiResponse({
    status: 202,
    description: 'Video sent for processing',
    type: VideoResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'Missing or invalid access token',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 403,
    description: 'The video belongs to another channel',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 409,
    description:
      'File missing or incomplete in storage, or video already in error',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 503,
    description: 'Processing queue unavailable; repeat the call later',
    schema: ERROR_SCHEMA,
  })
  async completeUpload(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<VideoResponseDto> {
    const video = await this.uploadsService.complete(user.sub, publicId);
    return this.videosService.toResponse(video);
  }

  @Public()
  @Get()
  @ThrottlePublicRead()
  @ApiOperation({ summary: 'List the published public videos' })
  @ApiResponse({ status: 200, type: VideoListResponseDto })
  async list(
    @Query() query: ListVideosQueryDto,
  ): Promise<VideoListResponseDto> {
    return this.videosService.listPublished(query);
  }

  // Declared before `:publicId`, which would otherwise take "mine".
  @Get('mine')
  @ThrottleUpload()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'List the videos of your channel' })
  @ApiResponse({ status: 200, type: VideoListResponseDto })
  @ApiResponse({
    status: 401,
    description: 'Missing or invalid access token',
    schema: ERROR_SCHEMA,
  })
  async listOwn(
    @CurrentUser() user: JwtPayload,
    @Query() query: ListOwnVideosQueryDto,
  ): Promise<VideoListResponseDto> {
    return this.videosService.listOwn(user.sub, query);
  }

  @Patch(':publicId')
  @ThrottleUpload()
  @ApiOperation({ summary: 'Edit the details of a video' })
  @ApiResponse({ status: 200, type: VideoResponseDto })
  @ApiBearerAuth('access-token')
  @ApiResponse({
    status: 401,
    description: 'Missing or invalid access token',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 403,
    description: 'The video belongs to another channel',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: ERROR_SCHEMA,
  })
  async update(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
    @Body() dto: UpdateVideoDto,
  ): Promise<VideoResponseDto> {
    const video = await this.videosService.update(user.sub, publicId, dto);
    return this.videosService.toResponse(video);
  }

  @Post(':publicId/publication')
  @ThrottleUpload()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Publish a ready video' })
  @ApiResponse({ status: 200, type: VideoResponseDto })
  @ApiResponse({
    status: 409,
    description: 'Video not ready',
    schema: ERROR_SCHEMA,
  })
  @ApiBearerAuth('access-token')
  @ApiResponse({
    status: 401,
    description: 'Missing or invalid access token',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 403,
    description: 'The video belongs to another channel',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: ERROR_SCHEMA,
  })
  async publish(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<VideoResponseDto> {
    const video = await this.videosService.publish(user.sub, publicId);
    return this.videosService.toResponse(video);
  }

  @Delete(':publicId/publication')
  @ThrottleUpload()
  @ApiOperation({ summary: 'Turn a published video back into a draft' })
  @ApiResponse({ status: 200, type: VideoResponseDto })
  @ApiBearerAuth('access-token')
  @ApiResponse({
    status: 401,
    description: 'Missing or invalid access token',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 403,
    description: 'The video belongs to another channel',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: ERROR_SCHEMA,
  })
  async unpublish(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<VideoResponseDto> {
    const video = await this.videosService.unpublish(user.sub, publicId);
    return this.videosService.toResponse(video);
  }

  @Post(':publicId/thumbnail')
  @ThrottleUpload()
  @ApiOperation({ summary: 'Get a temporary URL to send a custom thumbnail' })
  @ApiResponse({ status: 201, type: ThumbnailUploadResponseDto })
  @ApiBearerAuth('access-token')
  @ApiResponse({
    status: 401,
    description: 'Missing or invalid access token',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 403,
    description: 'The video belongs to another channel',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: ERROR_SCHEMA,
  })
  async startThumbnailUpload(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
    @Body() dto: ThumbnailUploadDto,
  ): Promise<ThumbnailUploadResponseDto> {
    return this.videosService.startThumbnailUpload(user.sub, publicId, dto);
  }

  @Post(':publicId/thumbnail/completion')
  @HttpCode(HttpStatus.OK)
  @ThrottleUpload()
  @ApiOperation({ summary: 'Use the thumbnail that was sent' })
  @ApiResponse({ status: 200, type: VideoResponseDto })
  @ApiResponse({
    status: 409,
    description: 'File missing or incomplete in storage',
    schema: ERROR_SCHEMA,
  })
  @ApiBearerAuth('access-token')
  @ApiResponse({
    status: 401,
    description: 'Missing or invalid access token',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 403,
    description: 'The video belongs to another channel',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: ERROR_SCHEMA,
  })
  async completeThumbnailUpload(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
    @Body() dto: ThumbnailUploadDto,
  ): Promise<VideoResponseDto> {
    const video = await this.videosService.completeThumbnailUpload(
      user.sub,
      publicId,
      dto,
    );
    return this.videosService.toResponse(video);
  }

  @Public()
  @Post(':publicId/views')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ThrottlePublicRead()
  @ApiOperation({ summary: 'Count one view of a published video' })
  @ApiResponse({ status: 204 })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: ERROR_SCHEMA,
  })
  async registerView(@Param('publicId') publicId: string): Promise<void> {
    await this.videosService.registerView(publicId);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get(':publicId')
  @ThrottlePublicRead()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get a video',
    description:
      'Anyone can query a ready video. In any other status only the owner can, by sending the access token.',
  })
  @ApiResponse({ status: 200, description: 'Video', type: VideoResponseDto })
  @ApiResponse({
    status: 401,
    description: 'The access token sent is invalid',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 403,
    description: 'The video is not ready and belongs to another channel',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    schema: ERROR_SCHEMA,
  })
  async findOne(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('publicId') publicId: string,
  ): Promise<VideoResponseDto> {
    const video = await this.videosService.getVisible(publicId, user?.sub);
    return this.videosService.toResponse(video);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get(':publicId/stream')
  @ThrottlePublicRead()
  @Header('Cache-Control', 'no-store')
  @Redirect()
  @ApiOperation({
    summary: 'Stream a video',
    description:
      'Redirects to a temporary storage URL that answers Range requests with 206, so the player only fetches what it needs.',
  })
  @ApiResponse({ status: 302, description: 'Redirect to the video file' })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 409,
    description: 'Video not ready',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    schema: ERROR_SCHEMA,
  })
  async stream(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('publicId') publicId: string,
  ): Promise<{ url: string }> {
    return {
      url: await this.videosService.getStreamUrl(publicId, user?.sub),
    };
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get(':publicId/download')
  @ThrottlePublicRead()
  @Header('Cache-Control', 'no-store')
  @Redirect()
  @ApiOperation({
    summary: 'Download a video',
    description:
      'Redirects to a temporary storage URL that delivers the original file as an attachment.',
  })
  @ApiResponse({ status: 302, description: 'Redirect to the file download' })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 409,
    description: 'Video not ready',
    schema: ERROR_SCHEMA,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    schema: ERROR_SCHEMA,
  })
  async download(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('publicId') publicId: string,
  ): Promise<{ url: string }> {
    return {
      url: await this.videosService.getDownloadUrl(publicId, user?.sub),
    };
  }
}
