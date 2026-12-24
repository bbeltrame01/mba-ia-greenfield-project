import { randomUUID } from 'node:crypto';
import type { DataSource, Repository } from 'typeorm';
import { Channel } from '../../channels/entities/channel.entity';
import {
  cleanAllTables,
  createTestDataSource,
} from '../../test/create-test-data-source';
import { createChannel, createVideo } from '../../test/video-fixtures';
import { User } from '../../users/entities/user.entity';
import { MAX_VIDEO_SIZE_BYTES, VideoStatus } from '../videos.constants';
import { Video } from './video.entity';

describe('Video (integration)', () => {
  let dataSource: DataSource;
  let videos: Repository<Video>;
  let channel: Channel;

  beforeAll(async () => {
    dataSource = createTestDataSource([User, Channel, Video]);
    await dataSource.initialize();
    videos = dataSource.getRepository(Video);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    channel = await createChannel(dataSource);
  });

  it('should start as a draft linked to the channel', async () => {
    const { id } = await createVideo(dataSource, channel);

    const video = await videos.findOneOrFail({
      where: { id },
      relations: { channel: true },
    });
    expect(video.status).toBe(VideoStatus.DRAFT);
    expect(video.channel.id).toBe(channel.id);
  });

  it('should read a 10GB size back as a number', async () => {
    const video = await createVideo(dataSource, channel, {
      size_bytes: MAX_VIDEO_SIZE_BYTES,
    });

    expect(video.size_bytes).toBe(MAX_VIDEO_SIZE_BYTES);
  });

  it('should leave the upload id out of normal queries', async () => {
    const video = await createVideo(dataSource, channel);

    expect(video.upload_id).toBeUndefined();
  });

  it('should refuse two videos with the same public id', async () => {
    const { public_id } = await createVideo(dataSource, channel);

    await expect(
      createVideo(dataSource, channel, { public_id }),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('should refuse a video of a channel that does not exist', async () => {
    await expect(
      createVideo(dataSource, { id: randomUUID() } as Channel),
    ).rejects.toMatchObject({ code: '23503' });
  });
});
