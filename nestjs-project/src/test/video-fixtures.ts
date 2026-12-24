import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { User } from '../users/entities/user.entity';
import { Video } from '../videos/entities/video.entity';
import { generatePublicId } from '../videos/public-id.util';

/** Persists a confirmed user with a channel. */
export async function createChannel(dataSource: DataSource): Promise<Channel> {
  const suffix = randomUUID().slice(0, 8);
  const user = await dataSource.getRepository(User).save({
    email: `owner-${suffix}@example.com`,
    password: 'hashed',
    is_confirmed: true,
  });
  return dataSource.getRepository(Channel).save({
    name: 'Owner',
    nickname: `owner-${suffix}`,
    user_id: user.id,
  });
}

/** Persists a video, by default a draft without a file in storage. */
export async function createVideo(
  dataSource: DataSource,
  channel: Channel,
  overrides: Partial<Video> = {},
): Promise<Video> {
  const id = overrides.id ?? randomUUID();
  const repository = dataSource.getRepository(Video);
  await repository.insert({
    id,
    public_id: generatePublicId(),
    channel_id: channel.id,
    title: 'Test video',
    original_filename: 'video.mp4',
    content_type: 'video/mp4',
    size_bytes: 1024,
    storage_key: `videos/${id}/original.mp4`,
    upload_id: 'upload-1',
    ...overrides,
  });
  return repository.findOneByOrFail({ id });
}
